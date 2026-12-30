//! Un agent, vu de l'extérieur : il parle MCP à Hublot avec une clé ou un jeton, sans
//! navigateur ni cookie.

use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use serde_json::{Value, json};

use super::{Client, TestApp, TestResponse};

/// Version courante de MCP.
pub const MODERN: &str = "2026-07-28";

pub struct Agent {
    http: Client,
    secret: String,
}

impl Agent {
    pub fn new(app: &TestApp, secret: &str) -> Self {
        Self {
            http: app.client(),
            secret: secret.to_owned(),
        }
    }

    /// Demande comme le veut la version courante.
    pub async fn ask(&self, method: &str, mut params: Value) -> TestResponse {
        params["_meta"] = json!({
            "io.modelcontextprotocol/protocolVersion": MODERN,
            "io.modelcontextprotocol/clientCapabilities": {}
        });
        let name = params["name"].as_str().unwrap_or_default().to_owned();
        let message = json!({ "jsonrpc": "2.0", "id": 7, "method": method, "params": params });
        let headers = [
            ("mcp-protocol-version", MODERN),
            ("mcp-method", method),
            ("mcp-name", &name),
        ];
        self.send(&headers, &message).await
    }

    /// Message brut, avec ces en-têtes.
    pub async fn send(&self, headers: &[(&str, &str)], message: &Value) -> TestResponse {
        let mut request = Request::post("/mcp")
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::ACCEPT, "application/json, text/event-stream")
            .header(header::AUTHORIZATION, format!("Bearer {}", self.secret));
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let body = Body::from(message.to_string());
        self.http.send(request.body(body).unwrap()).await
    }

    /// Noms des outils proposés.
    pub async fn tools(&self) -> Vec<String> {
        let answer = self.ask("tools/list", json!({})).await;
        answer.assert_status(StatusCode::OK);
        let tools = answer.json()["result"]["tools"].clone();
        let names = tools.as_array().unwrap().iter();
        names
            .map(|tool| tool["name"].as_str().unwrap().to_owned())
            .collect()
    }

    async fn call(&self, tool: &str, arguments: Value) -> Value {
        let params = json!({ "name": tool, "arguments": arguments });
        let answer = self.ask("tools/call", params).await;
        answer.assert_status(StatusCode::OK);
        answer.json()["result"].clone()
    }

    /// Appelle un outil qui doit répondre.
    pub async fn uses(&self, tool: &str, arguments: Value) -> Value {
        let result = self.call(tool, arguments).await;
        assert_eq!(result["isError"], false, "{tool}: {result}");
        // Les agents qui ne lisent que le texte y trouvent la même chose.
        let text = result["content"][0]["text"].as_str().unwrap();
        let read: Value = serde_json::from_str(text).unwrap();
        assert_eq!(read, result["structuredContent"]);
        read
    }

    /// Appelle un outil qui doit refuser, et renvoie son explication.
    pub async fn is_refused(&self, tool: &str, arguments: Value) -> String {
        let result = self.call(tool, arguments).await;
        assert_eq!(result["isError"], true, "{tool}: {result}");
        result["content"][0]["text"].as_str().unwrap().to_owned()
    }
}

/// La personne crée une clé d'accès, avec ces droits. Renvoie l'agent et sa clé.
pub async fn new_key(client: &Client, name: &str, rights: Value) -> (Value, String) {
    let mut body = rights;
    body["name"] = json!(name);
    let created = client.post("/api/agents", body).await;
    created.assert_status(StatusCode::CREATED);
    let created = created.json();
    let key = created["key"].as_str().unwrap().to_owned();
    (created["agent"].clone(), key)
}
