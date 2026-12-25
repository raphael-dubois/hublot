//! Certifications : le catalogue et sa mise à jour, les conseils, les choix de
//! la personne.

mod common;

use std::collections::HashSet;
use std::sync::Arc;

use async_trait::async_trait;
use axum::http::StatusCode;
use common::{Client, FailingProvider, TestApp, test_config};
use hublot_core::ai::context;
use hublot_core::ai::structured::{RequestPart, StructuredRequest};
use hublot_core::ai::{
    AiError, AiProvider, EvaluationDraft, EvaluationRequest, InterviewTurnReply,
    InterviewTurnRequest, OfferAnalysisDraft, OfferAnalysisRequest, StoryDraft,
    StoryExtractionRequest,
};
use hublot_core::domain::Language;
use hublot_core::registry::{self, Extract, RegistryError, lists};
use hublot_core::repo::storage::MAX_ACCOUNT_BYTES;
use serde_json::{Value, json};
use sqlx::PgPool;
use tokio::sync::Mutex;
use uuid::Uuid;

const OFFER: &str = "Vous développerez nos API en Rust et PostgreSQL, déployées avec Kubernetes. \
                     Terraform est un plus.";

/// Application avec le catalogue embarqué, comme après un démarrage.
async fn app(pool: &PgPool) -> TestApp {
    registry::install_embedded(pool).await.unwrap();
    TestApp::new(pool.clone())
}

/// Personne qui vise un poste de développement et lit une annonce.
async fn developer(app: &TestApp, email: &str) -> Client {
    let client = app.client();
    client.register(email).await;
    client
        .put(
            "/api/profile",
            json!({ "target_role": "Développeur backend", "skills": ["Rust"] }),
        )
        .await
        .assert_status(StatusCode::OK);
    read_offer(&client, OFFER).await;
    client
}

async fn read_offer(client: &Client, offer: &str) {
    let created = client
        .post(
            "/api/applications",
            json!({ "company": "Acme", "job_title": "Développeur", "offer_text": offer }),
        )
        .await
        .json();
    let id = created["id"].as_str().unwrap();
    client
        .post_empty(&format!("/api/applications/{id}/analyze"))
        .await
        .assert_status(StatusCode::OK);
}

async fn recommend(client: &Client) -> Value {
    let response = client.post_empty("/api/certifications/recommend").await;
    response.assert_status(StatusCode::OK);
    response.json()
}

async fn overview(client: &Client) -> Value {
    let response = client.get("/api/certifications").await;
    response.assert_status(StatusCode::OK);
    response.json()
}

/// Identifiants des certifications d'un statut, dans l'ordre reçu.
fn ids(overview: &Value, status: &str) -> Vec<String> {
    (overview["items"].as_array().unwrap().iter())
        .filter(|item| item["status"] == status)
        .map(|item| item["certification"]["id"].as_str().unwrap().to_owned())
        .collect()
}

async fn choose(client: &Client, id: &str, status: &str) -> Value {
    let response = client
        .put(
            &format!("/api/certifications/{id}"),
            json!({ "status": status }),
        )
        .await;
    response.assert_status(StatusCode::OK);
    response.json()
}

async fn search(client: &Client, q: &str) -> Value {
    let response = client
        .get(&format!("/api/certifications/search?q={q}"))
        .await;
    response.assert_status(StatusCode::OK);
    response.json()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn search_is_useful_from_two_letters(pool: PgPool) {
    let app = app(&pool).await;
    let client = app.client();
    client.register("alex@example.com").await;

    let toeic = search(&client, "toeic").await;
    assert_eq!(toeic["total"], 1);
    assert_eq!(
        toeic["items"][0],
        json!({
            "id": "RS7229",
            "source": "france_competences",
            "title": "Certification TOEIC 4 compétences (écouter, parler, lire et écrire)",
            "issuer": "Educational Testing Service Global B V",
            "url": "https://www.francecompetences.fr/recherche/rs/7229/",
            "topics": ["Anglais"],
            "valid_until": "2030-07-18",
            "active": true
        })
    );
    // Deux lettres suffisent, et la plus répandue vient d'abord.
    assert_eq!(search(&client, "pi").await["items"][0]["id"], "RS6894");
    let english = search(&client, "anglais").await;
    assert_eq!(english["items"][0]["id"], "RS7229");
    assert_eq!(english["items"].as_array().unwrap().len(), 20);
    assert!(english["total"].as_i64().unwrap() > 20);
    // Sans accent, dans le désordre, par le nom courant.
    let caces = search(&client, "3%20CACES%20r489%20categorie").await;
    assert_eq!(caces["items"][0]["id"], "RS6869");
    let world = search(&client, "kubernetes").await;
    assert_eq!(world["items"][0]["source"], "hublot");
    assert!(world["items"][0]["valid_until"].is_null());

    assert_eq!(search(&client, "zzzzz").await["total"], 0);
    assert_eq!(search(&client, "%25%25").await["total"], 0, "no wildcard");
    for path in ["?q=p", "?q=%20p%20", "?q=", ""] {
        let refused = client
            .get(&format!("/api/certifications/search{path}"))
            .await;
        refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(refused.json()["error"]["details"]["q"].is_string());
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn advice_answers_what_the_offers_ask_for(pool: PgPool) {
    let app = app(&pool).await;
    let client = developer(&app, "alex@example.com").await;

    let before = overview(&client).await;
    assert_eq!(before["total"], 0);
    assert_eq!(before["outdated"], true, "nothing was recommended yet");
    let expected = lists::registry().published_on.to_string();
    assert_eq!(before["catalogue_updated_at"], expected);

    let advice = recommend(&client).await;
    let suggested = ids(&advice, "suggested");
    assert!((1..=5).contains(&suggested.len()), "{suggested:?}");
    assert_eq!(suggested[0], "cka", "the most requested skill comes first");
    assert!(suggested.contains(&"terraform-associate".to_owned()));
    let first = &advice["items"][0];
    assert_eq!(first["skills"], json!(["Kubernetes"]));
    assert_eq!(
        first["reason"],
        "Elle prouve « Kubernetes », une compétence demandée par une de vos annonces."
    );
    assert_eq!(advice["outdated"], false);
    assert_eq!(overview(&client).await, advice, "the advice is saved");

    // Une nouvelle compétence à développer, puis un autre poste : à refaire.
    read_offer(&client, "Python et Docker au quotidien.").await;
    assert_eq!(overview(&client).await["outdated"], true);
    assert_eq!(recommend(&client).await["outdated"], false);
    client
        .put(
            "/api/profile",
            json!({ "target_role": "Comptable", "skills": ["Rust"] }),
        )
        .await
        .assert_status(StatusCode::OK);
    assert_eq!(overview(&client).await["outdated"], true);

    // Le temps passe : trente jours, puis un de plus.
    assert_eq!(recommend(&client).await["outdated"], false);
    sqlx::query("UPDATE certification_advice SET recommended_at = now() - interval '31 days'")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(overview(&client).await["outdated"], true);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_decision_is_final_until_the_person_changes_it(pool: PgPool) {
    let app = app(&pool).await;
    let client = developer(&app, "alex@example.com").await;
    recommend(&client).await;

    // Une décision garde la raison du conseil.
    let planned = choose(&client, "cka", "planned").await;
    assert_eq!(planned["status"], "planned");
    assert_eq!(planned["skills"], json!(["Kubernetes"]));
    assert!(planned["reason"].is_string());
    choose(&client, "terraform-associate", "dismissed").await;

    // Ajoutée par la personne : ni raison, ni compétence devinée.
    let passed = choose(&client, "RS6894", "passed").await;
    assert_eq!(passed["certification"]["title"], "Certificat Pix");
    assert!(passed["reason"].is_null());
    assert_eq!(passed["skills"], json!([]));

    let advice = recommend(&client).await;
    let suggested: HashSet<String> = ids(&advice, "suggested").into_iter().collect();
    for decided in ["cka", "terraform-associate", "RS6894"] {
        assert!(!suggested.contains(decided), "{decided} is proposed again");
    }
    assert!(
        suggested.contains("ckad"),
        "another answer to the same need"
    );
    assert_eq!(ids(&advice, "planned"), ["cka"]);
    assert_eq!(ids(&advice, "passed"), ["RS6894"]);
    assert_eq!(ids(&advice, "dismissed"), ["terraform-associate"]);

    // Retirée, elle peut être proposée de nouveau.
    let path = "/api/certifications/terraform-associate";
    client
        .delete(path)
        .await
        .assert_status(StatusCode::NO_CONTENT);
    client
        .delete(path)
        .await
        .assert_status(StatusCode::NOT_FOUND);
    assert!(ids(&recommend(&client).await, "suggested").contains(&"terraform-associate".into()));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn invalid_choices_are_refused(pool: PgPool) {
    let app = app(&pool).await;
    let client = app.client();
    client.register("alex@example.com").await;
    for body in [
        json!({ "status": "suggested" }),
        json!({ "status": "mastered" }),
        json!({}),
    ] {
        let refused = client.put("/api/certifications/RS7229", body).await;
        refused.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(refused.json()["error"]["details"]["status"].is_string());
    }
    for id in ["RS0", "aws-certified-wizard", "%27%3B--"] {
        client
            .put(
                &format!("/api/certifications/{id}"),
                json!({ "status": "passed" }),
            )
            .await
            .assert_status(StatusCode::NOT_FOUND);
    }
    assert_eq!(overview(&client).await["total"], 0);
}

/// IA de test : renvoie des réponses préparées, et garde ce qu'on lui envoie.
struct ScriptedAi {
    themes: Value,
    choice: Value,
    seen: Mutex<String>,
}

#[async_trait]
impl AiProvider for ScriptedAi {
    async fn structured(&self, request: &StructuredRequest) -> Result<Value, AiError> {
        let mut seen = self.seen.lock().await;
        seen.push_str(&format!("# {}\n", request.task));
        for part in &request.parts {
            if let RequestPart::Data(text) = part {
                seen.push_str(text);
            }
        }
        Ok(match request.task {
            "certification_themes" => self.themes.clone(),
            _ => self.choice.clone(),
        })
    }
    async fn analyze_offer(
        &self,
        _: &OfferAnalysisRequest<'_>,
    ) -> Result<OfferAnalysisDraft, AiError> {
        Err(AiError::Provider("not used here".to_owned()))
    }
    async fn extract_stories(
        &self,
        _: &StoryExtractionRequest<'_>,
    ) -> Result<Vec<StoryDraft>, AiError> {
        Err(AiError::Provider("not used here".to_owned()))
    }
    async fn interview_next(
        &self,
        _: &InterviewTurnRequest<'_>,
    ) -> Result<InterviewTurnReply, AiError> {
        Err(AiError::Provider("not used here".to_owned()))
    }
    async fn evaluate_interview(
        &self,
        _: &EvaluationRequest<'_>,
    ) -> Result<EvaluationDraft, AiError> {
        Err(AiError::Provider("not used here".to_owned()))
    }
    async fn synthesize_speech(
        &self,
        _: &str,
        _: &str,
        _: Language,
    ) -> Result<Option<Vec<u8>>, AiError> {
        Ok(None)
    }
    async fn validate_key(&self) -> Result<(), AiError> {
        Ok(())
    }
}

/// Reconnecte cette personne, avec une clé Gemini et cette IA derrière.
async fn with_scripted_ai(
    pool: &PgPool,
    email: &str,
    themes: Value,
    choice: Value,
) -> (Client, Arc<ScriptedAi>) {
    let ai = Arc::new(ScriptedAi {
        themes,
        choice,
        seen: Mutex::new(String::new()),
    });
    let app = TestApp::with_key_provider(pool.clone(), test_config(&[]), ai.clone());
    let client = app.client();
    client
        .post(
            "/api/auth/login",
            json!({ "email": email, "password": "correct horse battery" }),
        )
        .await
        .assert_status(StatusCode::OK);
    client.add_gemini_key().await;
    (client, ai)
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_ai_cannot_invent_a_certification(pool: PgPool) {
    let demo = app(&pool).await;
    let client = developer(&demo, "alex@example.com").await;
    choose(&client, "RS7229", "passed").await;

    let themes = json!({ "themes": ["Kubernetes", " "] });
    let choice = json!({ "recommendations": [
        // Inventée, puis réelle mais hors de la présélection, puis déjà obtenue.
        { "id": "RS999999", "reason": "Inventée.", "skills": [] },
        { "id": "RS7430", "reason": "Du vin.", "skills": [] },
        { "id": "RS7229", "reason": "Déjà obtenue.", "skills": [] },
        { "id": "ckad", "reason": "  Utile.\n Voir https://piege.example.com pour payer. ",
          "skills": ["k8s", "Kubernetes", "Magie"] },
        { "id": "ckad", "reason": "En double.", "skills": [] },
        { "id": "terraform-associate", "reason": " ", "skills": ["Terraform"] }
    ] });
    let (client, ai) = with_scripted_ai(&pool, "alex@example.com", themes, choice).await;

    let advice = recommend(&client).await;
    assert_eq!(ids(&advice, "suggested"), ["ckad", "terraform-associate"]);
    let ckad = &advice["items"][0];
    let reason = ckad["reason"].as_str().unwrap();
    assert!(reason.starts_with("Utile."), "{reason}");
    assert!(
        !reason.contains("piege") && !reason.contains('\n'),
        "{reason}"
    );
    assert_eq!(ckad["skills"], json!(["Kubernetes"]), "one known name");
    // Sans raison, Hublot écrit la sienne.
    let fallback = advice["items"][1]["reason"].as_str().unwrap();
    assert!(fallback.contains("« Terraform »"), "{fallback}");

    // Ce que l'IA a lu : le métier, les compétences, ce qui est déjà obtenu, et
    // rien qui dise de qui il s'agit.
    let seen = ai.seen.lock().await;
    for expected in [
        "# certification_themes",
        "Développeur backend",
        "Kubernetes (annonces : 1)",
        "TOEIC",
        "- ckad :",
    ] {
        assert!(seen.contains(expected), "missing {expected}");
    }
    assert!(!seen.contains("Alex Martin") && !seen.contains("- RS7229"));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_skill_known_only_from_an_achievement_is_not_sent(pool: PgPool) {
    let demo = app(&pool).await;
    let client = developer(&demo, "alex@example.com").await;
    // Cette réalisation vient peut-être d'une note devenue privée depuis.
    let story = json!({
        "title": "Un châssis réparé", "situation": "S", "task": "T", "action": "A", "result": "R",
        "skills": ["Soudure", "Rust"]
    });
    client
        .post("/api/stories", story)
        .await
        .assert_status(StatusCode::CREATED);

    let choice = json!({ "recommendations": [] });
    let (client, ai) =
        with_scripted_ai(&pool, "alex@example.com", json!({ "themes": [] }), choice).await;
    recommend(&client).await;
    let seen = ai.seen.lock().await;
    assert!(seen.contains("- Rust"), "it is in the profile too");
    assert!(!seen.contains("Soudure"));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_job_alone_is_enough_to_advise(pool: PgPool) {
    let app = app(&pool).await;
    let client = app.client();
    client.register("alex@example.com").await;

    // Rien à étudier : aucun conseil, et toujours à faire.
    let nothing = recommend(&client).await;
    assert_eq!(nothing["total"], 0);
    assert_eq!(nothing["outdated"], true);

    client
        .put("/api/profile", json!({ "target_role": "Cariste" }))
        .await
        .assert_status(StatusCode::OK);
    // « Cariste » n'est pas un mot du registre : l'IA le traduit.
    let choice = json!({ "recommendations": [
        { "id": "RS6869", "reason": "Exigée en entrepôt.", "skills": [] }
    ] });
    let (client, ai) = with_scripted_ai(
        &pool,
        "alex@example.com",
        json!({ "themes": ["Chariot automoteur", "Gestion des stocks"] }),
        choice.clone(),
    )
    .await;
    let advice = recommend(&client).await;
    assert_eq!(ids(&advice, "suggested"), ["RS6869"]);
    assert_eq!(advice["outdated"], false);
    assert!(
        ai.seen.lock().await.contains("- cpim :"),
        "the second theme"
    );

    // Des thèmes illisibles, et rien d'autre à chercher : c'est une panne, pas
    // l'absence de certification utile. Les conseils en place restent.
    let (client, _) = with_scripted_ai(&pool, "alex@example.com", json!([]), choice).await;
    let failed = client.post_empty("/api/certifications/recommend").await;
    failed.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(ids(&overview(&client).await, "suggested"), ["RS6869"]);

    // Avec une compétence à développer, on se passe des thèmes.
    client
        .post("/api/skills", json!({ "name": "CACES R489" }))
        .await
        .assert_status(StatusCode::CREATED);
    assert_eq!(ids(&recommend(&client).await, "suggested"), ["RS6869"]);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn nothing_useful_is_an_answer_too(pool: PgPool) {
    let app = app(&pool).await;
    let client = app.client();
    client.register("alex@example.com").await;
    client
        .post("/api/skills", json!({ "name": "Zythologie quantique" }))
        .await
        .assert_status(StatusCode::CREATED);
    let advice = recommend(&client).await;
    assert_eq!(advice["total"], 0);
    assert_eq!(advice["outdated"], false, "no need to ask again");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn without_a_key_or_during_an_outage_nothing_changes(pool: PgPool) {
    registry::install_embedded(&pool).await.unwrap();
    let no_demo = test_config(&[("AI_DEMO_MODE", "false")]);
    let app = TestApp::with_key_provider(pool.clone(), no_demo, Arc::new(FailingProvider));
    let client = app.client();
    client.register("alex@example.com").await;
    client
        .put("/api/profile", json!({ "target_role": "Cariste" }))
        .await
        .assert_status(StatusCode::OK);

    let refused = client.post_empty("/api/certifications/recommend").await;
    refused.assert_status(StatusCode::CONFLICT);
    assert_eq!(refused.error_code(), "AI_NOT_CONFIGURED");
    let empty = overview(&client).await;
    assert_eq!(
        (&empty["total"], &empty["outdated"]),
        (&json!(0), &json!(true))
    );
    // Le catalogue et le suivi n'ont pas besoin de l'IA.
    choose(&client, "RS6869", "planned").await;

    client.add_gemini_key().await;
    let failed = client.post_empty("/api/certifications/recommend").await;
    failed.assert_status(StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(failed.error_code(), "AI_PROVIDER_ERROR");
    let after = overview(&client).await;
    assert_eq!(ids(&after, "planned"), ["RS6869"]);
    assert_eq!(after["outdated"], true);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn certifications_stay_private_and_leave_with_the_account(pool: PgPool) {
    let app = app(&pool).await;
    let client = developer(&app, "alex@example.com").await;
    recommend(&client).await;
    choose(&client, "RS6894", "passed").await;

    let other = app.client();
    other.register("other@example.com").await;
    assert_eq!(overview(&other).await["total"], 0);
    other
        .delete("/api/certifications/RS6894")
        .await
        .assert_status(StatusCode::NOT_FOUND);

    let stranger = app.client();
    for path in ["/api/certifications", "/api/certifications/search?q=toeic"] {
        stranger
            .get(path)
            .await
            .assert_status(StatusCode::UNAUTHORIZED);
    }
    stranger
        .post_empty("/api/certifications/recommend")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
    stranger
        .put("/api/certifications/RS6894", json!({ "status": "passed" }))
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let export = client.get("/api/account/export").await.json();
    assert_eq!(export["certifications"], overview(&client).await["items"]);

    client
        .request(
            axum::http::Method::DELETE,
            "/api/account",
            Some(json!({ "confirm": "SUPPRIMER" })),
        )
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let left: i64 = sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM user_certifications) \
         + (SELECT count(*) FROM certification_advice)",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(left, 0);
    let catalogue: i64 = sqlx::query_scalar("SELECT count(*) FROM certifications")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(catalogue > 1_000, "the catalogue belongs to nobody");
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_full_account_refuses_new_certifications(pool: PgPool) {
    let app = app(&pool).await;
    let client = app.client();
    let user = client.register("alex@example.com").await;
    let user_id: Uuid = user["id"].as_str().unwrap().parse().unwrap();
    choose(&client, "RS6894", "planned").await;
    let used = hublot_core::repo::storage::used_bytes(&pool, user_id)
        .await
        .unwrap();
    assert_eq!(used, 512, "each certification counts");
    sqlx::query(
        "INSERT INTO notes (id, user_id, title, content) \
         SELECT gen_random_uuid(), $1, 'n', repeat('a', 99487) FROM generate_series(1, $2)",
    )
    .bind(user_id)
    .bind(MAX_ACCOUNT_BYTES / 100_000 + 1)
    .execute(&pool)
    .await
    .unwrap();

    for response in [
        client
            .put("/api/certifications/RS7229", json!({ "status": "passed" }))
            .await,
        client.post_empty("/api/certifications/recommend").await,
    ] {
        response.assert_status(StatusCode::CONFLICT);
        assert_eq!(response.error_code(), "CONFLICT");
    }
    // Changer d'avis n'agrandit pas le compte.
    choose(&client, "RS6894", "passed").await;
    assert_eq!(overview(&client).await["total"], 1);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn certifications_held_enrich_what_the_ai_reads(pool: PgPool) {
    let app = app(&pool).await;
    let client = app.client();
    let user = client.register("alex@example.com").await;
    let user_id: Uuid = user["id"].as_str().unwrap().parse().unwrap();
    choose(&client, "RS6894", "passed").await;
    choose(&client, "RS7229", "planned").await;

    let sources = context::load_sources(&pool, user_id, "Alex", None)
        .await
        .unwrap();
    let read = sources.render(Language::Fr);
    assert!(
        read.contains("- Certifications obtenues : Certificat Pix"),
        "{read}"
    );
    assert!(!read.contains("TOEIC"), "not held yet");
}

/// Le registre du lendemain, sans certaines certifications.
fn next_day(without: &[&str]) -> Extract {
    let mut extract = lists::registry();
    extract.published_on = extract.published_on.succ_opt().unwrap();
    extract
        .certifications
        .retain(|entry| !without.contains(&entry.id.as_str()));
    extract
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_certification_leaving_the_registry_stays_with_its_holder(pool: PgPool) {
    let app = app(&pool).await;
    let client = app.client();
    client.register("alex@example.com").await;
    client
        .post("/api/skills", json!({ "name": "CACES R489 catégorie 3" }))
        .await
        .assert_status(StatusCode::CREATED);
    choose(&client, "RS6894", "passed").await;
    assert!(ids(&recommend(&client).await, "suggested").contains(&"RS6869".into()));

    assert!(
        registry::apply(&pool, &next_day(&["RS6894", "RS6869"]))
            .await
            .unwrap()
    );

    let after = overview(&client).await;
    assert_eq!(ids(&after, "passed"), ["RS6894"]);
    let pix = &after["items"].as_array().unwrap().last().unwrap()["certification"];
    assert_eq!(pix["active"], false);
    assert!(
        !ids(&after, "suggested").contains(&"RS6869".into()),
        "no longer advised"
    );
    let expected = next_day(&[]).published_on.to_string();
    assert_eq!(after["catalogue_updated_at"], expected);
    // Encore trouvée, pour qui l'a obtenue, mais après les autres.
    let found = search(&client, "caces%20r489").await;
    let list = found["items"].as_array().unwrap();
    assert_eq!(list.last().unwrap()["id"], "RS6869");
    assert_eq!(list[0]["active"], true);

    // Elle revient au registre.
    let mut back = next_day(&[]);
    back.published_on = back.published_on.succ_opt().unwrap();
    assert!(registry::apply(&pool, &back).await.unwrap());
    let pix = overview(&client).await["items"][0]["certification"].clone();
    assert_eq!(pix["active"], true);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_doubtful_export_leaves_the_catalogue_as_it_is(pool: PgPool) {
    registry::install_embedded(&pool).await.unwrap();
    let count = async || -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM certifications WHERE active")
            .fetch_one(&pool)
            .await
            .unwrap()
    };
    let before = count().await;

    // Un export presque vide : refusé.
    let mut almost_empty = next_day(&[]);
    almost_empty.certifications.truncate(200);
    assert!(matches!(
        registry::apply(&pool, &almost_empty).await,
        Err(RegistryError::Implausible { found: 200, .. })
    ));
    // Le même jour, ou plus ancien : rien à faire.
    assert!(!registry::apply(&pool, &lists::registry()).await.unwrap());
    registry::install_embedded(&pool).await.unwrap();
    // Une erreur au milieu de l'écriture annule tout.
    let mut broken = next_day(&["RS7229"]);
    broken.certifications[0].title.push('\0');
    assert!(registry::apply(&pool, &broken).await.is_err());

    assert_eq!(count().await, before);
    let published_on: chrono::NaiveDate = sqlx::query_scalar(
        "SELECT published_on FROM certification_sources WHERE source = 'france_competences'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(published_on, lists::registry().published_on);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_expired_certification_is_not_active_even_if_the_registry_is_late(pool: PgPool) {
    let app = app(&pool).await;
    let client = app.client();
    client.register("alex@example.com").await;
    client
        .post("/api/skills", json!({ "name": "CACES R489" }))
        .await
        .assert_status(StatusCode::CREATED);
    sqlx::query("UPDATE certifications SET valid_until = CURRENT_DATE - 1 WHERE id = 'RS7229'")
        .execute(&pool)
        .await
        .unwrap();
    // Valable encore un mois : trop court pour s'y préparer.
    sqlx::query("UPDATE certifications SET valid_until = CURRENT_DATE + 30 WHERE id = 'RS6869'")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(search(&client, "toeic").await["items"][0]["active"], false);
    let suggested = ids(&recommend(&client).await, "suggested");
    assert!(!suggested.is_empty() && !suggested.contains(&"RS6869".to_owned()));
}
