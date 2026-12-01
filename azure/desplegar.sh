#!/usr/bin/env bash
set -euo pipefail
umask 077

cd "$(dirname "${BASH_SOURCE[0]}")/.."
objetivo="${DEPLOY_TARGET:-ambos}"
case "$objetivo" in
  ambos|gateway|emisor) ;;
  *) echo "DEPLOY_TARGET debe ser ambos, gateway o emisor" >&2; exit 1 ;;
esac

requerir() {
  for variable in "$@"; do
    if [[ -z "${!variable:-}" ]]; then
      echo "Falta $variable" >&2
      exit 1
    fi
  done
}

requerir AZURE_RESOURCE_GROUP AZURE_CONTAINERAPPS_ENVIRONMENT_ID AZURE_ACR_PULL_IDENTITY_ID ACR_NAME IMAGE_TAG REVISION_SUFFIX JWT_SECRET
if [[ ${#JWT_SECRET} -lt 32 ]]; then
  echo "JWT_SECRET debe tener al menos 32 caracteres" >&2
  exit 1
fi
if [[ "$objetivo" != gateway ]]; then
  requerir CLIENTES_JSON
  if ! jq -e 'type == "object" and all(.[]; (.secret | type == "string" and length > 0) and (.scopes | type == "array" and all(.[]; type == "string")))' <<< "$CLIENTES_JSON" >/dev/null 2>&1; then
    echo "CLIENTES_JSON debe ser un objeto con secretos y alcances por cliente" >&2
    exit 1
  fi
fi
if [[ "$objetivo" != emisor ]]; then
  requerir GATEWAY_SECRET RUTAS_CRUD_URL RUTAS_MID_URL PERFILES_Y_CALIFICACIONES_URL PUNTAJE_Y_CALIFICACIONES_URL RESERVAS_CRUD_URL RESERVAS_MID_URL
fi

export AZURE_EMISOR_APP="${AZURE_EMISOR_APP:-subete-emisor}"
export AZURE_GATEWAY_APP="${AZURE_GATEWAY_APP:-subete-gateway}"
export JWT_ISSUER="${JWT_ISSUER:-emisor-cluster}"
export JWT_AUDIENCE="${JWT_AUDIENCE:-cluster}"
export JWT_KID="${JWT_KID:-clave-1}"
export TOKEN_EXPIRA_SEG="${TOKEN_EXPIRA_SEG:-300}"
export EMISOR_EXTERNAL="${EMISOR_EXTERNAL:-false}"
export REGISTRY_SERVER
REGISTRY_SERVER="$(az acr show --name "$ACR_NAME" --query loginServer -o tsv)"
export ACA_LOCATION
ACA_LOCATION="$(az resource show --ids "$AZURE_CONTAINERAPPS_ENVIRONMENT_ID" --query location -o tsv)"
requerir REGISTRY_SERVER ACA_LOCATION

directorio="$(mktemp -d)"
parametros="$directorio/parameters.json"
trap 'rm -f -- "$parametros"; rmdir -- "$directorio"' EXIT

desplegar() {
  local servicio="$1"
  jq -n --arg servicio "$servicio" '
    {
      location: env.ACA_LOCATION,
      revisionSuffix: env.REVISION_SUFFIX,
      environmentId: env.AZURE_CONTAINERAPPS_ENVIRONMENT_ID,
      pullIdentityId: env.AZURE_ACR_PULL_IDENTITY_ID,
      registryServer: env.REGISTRY_SERVER,
      image: (env.REGISTRY_SERVER + "/subete/" + $servicio + ":" + env.IMAGE_TAG),
      jwtSecret: env.JWT_SECRET,
      jwtIssuer: env.JWT_ISSUER,
      jwtAudience: env.JWT_AUDIENCE,
      jwtKid: env.JWT_KID
    } + (if $servicio == "emisor" then {
      appName: env.AZURE_EMISOR_APP,
      clientesJson: env.CLIENTES_JSON,
      externalIngress: (env.EMISOR_EXTERNAL | fromjson),
      tokenExpiraSeg: env.TOKEN_EXPIRA_SEG
    } else {
      appName: env.AZURE_GATEWAY_APP,
      configuratorImage: (env.REGISTRY_SERVER + "/subete/gateway-config:" + env.IMAGE_TAG),
      gatewaySecret: env.GATEWAY_SECRET,
      backends: (env | {EMISOR_URL,RUTAS_CRUD_URL,RUTAS_MID_URL,PERFILES_Y_CALIFICACIONES_URL,PUNTAJE_Y_CALIFICACIONES_URL,RESERVAS_CRUD_URL,RESERVAS_MID_URL})
    } end)
    | {
        "$schema": "https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#",
        contentVersion: "1.0.0.0",
        parameters: with_entries(.value |= {value: .})
      }
  ' > "$parametros"
  az deployment group create --resource-group "$AZURE_RESOURCE_GROUP" \
    --name "subete-$servicio-$REVISION_SUFFIX" --template-file "azure/$servicio.bicep" \
    --parameters "$parametros" --only-show-errors --output none
  echo "Despliegue completado: $servicio"
}

if [[ "$objetivo" != gateway ]]; then
  desplegar emisor
fi
if [[ "$objetivo" != emisor ]]; then
  if [[ -z "${EMISOR_URL:-}" ]]; then
    fqdn="$(az resource show --resource-type Microsoft.App/containerApps --name "$AZURE_EMISOR_APP" \
      --resource-group "$AZURE_RESOURCE_GROUP" --query properties.configuration.ingress.fqdn -o tsv)"
    requerir fqdn
    export EMISOR_URL="https://$fqdn"
  fi
  desplegar gateway
fi
