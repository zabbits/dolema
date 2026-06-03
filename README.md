# Dolema

Dolema records one daily `do` count. It uses Rust Axum with SQLite for the API and React + BaseUI for the admin UI.

## Local Setup

Generate an admin password hash:

```bash
cargo run --bin hash-password -- 'use-a-long-password'
```

Create `.env` from `.env.example` and set `DOLEMA_ADMIN_PASSWORD_HASH`.

Install frontend dependencies and build the UI:

```bash
cd frontend
pnpm install
pnpm run build
cd ..
```

Run the API and static web app:

```bash
cargo run --bin dolema
```

Open `http://127.0.0.1:8080`.

## Development

Run the backend:

```bash
cargo run --bin dolema
```

Run the Vite dev server in another terminal:

```bash
cd frontend
pnpm run dev
```

Vite proxies `/api` to `http://127.0.0.1:8080`.

## Verification

Run backend tests:

```bash
cargo test
```

Run frontend checks:

```bash
cd frontend
pnpm run test
pnpm run build
pnpm audit
```

## API

All protected routes use `Authorization: Bearer <token>`.

- `POST /api/auth/login` with `{ "password": string }`
- `POST /api/auth/logout`
- `GET /api/me`
- `GET /api/counts?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `GET /api/counts/:date`
- `PUT /api/counts/:date` with `{ "count": number }`
- `POST /api/counts/:date/increment` with `{ "delta": 1 | -1 }`

Dates are browser-local `YYYY-MM-DD` keys. The backend stores those keys exactly as provided after validation.

## Docker

Build:

```bash
docker build -t dolema .
```

Run:

```bash
docker run --rm -p 8080:8080 \
  -v dolema-data:/data \
  -e DOLEMA_ADMIN_PASSWORD_HASH='<argon2id-hash>' \
  dolema
```

Terminate HTTPS in front of the container when deploying publicly.
