#!/usr/bin/env bash
# Mbah Dukun Digital — provision on a Fly.io Sprite.
# Node only: no extra packages to install. Run from inside the Sprite
# after pushing the repo there (see README.md).
set -euo pipefail

APP_DIR="${1:-/home/sprite/mbah-dukun-digital}"
PORT="${PORT:-8080}"

echo "[mbah-dukun] Provisioning Fly.io Sprite in ${APP_DIR}..."

cd "${APP_DIR}"
node --version

if command -v sprite-env >/dev/null 2>&1; then
  echo "[mbah-dukun] Registering wake-on-HTTP Sprite service on port ${PORT}..."
  # Pass connector env vars through to the service when they are set in
  # this shell (LLM_BASE_URL points at the Sprites gateway; the gateway
  # carries the credential, so LLM_API_KEY stays unset on the Sprite).
  ENV_ARGS="PORT=${PORT},HOST=0.0.0.0"
  for var in LLM_BASE_URL LLM_MODEL LLM_API_KEY JEV_GATEWAY_URL PINECONE_GATEWAY_URL; do
    if [ -n "${!var:-}" ]; then
      ENV_ARGS="${ENV_ARGS},${var}=${!var}"
    fi
  done
  sprite-env services delete mbah-dukun >/dev/null 2>&1 || true
  sprite-env services create mbah-dukun \
    --cmd /usr/bin/env \
    --args "${ENV_ARGS},node,${APP_DIR}/src/server.mjs" \
    --dir "${APP_DIR}" \
    --http-port "${PORT}"
  echo "[mbah-dukun] Taking baseline checkpoint..."
  sprite-env checkpoint create --comment "mbah-dukun-provisioned" || true
  echo "[mbah-dukun] Make the URL public with: sprite config update --url-auth public"
else
  echo "[mbah-dukun] sprite-env not found; run 'npm start' directly for local development."
fi

echo "[mbah-dukun] Done. Verify with: curl -s http://127.0.0.1:${PORT}/healthz"
