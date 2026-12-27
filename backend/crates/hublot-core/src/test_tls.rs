//! Un faux serveur chiffré, pour essayer les clients réseau sans sortir de la machine.

use std::net::SocketAddr;
use std::sync::Arc;

use ring::rand::SystemRandom;
use ring::signature::{ECDSA_P256_SHA256_ASN1_SIGNING, EcdsaKeyPair, KeyPair};
use rustls::ServerConfig;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_rustls::TlsAcceptor;
use tokio_rustls::server::TlsStream;

/// Serveur sur un port libre, avec un certificat neuf pour `host`.
pub struct TestServer {
    pub address: SocketAddr,
    pub certificate: CertificateDer<'static>,
    listener: TcpListener,
    tls: TlsAcceptor,
}

impl TestServer {
    pub async fn start(host: &str) -> Self {
        let _ = rustls::crypto::ring::default_provider().install_default();
        let (certificate, key) = self_signed(host);
        let config = ServerConfig::builder()
            .with_no_client_auth()
            .with_single_cert(vec![certificate.clone()], key)
            .unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        Self {
            address: listener.local_addr().unwrap(),
            certificate,
            listener,
            tls: TlsAcceptor::from(Arc::new(config)),
        }
    }

    /// Prochaine connexion, encore en clair.
    pub async fn accept(&self) -> TcpStream {
        self.listener.accept().await.unwrap().0
    }

    /// Passe une connexion au chiffré.
    pub async fn encrypt(&self, stream: TcpStream) -> std::io::Result<TlsStream<TcpStream>> {
        self.tls.accept(stream).await
    }

    /// Prochaine connexion, chiffrée dès le début.
    pub async fn accept_tls(&self) -> TlsStream<TcpStream> {
        self.encrypt(self.accept().await).await.unwrap()
    }
}

/// Lit jusqu'à la fin attendue, ou jusqu'à ce que le client raccroche.
pub async fn read_until<S: AsyncRead + Unpin>(stream: &mut S, end: &str) -> String {
    let mut received = Vec::new();
    let mut buffer = [0; 1024];
    while !received.ends_with(end.as_bytes()) {
        match stream.read(&mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(length) => received.extend_from_slice(&buffer[..length]),
        }
    }
    String::from_utf8(received).unwrap()
}

/// Certificat auto-signé et sa clé. Écrit à la main (X.509, au format DER) : une
/// clé dans le dépôt, même de test, inquiéterait pour rien.
fn self_signed(host: &str) -> (CertificateDer<'static>, PrivateKeyDer<'static>) {
    const SEQUENCE: u8 = 0x30;
    const SET: u8 = 0x31;
    const INTEGER: u8 = 0x02;
    const BIT_STRING: u8 = 0x03;
    const OCTET_STRING: u8 = 0x04;
    const OBJECT_ID: u8 = 0x06;
    const UTF8_STRING: u8 = 0x0C;
    const UTC_TIME: u8 = 0x17;

    /// Un élément DER : son type, sa longueur, son contenu.
    fn der(tag: u8, parts: &[&[u8]]) -> Vec<u8> {
        let content = parts.concat();
        let length = u16::try_from(content.len()).unwrap().to_be_bytes();
        let length = match length {
            [0, short @ 0..0x80] => vec![short],
            [0, long] => vec![0x81, long],
            [high, low] => vec![0x82, high, low],
        };
        [&[tag], &length[..], &content].concat()
    }

    let random = SystemRandom::new();
    let algorithm = &ECDSA_P256_SHA256_ASN1_SIGNING;
    let document = EcdsaKeyPair::generate_pkcs8(algorithm, &random).unwrap();
    let pair = EcdsaKeyPair::from_pkcs8(algorithm, document.as_ref(), &random).unwrap();

    let version = der(0xA0, &[&der(INTEGER, &[&[2]])]);
    let serial = der(INTEGER, &[&[1]]);
    let ecdsa_with_sha256 = [0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x04, 0x03, 0x02];
    let signed_with = der(SEQUENCE, &[&der(OBJECT_ID, &[&ecdsa_with_sha256])]);
    let common_name = der(OBJECT_ID, &[&[0x55, 0x04, 0x03]]);
    let common_name = der(
        SEQUENCE,
        &[&common_name, &der(UTF8_STRING, &[host.as_bytes()])],
    );
    let name = der(SEQUENCE, &[&der(SET, &[&common_name])]);
    let validity = der(
        SEQUENCE,
        &[
            &der(UTC_TIME, &[b"200101000000Z"]),
            &der(UTC_TIME, &[b"491231235959Z"]),
        ],
    );
    let ec_public_key = [0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x02, 0x01];
    let prime256v1 = [0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x03, 0x01, 0x07];
    let key_type = der(
        SEQUENCE,
        &[
            &der(OBJECT_ID, &[&ec_public_key]),
            &der(OBJECT_ID, &[&prime256v1]),
        ],
    );
    let public_key = der(BIT_STRING, &[&[0], pair.public_key().as_ref()]);
    let public_key = der(SEQUENCE, &[&key_type, &public_key]);
    let names = der(SEQUENCE, &[&der(0x82, &[host.as_bytes()])]);
    let subject_alt_name = der(
        SEQUENCE,
        &[
            &der(OBJECT_ID, &[&[0x55, 0x1D, 0x11]]),
            &der(OCTET_STRING, &[&names]),
        ],
    );
    let extensions = der(0xA3, &[&der(SEQUENCE, &[&subject_alt_name])]);
    let content = der(
        SEQUENCE,
        &[
            &version,
            &serial,
            &signed_with,
            &name,
            &validity,
            &name,
            &public_key,
            &extensions,
        ],
    );
    let signature = pair.sign(&random, &content).unwrap();
    let signature = der(BIT_STRING, &[&[0], signature.as_ref()]);
    let certificate = der(SEQUENCE, &[&content, &signed_with, &signature]);
    (
        CertificateDer::from(certificate),
        PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(document.as_ref().to_vec())),
    )
}
