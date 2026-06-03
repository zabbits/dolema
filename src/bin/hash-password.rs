use argon2::{
    Argon2,
    password_hash::{PasswordHasher, SaltString},
};
use rand::random;

fn main() -> Result<(), String> {
    let password = std::env::args()
        .nth(1)
        .ok_or_else(|| "usage: cargo run --bin hash-password -- <password>".to_owned())?;

    let salt_bytes = random::<[u8; 16]>();
    let salt = SaltString::encode_b64(&salt_bytes)
        .map_err(|error| format!("failed to encode salt: {error:?}"))?;
    let hash = Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map_err(|error| format!("failed to hash password: {error:?}"))?
        .to_string();

    println!("{hash}");
    Ok(())
}
