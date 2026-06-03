pub mod config;
pub mod db;
pub mod error;
pub mod models;
pub mod routes;
pub mod state;

use axum::Router;
use tower_http::{
    services::{ServeDir, ServeFile},
    trace::TraceLayer,
};

pub use config::Config;
pub use state::AppState;

pub async fn build_state(config: Config) -> Result<AppState, sqlx::Error> {
    let pool = db::connect(&config.database_url).await?;
    Ok(AppState::new(pool, config))
}

pub fn api_router(state: AppState) -> Router {
    routes::router().with_state(state)
}

pub fn app_router(state: AppState) -> Router {
    let static_dir = state.config.static_dir.clone();
    let spa_service =
        ServeDir::new(&static_dir).not_found_service(ServeFile::new(static_dir.join("index.html")));

    Router::new()
        .nest("/api", api_router(state))
        .fallback_service(spa_service)
        .layer(TraceLayer::new_for_http())
}
