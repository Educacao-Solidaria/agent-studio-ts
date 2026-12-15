#!/bin/sh
set -eu
OUT="${1:-/srv/studio/env.js}"
esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
cat > "$OUT" <<EOF
window.__AGENT_STUDIO_CONFIG__ = {
  gatewayUrl: "$(esc "${VITE_GATEWAY_URL:-}")",
  ragUrl: "$(esc "${VITE_RAG_URL:-}")",
  defaultModel: "$(esc "${VITE_DEFAULT_MODEL:-openrouter/auto}")",
  environment: "$(esc "${VITE_ENVIRONMENT:-production}")",
  enableTelemetry: "${VITE_ENABLE_TELEMETRY:-true}"
};
EOF
