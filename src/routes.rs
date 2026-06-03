use std::collections::HashMap;

use argon2::{Argon2, PasswordHash, PasswordVerifier};
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use chrono::{Days, NaiveDate, SecondsFormat, Utc};
use rand::random;
use sha2::{Digest, Sha256};

use crate::{
    error::AppError,
    models::{
        CountRangeQuery, CountResponse, CountsResponse, IncrementRequest, LoginRequest,
        LoginResponse, MeResponse, SetCountRequest,
    },
    state::AppState,
};

const MAX_COUNT: i64 = 1_000_000_000;
const MAX_RANGE_DAYS: i64 = 366;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/auth/login", post(login))
        .route("/auth/logout", post(logout))
        .route("/me", get(me))
        .route("/counts", get(list_counts))
        .route("/counts/{date}", get(get_count).put(set_count))
        .route("/counts/{date}/increment", post(increment_count))
        .fallback(api_not_found)
}

async fn api_not_found() -> AppError {
    AppError::new(StatusCode::NOT_FOUND, "api route not found")
}

async fn login(
    State(state): State<AppState>,
    Json(payload): Json<LoginRequest>,
) -> Result<Json<LoginResponse>, AppError> {
    if payload.password.is_empty() {
        return Err(AppError::bad_request("password is required"));
    }

    let parsed_hash = PasswordHash::new(&state.config.admin_password_hash).map_err(|_| {
        AppError::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "invalid admin password hash",
        )
    })?;

    let verified = Argon2::default()
        .verify_password(payload.password.as_bytes(), &parsed_hash)
        .is_ok();

    if !verified {
        return Err(AppError::new(StatusCode::UNAUTHORIZED, "invalid password"));
    }

    let token = new_token();
    let token_hash = hash_token(&token);
    let now = now_string();
    let expires_at =
        (Utc::now() + state.config.session_ttl).to_rfc3339_opts(SecondsFormat::Secs, true);

    sqlx::query(
        r#"
        INSERT INTO sessions (token_hash, created_at, expires_at, revoked_at)
        VALUES (?1, ?2, ?3, NULL)
        "#,
    )
    .bind(token_hash)
    .bind(now)
    .bind(expires_at)
    .execute(&state.pool)
    .await?;

    Ok(Json(LoginResponse { token }))
}

async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Result<StatusCode, AppError> {
    let token_hash = authenticated_token_hash(&state, &headers).await?;
    sqlx::query(
        r#"
        UPDATE sessions
        SET revoked_at = ?2
        WHERE token_hash = ?1
        "#,
    )
    .bind(token_hash)
    .bind(now_string())
    .execute(&state.pool)
    .await?;

    Ok(StatusCode::NO_CONTENT)
}

async fn me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<MeResponse>, AppError> {
    authenticated_token_hash(&state, &headers).await?;
    Ok(Json(MeResponse {
        authenticated: true,
    }))
}

async fn get_count(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(date): Path<String>,
) -> Result<Json<CountResponse>, AppError> {
    authenticated_token_hash(&state, &headers).await?;
    let date = parse_date(&date)?;
    let count = fetch_count(&state, date).await?;

    Ok(Json(count))
}

async fn set_count(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(date): Path<String>,
    Json(payload): Json<SetCountRequest>,
) -> Result<Json<CountResponse>, AppError> {
    authenticated_token_hash(&state, &headers).await?;
    let date = parse_date(&date)?;
    validate_count(payload.count)?;

    let record = sqlx::query_as::<_, CountResponse>(
        r#"
        INSERT INTO daily_counts (date, count, updated_at)
        VALUES (?1, ?2, ?3)
        ON CONFLICT(date) DO UPDATE
        SET count = excluded.count,
            updated_at = excluded.updated_at
        RETURNING date, count, updated_at
        "#,
    )
    .bind(format_date(date))
    .bind(payload.count)
    .bind(now_string())
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(record))
}

async fn increment_count(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(date): Path<String>,
    Json(payload): Json<IncrementRequest>,
) -> Result<Json<CountResponse>, AppError> {
    authenticated_token_hash(&state, &headers).await?;
    let date = parse_date(&date)?;

    if payload.delta != 1 && payload.delta != -1 {
        return Err(AppError::bad_request("delta must be 1 or -1"));
    }

    let record = sqlx::query_as::<_, CountResponse>(
        r#"
        INSERT INTO daily_counts (date, count, updated_at)
        VALUES (?1, CASE WHEN ?2 < 0 THEN 0 WHEN ?2 > ?5 THEN ?5 ELSE ?2 END, ?4)
        ON CONFLICT(date) DO UPDATE
        SET count = MIN(?5, MAX(0, daily_counts.count + ?3)),
            updated_at = ?4
        RETURNING date, count, updated_at
        "#,
    )
    .bind(format_date(date))
    .bind(payload.delta)
    .bind(payload.delta)
    .bind(now_string())
    .bind(MAX_COUNT)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(record))
}

async fn list_counts(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<CountRangeQuery>,
) -> Result<Json<CountsResponse>, AppError> {
    authenticated_token_hash(&state, &headers).await?;
    let from = parse_date(&query.from)?;
    let to = parse_date(&query.to)?;

    if from > to {
        return Err(AppError::bad_request("from must be on or before to"));
    }

    let range_days = (to - from).num_days();
    if range_days > MAX_RANGE_DAYS {
        return Err(AppError::bad_request("date range cannot exceed 366 days"));
    }

    let rows = sqlx::query_as::<_, CountResponse>(
        r#"
        SELECT date, count, updated_at
        FROM daily_counts
        WHERE date >= ?1 AND date <= ?2
        ORDER BY date ASC
        "#,
    )
    .bind(format_date(from))
    .bind(format_date(to))
    .fetch_all(&state.pool)
    .await?;

    let by_date: HashMap<String, CountResponse> = rows
        .into_iter()
        .map(|row| (row.date.clone(), row))
        .collect();
    let mut counts = Vec::new();
    let mut cursor = from;

    loop {
        let key = format_date(cursor);
        counts.push(by_date.get(&key).cloned().unwrap_or(CountResponse {
            date: key,
            count: 0,
            updated_at: None,
        }));

        if cursor == to {
            break;
        }
        cursor = cursor
            .checked_add_days(Days::new(1))
            .ok_or_else(AppError::internal)?;
    }

    Ok(Json(CountsResponse { counts }))
}

async fn fetch_count(state: &AppState, date: NaiveDate) -> Result<CountResponse, AppError> {
    let key = format_date(date);
    let row = sqlx::query_as::<_, CountResponse>(
        r#"
        SELECT date, count, updated_at
        FROM daily_counts
        WHERE date = ?1
        "#,
    )
    .bind(&key)
    .fetch_optional(&state.pool)
    .await?;

    Ok(row.unwrap_or(CountResponse {
        date: key,
        count: 0,
        updated_at: None,
    }))
}

async fn authenticated_token_hash(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<String, AppError> {
    let token = bearer_token(headers).ok_or_else(AppError::unauthorized)?;
    let token_hash = hash_token(token);

    let exists: Option<(String,)> = sqlx::query_as(
        r#"
        SELECT token_hash
        FROM sessions
        WHERE token_hash = ?1
          AND revoked_at IS NULL
          AND expires_at > ?2
        LIMIT 1
        "#,
    )
    .bind(&token_hash)
    .bind(now_string())
    .fetch_optional(&state.pool)
    .await?;

    exists
        .map(|_| token_hash)
        .ok_or_else(AppError::unauthorized)
}

fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(axum::http::header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
        .filter(|token| !token.is_empty())
}

fn parse_date(value: &str) -> Result<NaiveDate, AppError> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .map_err(|_| AppError::bad_request("date must use YYYY-MM-DD"))
}

fn format_date(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

fn validate_count(count: i64) -> Result<(), AppError> {
    if !(0..=MAX_COUNT).contains(&count) {
        return Err(AppError::bad_request(
            "count must be between 0 and 1000000000",
        ));
    }
    Ok(())
}

fn new_token() -> String {
    hex_encode(&random::<[u8; 32]>())
}

fn hash_token(token: &str) -> String {
    let digest = Sha256::digest(token.as_bytes());
    hex_encode(&digest)
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        use std::fmt::Write;
        write!(&mut output, "{byte:02x}").expect("writing to a String cannot fail");
    }
    output
}

fn now_string() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)
}
