use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct LoginResponse {
    pub token: String,
}

#[derive(Debug, Serialize)]
pub struct MeResponse {
    pub authenticated: bool,
}

#[derive(Debug, Deserialize)]
pub struct SetCountRequest {
    pub count: i64,
}

#[derive(Debug, Deserialize)]
pub struct IncrementRequest {
    pub delta: i64,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct CountResponse {
    pub date: String,
    pub count: i64,
    pub updated_at: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct CountsResponse {
    pub counts: Vec<CountResponse>,
}

#[derive(Debug, Deserialize)]
pub struct CountRangeQuery {
    pub from: String,
    pub to: String,
}
