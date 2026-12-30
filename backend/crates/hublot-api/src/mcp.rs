//! Le protocole MCP (Model Context Protocol), tel qu'un agent le parle à Hublot : des
//! messages JSON-RPC 2.0, chacun dans sa propre requête HTTP.
//!
//! Hublot n'offre que des outils, sans rien envoyer de lui-même : il lui suffit donc de
//! répondre à chaque demande, sans session, ni flux ouvert. Il parle deux générations du
//! protocole :
//! - depuis `2026-07-28`, chaque demande dit sa version, dans `_meta` et dans un en-tête ;
//! - avant, l'agent commence par `initialize`. Hublot répond, et ne retient rien.
//!
//! Ce module lit et vérifie les messages. Ce que font les outils est dans
//! [`hublot_core::agents::tools`].

use axum::http::{HeaderMap, StatusCode};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde::Deserialize;
use serde_json::{Value, json};

/// Version courante.
pub const MODERN: &str = "2026-07-28";
/// Versions d'avant, à poignée de main, de la plus récente à la plus ancienne. La
/// dernière permettait d'envoyer plusieurs messages à la fois : Hublot les refuse, avec
/// une erreur que l'agent comprend.
pub const LEGACY: [&str; 3] = ["2025-11-25", "2025-06-18", "2025-03-26"];

const META_VERSION: &str = "io.modelcontextprotocol/protocolVersion";
const META_CAPABILITIES: &str = "io.modelcontextprotocol/clientCapabilities";
const META_SERVER: &str = "io.modelcontextprotocol/serverInfo";

const PARSE_ERROR: i64 = -32700;
const INVALID_REQUEST: i64 = -32600;
const METHOD_NOT_FOUND: i64 = -32601;
const INVALID_PARAMS: i64 = -32602;
const INTERNAL_ERROR: i64 = -32603;
const HEADER_MISMATCH: i64 = -32020;
const UNSUPPORTED_VERSION: i64 = -32022;

/// La liste des outils dépend des droits, que la personne peut changer à tout moment :
/// un agent la relit au bout de cinq minutes.
const TOOLS_FRESH_MS: u64 = 5 * 60 * 1000;
const SERVER_FRESH_MS: u64 = 60 * 60 * 1000;

/// Erreur du protocole : son statut HTTP, et ce que l'agent lira.
#[derive(Debug)]
pub struct Fault {
    pub status: StatusCode,
    pub code: i64,
    pub message: String,
    pub data: Option<Value>,
}

impl Fault {
    fn new(status: StatusCode, code: i64, message: impl Into<String>) -> Self {
        Self {
            status,
            code,
            message: message.into(),
            data: None,
        }
    }

    fn bad_request(code: i64, message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, code, message)
    }

    /// Outil ou paramètre inconnu.
    pub fn invalid_params(message: impl Into<String>) -> Self {
        Self::new(StatusCode::OK, INVALID_PARAMS, message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, INTERNAL_ERROR, message)
    }

    /// Réponse JSON-RPC. `id` : celui de la demande, s'il a pu être lu.
    pub fn answer(&self, id: Option<&Value>) -> Value {
        let mut error = json!({ "code": self.code, "message": self.message });
        if let Some(data) = &self.data {
            error["data"] = data.clone();
        }
        json!({ "jsonrpc": "2.0", "id": id, "error": error })
    }
}

/// Message reçu, tel quel.
#[derive(Debug, Deserialize)]
struct Envelope {
    #[serde(default)]
    jsonrpc: String,
    #[serde(default)]
    id: Option<Value>,
    #[serde(default)]
    method: Option<String>,
    #[serde(default)]
    params: Value,
}

/// Ce que l'agent demande.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// Poignée de main, avec la version que l'agent préfère.
    Initialize {
        version: String,
    },
    Discover,
    Ping,
    ListTools,
    CallTool {
        name: String,
        arguments: Value,
    },
}

/// Message compris.
#[derive(Debug, PartialEq)]
pub enum Message {
    /// Il attend une réponse. `modern` : au format de la version courante.
    Request { id: Value, modern: bool, call: Call },
    /// Il n'en attend pas.
    Notification,
}

/// Lit un message et vérifie qu'il est complet. L'erreur vient avec l'identifiant de la
/// demande, s'il a pu être lu.
pub fn read(body: &[u8], headers: &HeaderMap) -> Result<Message, (Option<Value>, Fault)> {
    let value: Value = serde_json::from_slice(body)
        .map_err(|_| (None, Fault::bad_request(PARSE_ERROR, "Parse error")))?;
    if value.is_array() {
        let fault = Fault::bad_request(INVALID_REQUEST, "Batches are not supported");
        return Err((None, fault));
    }
    let invalid = || Fault::bad_request(INVALID_REQUEST, "Invalid request");
    let message: Envelope = serde_json::from_value(value).map_err(|_| (None, invalid()))?;
    let id = message.id.filter(|id| id.is_string() || id.is_number());
    let fail = |fault: Fault| (id.clone(), fault);
    if message.jsonrpc != "2.0" {
        return Err(fail(invalid()));
    }
    let Some(method) = message.method else {
        // Une réponse : Hublot ne demande jamais rien, il n'en attend donc aucune.
        return Err(fail(invalid()));
    };
    let modern = is_modern(&method, &message.params, headers).map_err(&fail)?;
    let Some(id) = id.clone() else {
        return Ok(Message::Notification);
    };
    let call = read_call(&method, message.params, modern).map_err(&fail)?;
    Ok(Message::Request { id, modern, call })
}

/// Vrai si le message suit la version courante, faux s'il suit celles d'avant. Ses
/// en-têtes doivent dire la même chose que lui : un serveur placé devant Hublot n'a
/// peut-être lu qu'eux.
fn is_modern(method: &str, params: &Value, headers: &HeaderMap) -> Result<bool, Fault> {
    let header = |name: &str| headers.get(name).and_then(|value| value.to_str().ok());
    let announced = header("mcp-protocol-version").map(str::trim);
    let meta = params.get("_meta");
    let Some(version) = meta.and_then(|meta| meta.get(META_VERSION)) else {
        return match announced {
            _ if method == "initialize" => Ok(false),
            Some(MODERN) => Err(missing_metadata()),
            _ if method == "server/discover" => Err(missing_metadata()),
            Some(version) if !LEGACY.contains(&version) => Err(unsupported(version)),
            _ => Ok(false),
        };
    };
    let version = version.as_str().unwrap_or_default();
    if announced != Some(version) {
        return Err(mismatch("MCP-Protocol-Version"));
    }
    if version != MODERN {
        return Err(unsupported(version));
    }
    if header("mcp-method").map(str::trim) != Some(method) {
        return Err(mismatch("Mcp-Method"));
    }
    if method == "tools/call" {
        let name = header("mcp-name").and_then(decoded_header);
        if name.as_deref() != params.get("name").and_then(Value::as_str) {
            return Err(mismatch("Mcp-Name"));
        }
    }
    if !meta
        .and_then(|meta| meta.get(META_CAPABILITIES))
        .is_some_and(Value::is_object)
    {
        return Err(missing_metadata());
    }
    Ok(true)
}

/// Valeur d'un en-tête. Un nom qui n'est pas en ASCII y voyage en base64.
fn decoded_header(value: &str) -> Option<String> {
    let value = value.trim();
    match value
        .strip_prefix("=?base64?")
        .and_then(|rest| rest.strip_suffix("?="))
    {
        Some(encoded) => String::from_utf8(BASE64.decode(encoded).ok()?).ok(),
        None => Some(value.to_owned()),
    }
}

fn missing_metadata() -> Fault {
    Fault::bad_request(
        INVALID_PARAMS,
        format!("Missing {META_VERSION} or {META_CAPABILITIES} in _meta"),
    )
}

fn mismatch(header: &str) -> Fault {
    Fault::bad_request(
        HEADER_MISMATCH,
        format!("The {header} header is missing or does not match the message"),
    )
}

fn unsupported(version: &str) -> Fault {
    Fault {
        data: Some(json!({ "supported": supported_versions(), "requested": version })),
        ..Fault::bad_request(UNSUPPORTED_VERSION, "Unsupported protocol version")
    }
}

fn supported_versions() -> Vec<&'static str> {
    [MODERN].into_iter().chain(LEGACY).collect()
}

fn read_call(method: &str, mut params: Value, modern: bool) -> Result<Call, Fault> {
    Ok(match (method, modern) {
        ("initialize", false) => Call::Initialize {
            version: params["protocolVersion"]
                .as_str()
                .unwrap_or_default()
                .to_owned(),
        },
        ("ping", false) => Call::Ping,
        ("server/discover", true) => Call::Discover,
        ("tools/list", _) => Call::ListTools,
        ("tools/call", _) => {
            let Some(name) = params["name"].as_str().map(str::to_owned) else {
                return Err(Fault::invalid_params("Missing tool name"));
            };
            Call::CallTool {
                name,
                arguments: params["arguments"].take(),
            }
        }
        _ => {
            // Avant 2026, une méthode inconnue était une réponse comme une autre.
            let status = match modern {
                true => StatusCode::NOT_FOUND,
                false => StatusCode::OK,
            };
            return Err(Fault::new(status, METHOD_NOT_FOUND, "Method not found"));
        }
    })
}

/// Ce que Hublot dit de lui.
fn server_info(site: &str) -> Value {
    json!({
        "name": "hublot",
        "title": "Hublot",
        "version": env!("CARGO_PKG_VERSION"),
        "websiteUrl": site
    })
}

/// Réponse à [`Call::Initialize`] : la version demandée si Hublot la parle, sinon la plus
/// récente de celles d'avant.
pub fn initialized(version: &str, site: &str, instructions: &str) -> Value {
    let version = LEGACY
        .into_iter()
        .find(|known| *known == version)
        .unwrap_or(LEGACY[0]);
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": { "listChanged": false } },
        "serverInfo": server_info(site),
        "instructions": instructions
    })
}

/// Réponse à [`Call::Discover`].
pub fn discovered(instructions: &str) -> Value {
    json!({
        "supportedVersions": supported_versions(),
        "capabilities": { "tools": {} },
        "instructions": instructions,
        "ttlMs": SERVER_FRESH_MS,
        "cacheScope": "public"
    })
}

/// Réponse à [`Call::ListTools`].
pub fn tool_list(tools: Vec<Value>, modern: bool) -> Value {
    let mut result = json!({ "tools": tools });
    if modern {
        result["ttlMs"] = json!(TOOLS_FRESH_MS);
        result["cacheScope"] = json!("private");
    }
    result
}

/// Réponse d'un outil : ses données, et les mêmes en texte pour les agents qui ne lisent
/// que cela.
pub fn tool_answer(value: Value) -> Value {
    json!({
        "content": [{ "type": "text", "text": value.to_string() }],
        "structuredContent": value,
        "isError": false
    })
}

/// Un outil qui n'aboutit pas répond quand même : l'agent lit pourquoi, et se corrige.
pub fn tool_failure(message: &str) -> Value {
    json!({ "content": [{ "type": "text", "text": message }], "isError": true })
}

/// Réponse JSON-RPC complète.
pub fn answer(id: &Value, mut result: Value, modern: bool, site: &str) -> Value {
    if modern {
        result["resultType"] = json!("complete");
        result["_meta"] = json!({ META_SERVER: server_info(site) });
    }
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(pairs: &[(&'static str, &str)]) -> HeaderMap {
        pairs
            .iter()
            .map(|(name, value)| (name.parse().unwrap(), value.parse().unwrap()))
            .collect()
    }

    fn modern(method: &str, mut params: Value) -> Vec<u8> {
        params["_meta"] = json!({ META_VERSION: MODERN, META_CAPABILITIES: {} });
        json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params })
            .to_string()
            .into_bytes()
    }

    fn fault(body: &[u8], pairs: &[(&'static str, &str)]) -> (u16, i64) {
        let (_, fault) = read(body, &headers(pairs)).unwrap_err();
        (fault.status.as_u16(), fault.code)
    }

    const VERSION: (&str, &str) = ("mcp-protocol-version", MODERN);

    #[test]
    fn a_modern_call_is_read_with_its_headers() {
        let body = modern(
            "tools/call",
            json!({ "name": "lire", "arguments": { "a": 1 } }),
        );
        let expected = Message::Request {
            id: json!(1),
            modern: true,
            call: Call::CallTool {
                name: "lire".to_owned(),
                arguments: json!({ "a": 1 }),
            },
        };
        let method = ("mcp-method", "tools/call");
        for name in ["lire", " lire ", "=?base64?bGlyZQ==?="] {
            let read = read(&body, &headers(&[VERSION, method, ("mcp-name", name)]));
            assert_eq!(read.unwrap(), expected, "{name}");
        }
        for wrong in [
            &[VERSION, method][..],
            &[VERSION, method, ("mcp-name", "autre")],
            &[VERSION, ("mcp-method", "tools/list"), ("mcp-name", "lire")],
            &[VERSION, ("mcp-name", "lire")],
            &[method, ("mcp-name", "lire")],
            &[
                ("mcp-protocol-version", "2025-11-25"),
                method,
                ("mcp-name", "lire"),
            ],
        ] {
            assert_eq!(fault(&body, wrong), (400, HEADER_MISMATCH), "{wrong:?}");
        }
    }

    #[test]
    fn an_unknown_version_gets_the_list_of_the_known_ones() {
        let body = json!({
            "jsonrpc": "2.0", "id": "a", "method": "tools/list",
            "params": { "_meta": { META_VERSION: "1900-01-01", META_CAPABILITIES: {} } }
        });
        let sent = headers(&[("mcp-protocol-version", "1900-01-01")]);
        let (id, fault) = read(body.to_string().as_bytes(), &sent).unwrap_err();
        assert_eq!(id, Some(json!("a")));
        assert_eq!(
            (fault.status.as_u16(), fault.code),
            (400, UNSUPPORTED_VERSION)
        );
        let data = fault.data.unwrap();
        assert_eq!(data["requested"], "1900-01-01");
        assert_eq!(data["supported"][0], MODERN);
        // Le même refus sans `_meta`, comme l'enverrait un agent d'avant.
        let legacy = br#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#;
        assert_eq!(
            fault_code(legacy, &[("mcp-protocol-version", "2024-11-05")]),
            UNSUPPORTED_VERSION
        );
    }

    fn fault_code(body: &[u8], pairs: &[(&'static str, &str)]) -> i64 {
        fault(body, pairs).1
    }

    #[test]
    fn an_incomplete_modern_call_is_refused() {
        let bare = br#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#;
        assert_eq!(fault(bare, &[VERSION]), (400, INVALID_PARAMS));
        let discover = br#"{"jsonrpc":"2.0","id":1,"method":"server/discover"}"#;
        assert_eq!(fault(discover, &[]), (400, INVALID_PARAMS));
        let unknown = modern("resources/list", json!({}));
        let sent = [VERSION, ("mcp-method", "resources/list")];
        assert_eq!(fault(&unknown, &sent), (404, METHOD_NOT_FOUND));
        // Ces deux-là n'existent plus dans la version courante.
        for old in ["ping", "initialize"] {
            let body = modern(old, json!({}));
            let sent = [VERSION, ("mcp-method", old)];
            assert_eq!(fault(&body, &sent), (404, METHOD_NOT_FOUND), "{old}");
        }
    }

    #[test]
    fn an_older_agent_shakes_hands_first() {
        let read = |body: &[u8], pairs: &[(&'static str, &str)]| read(body, &headers(pairs));
        let hello = br#"{"jsonrpc":"2.0","id":0,"method":"initialize",
            "params":{"protocolVersion":"2025-06-18","capabilities":{}}}"#;
        let expected = Message::Request {
            id: json!(0),
            modern: false,
            call: Call::Initialize {
                version: "2025-06-18".to_owned(),
            },
        };
        assert_eq!(read(hello, &[]).unwrap(), expected);
        let ready = br#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#;
        let version = ("mcp-protocol-version", "2025-06-18");
        assert_eq!(read(ready, &[version]).unwrap(), Message::Notification);
        let list = br#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#;
        for pairs in [&[version][..], &[]] {
            assert!(matches!(
                read(list, pairs).unwrap(),
                Message::Request {
                    modern: false,
                    call: Call::ListTools,
                    ..
                }
            ));
        }
        assert_eq!(
            initialized("2025-06-18", "", "")["protocolVersion"],
            "2025-06-18"
        );
        assert_eq!(
            initialized("2024-11-05", "", "")["protocolVersion"],
            LEGACY[0]
        );
    }

    #[test]
    fn a_broken_message_is_explained() {
        assert_eq!(fault(b"{", &[]), (400, PARSE_ERROR));
        for wrong in [
            "[]",
            "3",
            r#"{"id":1,"method":"ping"}"#,
            r#"{"jsonrpc":"2.0","id":1,"result":{}}"#,
        ] {
            assert_eq!(
                fault(wrong.as_bytes(), &[]),
                (400, INVALID_REQUEST),
                "{wrong}"
            );
        }
    }
}
