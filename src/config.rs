use std::{env, net::SocketAddr, path::PathBuf, str::FromStr};

use chrono::Duration;

#[derive(Clone, Debug)]
pub struct Config {
    pub bind: SocketAddr,
    pub database_url: String,
    pub admin_password_hash: String,
    pub session_ttl: Duration,
    pub static_dir: PathBuf,
}

impl Config {
    pub fn from_env() -> Result<Self, ConfigError> {
        dotenvy::dotenv().ok();

        let bind = env::var("DOLEMA_BIND")
            .unwrap_or_else(|_| "0.0.0.0:8080".to_owned())
            .parse()
            .map_err(|_| ConfigError::InvalidBind)?;

        let database_url = env::var("DOLEMA_DATABASE_URL")
            .unwrap_or_else(|_| "sqlite://data/dolema.sqlite".to_owned());

        let admin_password_hash =
            env::var("DOLEMA_ADMIN_PASSWORD_HASH").map_err(|_| ConfigError::MissingAdminHash)?;

        let ttl_days = env::var("DOLEMA_SESSION_TTL_DAYS")
            .ok()
            .map(|value| i64::from_str(&value).map_err(|_| ConfigError::InvalidSessionTtl))
            .transpose()?
            .unwrap_or(30);

        if ttl_days <= 0 {
            return Err(ConfigError::InvalidSessionTtl);
        }

        let static_dir = env::var("DOLEMA_STATIC_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("frontend/dist"));

        Ok(Self {
            bind,
            database_url,
            admin_password_hash,
            session_ttl: Duration::days(ttl_days),
            static_dir,
        })
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("DOLEMA_BIND must be a socket address such as 0.0.0.0:8080")]
    InvalidBind,
    #[error("DOLEMA_ADMIN_PASSWORD_HASH is required")]
    MissingAdminHash,
    #[error("DOLEMA_SESSION_TTL_DAYS must be a positive integer")]
    InvalidSessionTtl,
}
