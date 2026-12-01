#!/usr/bin/env bash
set -euo pipefail
gateway="${GATEWAY_URL:-http://127.0.0.1:8080}"
: "${RUTAS_SECRET:?Configura el secreto local del MID Rutas}"
token=$(curl -fsS "$gateway/token" --data-urlencode grant_type=client_credentials --data-urlencode client_id=rutas --data-urlencode "client_secret=$RUTAS_SECRET" | node -pe 'JSON.parse(require("fs").readFileSync(0)).access_token')
estado() {
  local esperado="$1"
  shift
  local real
  real=$(curl -sS -o /dev/null -w '%{http_code}' "$@")
  [[ "$real" == "$esperado" ]] || { echo "Esperaba $esperado, recibí $real"; exit 1; }
}
estado 401 "$gateway/rutas"
estado 403 -X PATCH -H "Authorization: Bearer $token" "$gateway/rutas/inexistente/cupos"
if [[ "${1:-}" != "--solo-gateway" ]]; then
  estado 200 -H "Authorization: Bearer $token" "$gateway/rutas"
  estado 404 -H "Authorization: Bearer $token" "$gateway/rutas/inexistente"
fi
echo "Pruebas del gateway correctas"
