use argon2::{
    Argon2,
    password_hash::{PasswordHasher, SaltString},
};
use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Method, Request, StatusCode, header},
};
use chrono::Duration;
use dolema::{Config, api_router, build_state};
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;

struct TestApp {
    router: Router,
    _dir: TempDir,
}

impl TestApp {
    async fn new() -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let db_path = dir.path().join("test.sqlite");
        let config = Config {
            bind: "127.0.0.1:0".parse().unwrap(),
            database_url: format!("sqlite://{}", db_path.display()),
            admin_password_hash: password_hash("secret"),
            session_ttl: Duration::days(30),
            static_dir: dir.path().join("public"),
        };
        let state = build_state(config).await.expect("state");

        Self {
            router: api_router(state),
            _dir: dir,
        }
    }

    async fn request(
        &self,
        method: Method,
        uri: &str,
        token: Option<&str>,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let mut builder = Request::builder().method(method).uri(uri);
        if let Some(token) = token {
            builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }

        let request = if let Some(body) = body {
            builder
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body.to_string()))
                .unwrap()
        } else {
            builder.body(Body::empty()).unwrap()
        };

        let response = self.router.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let value = if body.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&body).unwrap()
        };

        (status, value)
    }

    async fn login(&self) -> String {
        let (status, body) = self
            .request(
                Method::POST,
                "/auth/login",
                None,
                Some(json!({ "password": "secret" })),
            )
            .await;

        assert_eq!(status, StatusCode::OK);
        body["token"].as_str().unwrap().to_owned()
    }
}

#[tokio::test]
async fn login_success_and_failure() {
    let app = TestApp::new().await;

    let (status, body) = app
        .request(
            Method::POST,
            "/auth/login",
            None,
            Some(json!({ "password": "wrong" })),
        )
        .await;

    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["error"], "invalid password");

    let token = app.login().await;
    assert_eq!(token.len(), 64);
}

#[tokio::test]
async fn protected_routes_reject_missing_invalid_and_revoked_tokens() {
    let app = TestApp::new().await;

    let (status, _) = app.request(Method::GET, "/me", None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (status, _) = app
        .request(Method::GET, "/me", Some("not-a-real-token"), None)
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let token = app.login().await;
    let (status, body) = app.request(Method::GET, "/me", Some(&token), None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["authenticated"], true);

    let (status, body) = app
        .request(Method::POST, "/auth/logout", Some(&token), None)
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(body, Value::Null);

    let (status, _) = app.request(Method::GET, "/me", Some(&token), None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn set_and_increment_count_clamp_at_zero() {
    let app = TestApp::new().await;
    let token = app.login().await;

    let (status, body) = app
        .request(
            Method::PUT,
            "/counts/2026-06-03",
            Some(&token),
            Some(json!({ "count": 2 })),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["count"], 2);

    let (status, body) = app
        .request(
            Method::POST,
            "/counts/2026-06-03/increment",
            Some(&token),
            Some(json!({ "delta": 1 })),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["count"], 3);

    for expected in [2, 1, 0, 0] {
        let (status, body) = app
            .request(
                Method::POST,
                "/counts/2026-06-03/increment",
                Some(&token),
                Some(json!({ "delta": -1 })),
            )
            .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["count"], expected);
    }
}

#[tokio::test]
async fn count_reads_are_public_and_writes_stay_protected() {
    let app = TestApp::new().await;

    let (status, body) = app
        .request(Method::GET, "/counts/2026-06-03", None, None)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["count"], 0);

    let (status, _) = app
        .request(
            Method::PUT,
            "/counts/2026-06-03",
            None,
            Some(json!({ "count": 4 })),
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (status, _) = app
        .request(
            Method::POST,
            "/counts/2026-06-03/increment",
            None,
            Some(json!({ "delta": 1 })),
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let token = app.login().await;
    app.request(
        Method::PUT,
        "/counts/2026-06-04",
        Some(&token),
        Some(json!({ "count": 6 })),
    )
    .await;

    let (status, body) = app
        .request(
            Method::GET,
            "/counts?from=2026-06-03&to=2026-06-04",
            None,
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["counts"][0]["count"], 0);
    assert_eq!(body["counts"][1]["count"], 6);
}

#[tokio::test]
async fn increment_count_clamps_at_max_count() {
    let app = TestApp::new().await;
    let token = app.login().await;

    let (status, body) = app
        .request(
            Method::PUT,
            "/counts/2026-06-03",
            Some(&token),
            Some(json!({ "count": 1_000_000_000 })),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["count"], 1_000_000_000);

    let (status, body) = app
        .request(
            Method::POST,
            "/counts/2026-06-03/increment",
            Some(&token),
            Some(json!({ "delta": 1 })),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["count"], 1_000_000_000);
}

#[tokio::test]
async fn date_and_count_validation() {
    let app = TestApp::new().await;
    let token = app.login().await;

    let (status, body) = app
        .request(Method::GET, "/counts/not-a-date", Some(&token), None)
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"], "date must use YYYY-MM-DD");

    let (status, body) = app
        .request(
            Method::PUT,
            "/counts/2026-06-03",
            Some(&token),
            Some(json!({ "count": -1 })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"], "count must be between 0 and 1000000000");

    let (status, body) = app
        .request(
            Method::POST,
            "/counts/2026-06-03/increment",
            Some(&token),
            Some(json!({ "delta": 2 })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["error"], "delta must be 1 or -1");
}

#[tokio::test]
async fn range_query_returns_sorted_records_and_missing_zeroes() {
    let app = TestApp::new().await;
    let token = app.login().await;

    app.request(
        Method::PUT,
        "/counts/2026-06-05",
        Some(&token),
        Some(json!({ "count": 5 })),
    )
    .await;
    app.request(
        Method::PUT,
        "/counts/2026-06-03",
        Some(&token),
        Some(json!({ "count": 3 })),
    )
    .await;

    let (status, body) = app
        .request(
            Method::GET,
            "/counts?from=2026-06-03&to=2026-06-05",
            Some(&token),
            None,
        )
        .await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["counts"][0]["date"], "2026-06-03");
    assert_eq!(body["counts"][0]["count"], 3);
    assert_eq!(body["counts"][1]["date"], "2026-06-04");
    assert_eq!(body["counts"][1]["count"], 0);
    assert_eq!(body["counts"][2]["date"], "2026-06-05");
    assert_eq!(body["counts"][2]["count"], 5);
}

#[tokio::test]
async fn unknown_api_routes_return_json_not_spa_html() {
    let app = TestApp::new().await;

    let (status, body) = app.request(Method::GET, "/missing", None, None).await;

    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "api route not found");
}

fn password_hash(password: &str) -> String {
    let salt = SaltString::from_b64("dGVzdHNhbHQ").unwrap();
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .unwrap()
        .to_string()
}
