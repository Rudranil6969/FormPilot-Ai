#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ -f "${ROOT_DIR}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${ROOT_DIR}/.env"
  set +a
fi

AI_HOST="${AI_SERVER_HOST:-127.0.0.1}"
AI_PORT="${AI_SERVER_PORT:-8000}"

if [[ ! -x "${ROOT_DIR}/ai-server/.venv/bin/uvicorn" ]]; then
  echo "Missing ai-server/.venv. Run: cd ai-server && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt" >&2
  exit 1
fi

if [[ ! -d "${ROOT_DIR}/backend/node_modules" ]]; then
  echo "Missing backend/node_modules. Run: cd backend && npm install" >&2
  exit 1
fi

AI_PID=""
BE_PID=""

cleanup() {
  echo ""
  echo "Stopping FormPilot-AI services..."
  if [[ -n "${BE_PID}" ]] && kill -0 "${BE_PID}" 2>/dev/null; then
    kill "${BE_PID}" 2>/dev/null || true
    wait "${BE_PID}" 2>/dev/null || true
  fi
  if [[ -n "${AI_PID}" ]] && kill -0 "${AI_PID}" 2>/dev/null; then
    kill "${AI_PID}" 2>/dev/null || true
    wait "${AI_PID}" 2>/dev/null || true
  fi
}

trap cleanup EXIT INT TERM

echo "Starting FormPilot-AI ai-server on http://${AI_HOST}:${AI_PORT} ..."
(
  cd "${ROOT_DIR}/ai-server"
  exec .venv/bin/uvicorn main:app --host "${AI_HOST}" --port "${AI_PORT}"
) &
AI_PID=$!

echo "Starting FormPilot-AI backend..."
(
  cd "${ROOT_DIR}/backend"
  exec node server.js
) &
BE_PID=$!

wait "${AI_PID}" "${BE_PID}"
