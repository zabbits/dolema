FROM node:24-alpine AS frontend
WORKDIR /app/frontend
RUN corepack enable
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ ./
RUN pnpm run build

FROM rust:1.95-slim AS backend
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates pkg-config libssl-dev \
    && rm -rf /var/lib/apt/lists/*
COPY Cargo.toml Cargo.lock ./
COPY migrations ./migrations
COPY src ./src
RUN cargo build --release --locked --bin dolema

FROM debian:trixie-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --shell /usr/sbin/nologin appuser \
    && mkdir -p /data /app/public \
    && chown -R appuser:appuser /data /app

WORKDIR /app
COPY --from=backend /app/target/release/dolema /usr/local/bin/dolema
COPY --from=frontend /app/frontend/dist /app/public

ENV DOLEMA_BIND=0.0.0.0:8080
ENV DOLEMA_DATABASE_URL=sqlite:///data/dolema.sqlite
ENV DOLEMA_STATIC_DIR=/app/public
ENV DOLEMA_SESSION_TTL_DAYS=30

USER appuser
VOLUME ["/data"]
EXPOSE 8080

CMD ["dolema"]
