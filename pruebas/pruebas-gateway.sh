#!/usr/bin/env bash
set -euo pipefail

GATEWAY="${GATEWAY:-http://127.0.0.1:8080}"
: "${CLIENT_ID:?Configura CLIENT_ID con un cliente que tenga rutas:leer}"
: "${CLIENT_SECRET:?Configura CLIENT_SECRET}"

estado() {
  curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "$@"
}

verificar() {
  local mensaje="$1" esperado="$2" obtenido="$3"
  if [[ "$esperado" != "$obtenido" ]]; then
    echo "FALLO $mensaje (esperado $esperado, obtenido $obtenido)" >&2
    exit 1
  fi
  echo "OK $mensaje (HTTP $obtenido)"
}

verificar "KrakenD disponible" 200 "$(estado "$GATEWAY/__health")"
verificar "Credenciales incorrectas" 401 "$(estado --data 'grant_type=client_credentials&client_id=sin-cliente&client_secret=incorrecto' "$GATEWAY/token")"
token="$(curl -fsS --max-time 15 "$GATEWAY/token" \
  --data 'grant_type=client_credentials' \
  --data-urlencode "client_id=$CLIENT_ID" \
  --data-urlencode "client_secret=$CLIENT_SECRET" \
  --data-urlencode 'scope=rutas:leer' | node -e '
    const { access_token: token } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    if (typeof token !== "string" || !token) process.exit(1);
    process.stdout.write(token);
  ')"
echo "OK emisión de JWT"
autorizacion="Authorization: Bearer $token"

verificar "Lectura sin token" 401 "$(estado "$GATEWAY/rutas")"
verificar "Escritura con scope de lectura" 403 "$(estado -X POST -H "$autorizacion" "$GATEWAY/rutas")"
verificar "Reservas con scope de Rutas" 403 "$(estado -H "$autorizacion" "$GATEWAY/reservas")"
verificar "Trazado interno sin token" 401 "$(estado -X POST "$GATEWAY/rutas-mid.openapi/interno/trazados")"
verificar "Trazado interno con scope de lectura" 403 "$(estado -X POST -H "$autorizacion" "$GATEWAY/rutas-mid.openapi/interno/trazados")"
verificar "Trazado interno sin prefijo" 404 "$(estado -X POST -H "$autorizacion" "$GATEWAY/interno/trazados")"

if [[ "${VERIFICAR_BACKENDS:-0}" == 1 ]]; then
  verificar "Salud de Rutas CRUD" 200 "$(estado "$GATEWAY/rutas-crud/health")"
  verificar "Lectura por KrakenD" 200 "$(estado -H "$autorizacion" "$GATEWAY/rutas?limit=1")"
fi
