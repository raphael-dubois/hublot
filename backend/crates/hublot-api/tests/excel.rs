//! Fichier Excel à montrer à un conseiller : ce que contient chaque feuille, et
//! ce qui n'y entre pas.

mod common;

use std::io::Cursor;
use std::time::Duration;

use axum::http::{StatusCode, header};
use calamine::{Data, Reader, Xlsx};
use common::{Client, FormPart, TestApp, test_config};
use hublot_api::AppState;
use hublot_api::gate::Gate;
use hublot_core::registry;
use serde_json::{Value, json};
use sqlx::PgPool;
use time::OffsetDateTime;
use time::macros::format_description;

const OFFER: &str = "Vous développerez nos API en Rust et PostgreSQL, déployées avec Kubernetes. \
                     Terraform est un plus.";

/// Fichier téléchargé, relu avec un autre outil que celui qui l'a écrit.
struct File(Xlsx<Cursor<Vec<u8>>>);

impl File {
    async fn download(client: &Client) -> Self {
        let response = client.get("/api/skills/export").await;
        response.assert_status(StatusCode::OK);
        assert_eq!(
            response.headers[header::CONTENT_DISPOSITION],
            "attachment; filename=\"hublot-competences.xlsx\""
        );
        assert_eq!(
            response.headers[header::CONTENT_TYPE],
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        Self(Xlsx::new(Cursor::new(response.body.to_vec())).unwrap())
    }

    /// Lignes d'une feuille : son titre, son bilan, les titres des colonnes, puis
    /// le tableau. Une date s'écrit « 2026-12-20 ».
    fn rows(&mut self, sheet: &str) -> Vec<Vec<String>> {
        let text = |cell: &Data| match cell {
            Data::DateTime(date) => {
                let (year, month, day, ..) = date.to_ymd_hms_milli();
                format!("{year}-{month:02}-{day:02}")
            }
            cell => cell.to_string(),
        };
        let range = self.0.worksheet_range(sheet).unwrap();
        range
            .rows()
            .map(|row| row.iter().map(text).collect())
            .collect()
    }

    /// Le tableau seul.
    fn table(&mut self, sheet: &str) -> Vec<Vec<String>> {
        self.rows(sheet).split_off(3)
    }

    /// Première colonne du tableau.
    fn names(&mut self, sheet: &str) -> Vec<String> {
        let table = self.table(sheet);
        table.into_iter().map(|mut row| row.remove(0)).collect()
    }
}

async fn post(client: &Client, path: &str, body: Value) -> Value {
    let created = client.post(path, body).await;
    created.assert_status(StatusCode::CREATED);
    created.json()
}

async fn patch(client: &Client, path: &str, body: Value) {
    client.patch(path, body).await.assert_status(StatusCode::OK);
}

/// Personne qui a deux annonces analysées, une réalisation et un profil.
async fn setup(app: &TestApp) -> Client {
    let client = app.client();
    client.register("alex@example.com").await;
    client
        .put("/api/profile", json!({ "skills": ["Rust", "Figma"] }))
        .await
        .assert_status(StatusCode::OK);
    for (company, offer, applied_at) in [
        ("Boréal", OFFER, "2026-12-01"),
        ("Acme", "Kubernetes et Rust au quotidien.", "2026-12-20"),
    ] {
        let application = post(
            &client,
            "/api/applications",
            json!({
                "company": company, "job_title": "Développeur backend", "offer_text": offer,
                "status": "applied", "applied_at": applied_at, "follow_up_at": "2027-01-04",
                "contract_type": "cdi", "location": "Lyon", "remote_policy": "hybrid",
                "salary": "38-42 k€", "source": "company_site",
                "offer_url": "https://www.example.com/d%C3%A9veloppeur",
            }),
        )
        .await;
        let id = application["id"].as_str().unwrap();
        client
            .post_empty(&format!("/api/applications/{id}/analyze"))
            .await
            .assert_status(StatusCode::OK);
    }
    post(
        &client,
        "/api/stories",
        json!({
            "title": "Migration", "situation": "Une base lente.", "task": "La remplacer.",
            "action": "J'ai préparé la bascule.\nPuis je l'ai menée.", "result": "Deux fois plus rapide.",
            "skills": ["Rust", "PostgreSQL"],
        }),
    )
    .await;
    client
}

/// Mène une simulation de trois questions sur Kubernetes, et renvoie sa note.
async fn practise_kubernetes(client: &Client) -> String {
    let started = post(
        client,
        "/api/mock-interviews",
        json!({ "kind": "mixed", "question_count": 3, "focus_skills": ["Kubernetes"] }),
    )
    .await;
    let interview = format!(
        "/api/mock-interviews/{}",
        started["interview"]["id"].as_str().unwrap()
    );
    for index in ["0", "1", "2"] {
        let parts = [
            FormPart::Text("index", index),
            FormPart::Text("text", "J'ai déployé trois services sur un cluster."),
        ];
        client
            .post_multipart(&format!("{interview}/answer"), &parts)
            .await
            .assert_status(StatusCode::OK);
    }
    let finished = client.post_empty(&format!("{interview}/finish")).await;
    finished.assert_status(StatusCode::OK);
    finished.json()["evaluation"]["skills"][0]["score"].to_string()
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_file_answers_what_can_i_do_and_where_am_i(pool: PgPool) {
    registry::install_embedded(&pool).await.unwrap();
    let app = TestApp::new(pool);
    let client = setup(&app).await;
    patch(
        &client,
        "/api/skills/kubernetes",
        json!({ "status": "learning" }),
    )
    .await;
    client
        .post_empty("/api/skills/kubernetes/plan")
        .await
        .assert_status(StatusCode::OK);
    let score = practise_kubernetes(&client).await;
    for (id, status) in [("RS7229", "planned"), ("RS6894", "dismissed")] {
        client
            .put(
                &format!("/api/certifications/{id}"),
                json!({ "status": status }),
            )
            .await
            .assert_status(StatusCode::OK);
    }

    let mut file = File::download(&client).await;
    assert_eq!(
        file.0.sheet_names(),
        [
            "Compétences",
            "À développer",
            "Réalisations",
            "Certifications",
            "Candidatures"
        ]
    );

    let skills = file.rows("Compétences");
    let day_first = format_description!("[day]/[month]/[year]");
    let today = OffsetDateTime::now_utc().format(day_first).unwrap();
    assert_eq!(skills[0][0], "Compétences");
    assert_eq!(
        skills[1][0],
        format!("Préparé par Alex Martin le {today}. 3 acquises, 1 en cours, 1 à développer.")
    );
    assert_eq!(
        skills[2],
        [
            "Compétence",
            "Statut",
            "Au profil",
            "Annonces qui la demandent",
            "Dont exigée",
            "Réalisations qui la prouvent",
            "Dernière note d'entraînement, sur 100"
        ]
    );
    // Ce que la personne sait faire d'abord, le plus demandé en tête.
    assert_eq!(skills[3], ["Rust", "Acquise", "Oui", "2", "2", "1", ""]);
    assert_eq!(
        skills[4],
        ["PostgreSQL", "Acquise", "Non", "1", "1", "1", ""]
    );
    assert_eq!(skills[5], ["Figma", "Acquise", "Oui", "0", "0", "0", ""]);
    assert_eq!(
        skills[6],
        ["Kubernetes", "En cours", "Non", "2", "2", "0", &score]
    );
    assert_eq!(skills[7][..2], ["Terraform", "À développer"]);

    let to_learn = file.table("À développer");
    assert_eq!(
        to_learn[0][..5],
        ["Kubernetes", "En cours", "2", "2", "Acme, Boréal"]
    );
    assert!(to_learn[0][5].starts_with("0 étape sur "), "{to_learn:?}");
    assert_eq!(
        to_learn[1],
        ["Terraform", "À développer", "1", "0", "Boréal", ""]
    );

    assert_eq!(
        file.table("Réalisations"),
        [[
            "Migration",
            "Une base lente.",
            "La remplacer.",
            "J'ai préparé la bascule.\nPuis je l'ai menée.",
            "Deux fois plus rapide.",
            "Rust, PostgreSQL"
        ]]
    );

    let known = client.get("/api/certifications").await.json();
    let toeic = &known["items"][0]["certification"];
    let certifications = file.table("Certifications");
    assert_eq!(certifications.len(), 1, "a dismissed one is not shown");
    for (cell, expected) in certifications[0].iter().zip([
        toeic["title"].as_str().unwrap(),
        "Prévue",
        toeic["issuer"].as_str().unwrap(),
        toeic["valid_until"].as_str().unwrap(),
        "francecompetences.fr",
    ]) {
        assert_eq!(cell, expected);
    }

    // Les dernières envoyées d'abord.
    let applications = file.table("Candidatures");
    assert_eq!(applications.len(), 2);
    assert_eq!(
        applications[0][..10],
        [
            "Acme",
            "Développeur backend",
            "Envoyée",
            "CDI",
            "Lyon",
            "Hybride",
            "38-42 k€",
            "Site de l'entreprise",
            "2026-12-20",
            "2027-01-04"
        ]
    );
    assert!(
        applications[0][10]
            .parse::<u8>()
            .is_ok_and(|score| score <= 100)
    );
    assert_eq!(applications[0][11], "example.com");
    assert_eq!(applications[1][0], "Boréal");
    let links = file.0.hyperlinks_by_sheet_name("Candidatures").unwrap();
    assert_eq!(
        links[0].target.as_deref(),
        Some("https://www.example.com/d%C3%A9veloppeur")
    );
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn what_the_person_keeps_private_or_sets_aside_stays_out(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;
    let note = post(
        &client,
        "/api/notes",
        json!({ "title": "Un conflit", "content": "Confidentiel" }),
    )
    .await;
    post(
        &client,
        "/api/stories",
        json!({
            "title": "Médiation", "situation": "S", "task": "T", "action": "A", "result": "R",
            "skills": ["Rust", "Négociation"], "source_note_id": note["id"],
        }),
    )
    .await;
    let mut before = File::download(&client).await;
    assert_eq!(before.names("Réalisations"), ["Médiation", "Migration"]);
    assert!(before.names("Compétences").contains(&"Négociation".into()));

    // La note devient privée : sa réalisation, et ce qu'elle seule prouvait,
    // disparaissent du fichier. Le reste du suivi ne change pas.
    let note = format!("/api/notes/{}", note["id"].as_str().unwrap());
    patch(&client, &note, json!({ "is_private": true })).await;
    patch(&client, "/api/skills/figma", json!({ "status": "ignored" })).await;
    let mut after = File::download(&client).await;
    assert_eq!(after.names("Réalisations"), ["Migration"]);
    let skills = after.table("Compétences");
    assert_eq!(skills[0], ["Rust", "Acquise", "Oui", "2", "2", "1", ""]);
    let names = after.names("Compétences");
    for hidden in ["Négociation", "Figma"] {
        assert!(!names.contains(&hidden.to_owned()), "{hidden}");
    }
    let overview = client.get("/api/skills").await.json();
    assert_eq!(overview["items"][1]["key"], "rust");
    assert_eq!(overview["items"][1]["stories"], 2);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_empty_account_gets_a_file_that_says_so(pool: PgPool) {
    let app = TestApp::new(pool);
    setup(&app).await;
    let other = app.client();
    other.register("other@example.com").await;

    let mut file = File::download(&other).await;
    for (sheet, nothing) in [
        ("Compétences", "Aucune compétence pour le moment."),
        (
            "À développer",
            "Aucune compétence à développer pour le moment.",
        ),
        ("Réalisations", "Aucune réalisation pour le moment."),
        ("Certifications", "Aucune certification pour le moment."),
        ("Candidatures", "Aucune candidature pour le moment."),
    ] {
        let rows = file.rows(sheet);
        assert_eq!(rows.len(), 2, "{sheet}: nothing from the other account");
        assert!(rows[1][0].ends_with(nothing), "{sheet}: {}", rows[1][0]);
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_file_needs_a_session_and_a_free_place(pool: PgPool) {
    let mut state = AppState::new(pool.clone(), test_config(&[]));
    state.export_gate = Gate::new(0, Duration::from_millis(10));
    let app = TestApp::from_state(state, pool);
    app.client()
        .get("/api/skills/export")
        .await
        .assert_status(StatusCode::UNAUTHORIZED);

    let client = app.client();
    client.register("alex@example.com").await;
    let busy = client.get("/api/skills/export").await;
    busy.assert_status(StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(busy.error_code(), "RATE_LIMITED");
}

/// Le fichier partage son adresse avec les compétences : « Export » en est une
/// comme une autre.
#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn a_skill_named_export_can_still_change(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;
    post(&client, "/api/skills", json!({ "name": "Export" })).await;
    patch(
        &client,
        "/api/skills/export",
        json!({ "status": "learning" }),
    )
    .await;
    let mut file = File::download(&client).await;
    assert_eq!(file.table("Compétences")[0][..2], ["Export", "En cours"]);
    client
        .delete("/api/skills/export")
        .await
        .assert_status(StatusCode::NO_CONTENT);

    let unknown = client.get("/api/skills/kubernetes").await;
    unknown.assert_status(StatusCode::NOT_FOUND);
    assert_eq!(unknown.error_code(), "NOT_FOUND");
}
