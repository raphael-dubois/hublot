//! Filtres, recherche, tris, forme allégée et facettes des candidatures.

mod common;

use axum::http::StatusCode;
use common::{Client, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use time::{OffsetDateTime, SignedDuration};

/// Crée une candidature. `analysis` : score et compétences demandées (clé, nom),
/// écrits directement en base pour ne pas dépendre de l'IA de démonstration.
async fn add(
    app: &TestApp,
    client: &Client,
    body: Value,
    analysis: Option<(i32, &[(&str, &str)])>,
) {
    let created = client.post("/api/applications", body).await;
    created.assert_status(StatusCode::CREATED);
    let Some((score, skills)) = analysis else {
        return;
    };
    let skills: Vec<Value> = skills
        .iter()
        .map(|(key, name)| {
            json!({ "key": key, "name": name, "importance": "required", "covered": false })
        })
        .collect();
    let analysis = json!({
        "score": score, "summary": "", "strengths": [], "gaps": [], "likely_questions": [],
        "advice": [], "skills": skills, "analyzed_at": "2026-12-01T10:00:00Z",
    });
    sqlx::query(
        "UPDATE applications SET match_analysis = $2, analysis_todo = false WHERE id = $1::uuid",
    )
    .bind(created.json()["id"].as_str().unwrap())
    .bind(analysis)
    .execute(&app.pool)
    .await
    .unwrap();
}

/// Date au format du contrat, à `days` jours d'aujourd'hui (UTC, comme l'API).
fn day(days: i64) -> String {
    (OffsetDateTime::now_utc().date() + SignedDuration::days(days)).to_string()
}

/// Quatre candidatures qui se distinguent sur chaque filtre.
async fn setup(app: &TestApp) -> Client {
    let client = app.client();
    client.register("alex@example.com").await;
    add(
        app,
        &client,
        json!({
            "company": "Élan Vert", "job_title": "Développeur backend", "location": "Saint-Étienne",
            "contract_type": "cdi", "source": "linkedin", "remote_policy": "hybrid",
            "status": "applied", "applied_at": "2026-11-20", "follow_up_at": day(-1),
            "offer_text": "Rejoignez une équipe passionnée. Rust, 100% télétravail le_vendredi.",
        }),
        Some((82, &[("rust", "Rust"), ("docker", "Docker")])),
    )
    .await;
    add(
        app,
        &client,
        json!({
            "company": "Zéphyr", "job_title": "Data engineer", "location": "Paris",
            "contract_type": "freelance", "source": "linkedin", "remote_policy": "remote",
            "status": "applied", "applied_at": "2026-12-01", "follow_up_at": day(3),
        }),
        Some((55, &[("docker", "Docker"), ("python", "Python")])),
    )
    .await;
    add(
        app,
        &client,
        json!({
            "company": "acier du Nord", "job_title": "Alternant développeur", "location": "Lille",
            "contract_type": "apprenticeship", "source": "referral",
            "status": "interview", "applied_at": "2026-12-10",
            "offer_text": "Votre mission : l'outillage interne en Python.",
        }),
        None,
    )
    .await;
    add(
        app,
        &client,
        json!({ "company": "Brume", "job_title": "Chargée de projet", "notes": "Voir avec Zoé" }),
        None,
    )
    .await;
    client
}

/// Entreprises trouvées, dans l'ordre de la réponse. Vérifie aussi le total.
async fn found(client: &Client, query: &str) -> Vec<String> {
    let response = client.get(&format!("/api/applications?{query}")).await;
    response.assert_status(StatusCode::OK);
    let page = response.json();
    let companies: Vec<String> = page["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["company"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(page["total"], companies.len(), "{query}");
    companies
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn filters_accept_several_values_and_add_up(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;

    // Trié par entreprise : « acier », « Brume », « Élan », puis « Zéphyr ».
    for (query, expected) in [
        (
            "status=applied,interview",
            vec!["acier du Nord", "Élan Vert", "Zéphyr"],
        ),
        ("status=wishlist", vec!["Brume"]),
        (
            "status=&contract_type=",
            vec!["acier du Nord", "Brume", "Élan Vert", "Zéphyr"],
        ),
        ("contract_type=cdi,freelance", vec!["Élan Vert", "Zéphyr"]),
        ("contract_type=none", vec!["Brume"]),
        ("source=referral,none", vec!["acier du Nord", "Brume"]),
        ("remote_policy=none", vec!["acier du Nord", "Brume"]),
        (
            "remote_policy=hybrid,none",
            vec!["acier du Nord", "Brume", "Élan Vert"],
        ),
        ("skill=docker", vec!["Élan Vert", "Zéphyr"]),
        ("skill=python,rust", vec!["Élan Vert", "Zéphyr"]),
        ("skill=cobol", vec![]),
        ("min_score=55", vec!["Élan Vert", "Zéphyr"]),
        ("min_score=56", vec!["Élan Vert"]),
        ("applied_from=2026-12-01", vec!["acier du Nord", "Zéphyr"]),
        (
            "applied_from=2026-11-20&applied_to=2026-12-01",
            vec!["Élan Vert", "Zéphyr"],
        ),
        ("follow_up=due", vec!["Élan Vert"]),
        ("follow_up=planned", vec!["Élan Vert", "Zéphyr"]),
        ("follow_up=none", vec!["acier du Nord", "Brume"]),
        ("analysis_todo=true", vec!["acier du Nord"]),
        ("analysis_todo=false", vec!["Brume", "Élan Vert", "Zéphyr"]),
        (
            "status=applied&skill=docker&min_score=40&contract_type=freelance",
            vec!["Zéphyr"],
        ),
        ("status=applied&contract_type=apprenticeship", vec![]),
    ] {
        assert_eq!(
            found(&client, &format!("{query}&sort=company_asc")).await,
            expected,
            "{query}"
        );
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn search_ignores_accents_and_needs_every_word(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;

    for (query, expected) in [
        ("q=elan", vec!["Élan Vert"]),
        ("q=DEVELOPPEUR", vec!["acier du Nord", "Élan Vert"]),
        // « é » en deux caractères, comme dans un texte copié depuis un PDF.
        ("q=e%CC%81quipe", vec!["Élan Vert"]),
        // Chaque mot peut venir d'un champ différent, dans n'importe quel ordre.
        ("q=saint+rust+developpeur", vec!["Élan Vert"]),
        ("q=rust+paris", vec![]),
        ("q=mission+python", vec!["acier du Nord"]),
        ("q=zoe", vec!["Brume"]),
        // `%`, `_` et `\` sont cherchés tels quels.
        ("q=100%25", vec!["Élan Vert"]),
        ("q=le_vendredi", vec!["Élan Vert"]),
        ("q=r_st", vec![]),
        ("q=%25%25", vec![]),
        ("q=%5C", vec![]),
        (
            "q=+++",
            vec!["acier du Nord", "Brume", "Élan Vert", "Zéphyr"],
        ),
    ] {
        assert_eq!(
            found(&client, &format!("{query}&sort=company_asc")).await,
            expected,
            "{query}"
        );
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn an_edit_is_searchable_at_once(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;
    let page = client.get("/api/applications?q=brume").await.json();
    let path = format!(
        "/api/applications/{}",
        page["items"][0]["id"].as_str().unwrap()
    );

    client
        .patch(
            &path,
            json!({ "notes": null, "offer_text": "Poste basé à Évry" }),
        )
        .await
        .assert_status(StatusCode::OK);
    assert_eq!(found(&client, "q=evry").await, ["Brume"]);
    assert!(found(&client, "q=zoe").await.is_empty());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn sorts_put_empty_values_last(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;

    // À valeur égale ou absente, la dernière modifiée vient d'abord.
    for (sort, expected) in [
        (
            "updated_desc",
            ["Brume", "acier du Nord", "Zéphyr", "Élan Vert"],
        ),
        (
            "created_desc",
            ["Brume", "acier du Nord", "Zéphyr", "Élan Vert"],
        ),
        (
            "applied_desc",
            ["acier du Nord", "Zéphyr", "Élan Vert", "Brume"],
        ),
        (
            "follow_up_asc",
            ["Élan Vert", "Zéphyr", "Brume", "acier du Nord"],
        ),
        (
            "score_desc",
            ["Élan Vert", "Zéphyr", "Brume", "acier du Nord"],
        ),
        (
            "company_asc",
            ["acier du Nord", "Brume", "Élan Vert", "Zéphyr"],
        ),
    ] {
        assert_eq!(
            found(&client, &format!("sort={sort}")).await,
            expected,
            "{sort}"
        );
    }
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn unknown_values_name_the_parameter(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = app.client();
    client.register("alex@example.com").await;

    let long_search = format!("q={}", "a".repeat(201));
    for query in [
        "status=ghosted",
        "status=applied,ghosted",
        "status=none",
        "contract_type=cdi,interim",
        "source=pigeon",
        "remote_policy=moon",
        "min_score=101",
        "min_score=-1",
        "min_score=high",
        "applied_from=2026-13-01",
        "applied_to=hier",
        "follow_up=late",
        "analysis_todo=maybe",
        "sort=random",
        &long_search,
    ] {
        let parameter = query.split('=').next().unwrap();
        for route in ["/api/applications", "/api/applications/facets"] {
            let response = client.get(&format!("{route}?{query}")).await;
            response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
            assert_eq!(response.error_code(), "VALIDATION_ERROR");
            assert!(
                response.json()["error"]["details"][parameter].is_string(),
                "{route}?{query}: {}",
                response.json()
            );
        }
    }
    let view = client.get("/api/applications?view=full").await;
    view.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(view.json()["error"]["details"]["view"].is_string());
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_summary_leaves_long_texts_out(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;

    let summary = client
        .get("/api/applications?view=summary&q=elan")
        .await
        .json();
    let full = client.get("/api/applications?q=elan").await.json();
    let (summary, full) = (&summary["items"][0], &full["items"][0]);
    let mut expected = full.as_object().unwrap().clone();
    for long in ["offer_url", "offer_text", "notes", "match_analysis"] {
        assert!(expected.remove(long).is_some(), "{long}");
    }
    expected.insert("score".to_owned(), json!(82));
    expected.insert("has_offer_text".to_owned(), json!(true));
    assert_eq!(summary.as_object().unwrap(), &expected);

    let bare = client
        .get("/api/applications?view=summary&q=brume")
        .await
        .json();
    assert_eq!(bare["items"][0]["score"], Value::Null);
    assert_eq!(bare["items"][0]["has_offer_text"], false);
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn the_total_is_right_on_every_page(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;
    for (offset, items) in [(0, 3), (3, 1), (4, 0), (50, 0)] {
        let page = client
            .get(&format!(
                "/api/applications?view=summary&limit=3&offset={offset}"
            ))
            .await
            .json();
        assert_eq!(page["total"], 4, "offset {offset}");
        assert_eq!(page["items"].as_array().unwrap().len(), items);
    }
    let none = client.get("/api/applications?q=introuvable").await.json();
    assert_eq!(none, json!({ "items": [], "total": 0 }));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn facets_count_what_each_choice_would_show(pool: PgPool) {
    let app = TestApp::new(pool);
    let client = setup(&app).await;

    let all = client.get("/api/applications/facets").await;
    all.assert_status(StatusCode::OK);
    assert_eq!(
        all.json(),
        json!({
            "status": { "wishlist": 1, "applied": 2, "interview": 1, "offer": 0, "rejected": 0, "accepted": 0 },
            "contract_type": { "cdi": 1, "cdd": 0, "internship": 0, "apprenticeship": 1, "freelance": 1, "other": 0, "none": 1 },
            "source": { "linkedin": 2, "indeed": 0, "welcome_to_the_jungle": 0, "company_site": 0, "referral": 1, "other": 0, "none": 1 },
            "remote_policy": { "onsite": 0, "hybrid": 1, "remote": 1, "none": 2 },
            "skills": [
                { "key": "docker", "name": "Docker", "count": 2 },
                { "key": "python", "name": "Python", "count": 1 },
                { "key": "rust", "name": "Rust", "count": 1 }
            ]
        })
    );

    // Chaque facette ignore son filtre et applique les autres : le nombre
    // affiché est celui que donnerait la liste avec ce seul choix.
    let filter = "status=applied&contract_type=cdi&skill=docker&min_score=50";
    let facets = client
        .get(&format!("/api/applications/facets?{filter}"))
        .await
        .json();
    assert_eq!(facets["status"]["applied"], 1);
    assert_eq!(
        facets["status"]["wishlist"], 0,
        "no CDI asks for Docker there"
    );
    assert_eq!(facets["contract_type"]["cdi"], 1);
    assert_eq!(facets["contract_type"]["freelance"], 1);
    assert_eq!(facets["contract_type"]["none"], 0);
    assert_eq!(facets["source"]["linkedin"], 1);
    assert_eq!(
        facets["skills"],
        json!([
            { "key": "docker", "name": "Docker", "count": 1 },
            { "key": "rust", "name": "Rust", "count": 1 }
        ])
    );
    let freelance = found(
        &client,
        "status=applied&contract_type=freelance&skill=docker&min_score=50",
    )
    .await;
    assert_eq!(freelance.len(), 1);

    // La recherche, les dates et la relance comptent dans toutes les facettes.
    let searched = client
        .get("/api/applications/facets?q=developpeur&follow_up=none")
        .await
        .json();
    assert_eq!(searched["status"]["interview"], 1);
    assert_eq!(searched["status"]["applied"], 0);
    assert_eq!(searched["skills"], json!([]));
}

#[sqlx::test(migrator = "hublot_core::repo::MIGRATOR")]
async fn filters_only_see_the_persons_own_applications(pool: PgPool) {
    let app = TestApp::new(pool);
    setup(&app).await;
    let other = app.client();
    other.register("other@example.com").await;

    assert!(found(&other, "q=elan").await.is_empty());
    assert!(
        found(&other, "status=applied&skill=docker")
            .await
            .is_empty()
    );
    let facets = other.get("/api/applications/facets").await.json();
    assert_eq!(facets["status"]["applied"], 0);
    assert_eq!(facets["skills"], json!([]));

    for path in ["/api/applications?view=summary", "/api/applications/facets"] {
        let response = app.client().get(path).await;
        response.assert_status(StatusCode::UNAUTHORIZED);
        assert_eq!(response.error_code(), "UNAUTHENTICATED");
    }
}
