# Clúster Súbete

Este repositorio contiene los contratos OpenAPI, KrakenD y el emisor JWT. Las seis APIs se despliegan por separado. El gateway genera su configuración a partir de los contratos y de las URLs de las APIs al arrancar.

## Arquitectura

![Arquitectura del clúster Súbete: gateway y grupos B y C en Azure, grupo A en AWS](docs/arquitectura-subete.png)

Editable en [draw.io](docs/arquitectura-subete.drawio). El gateway, el emisor y los grupos B y C corren en Azure Container Apps; el grupo A (Rutas y conductores) en AWS con ECS Express Mode. La comunicación entre ambas nubes está en [`GATEWAY.md`](GATEWAY.md).

Infraestructura del grupo A: [Rutas CRUD](docs/infraestructura-rutas-crud.md) y [Rutas MID](docs/infraestructura-rutas-mid.md).

## Probar en local

Copia `.env.example` a `.env`, completa `JWT_SECRET`, `GATEWAY_SECRET` y las credenciales de `CLIENTES_JSON`. El secreto del gateway debe coincidir con el de las APIs. Ajusta las URLs si tus APIs usan puertos, hosts o dominios distintos. Si tienes otro gateway en el puerto 8080, cambia `GATEWAY_PORT`.

```bash
docker compose up -d --build --wait
```

El gateway expone `/__health` y `POST /token`. Usa `grant_type=client_credentials`, `client_id` y `client_secret` para obtener un JWT. `gateway-config` termina con código 0 después de generar los archivos. KrakenD los lee desde `/config` en el volumen compartido.

Desde Bash, con `CLIENT_ID` y `CLIENT_SECRET` en el entorno, ejecuta `npm run pruebas`. Define `GATEWAY` si cambiaste la URL del gateway y `VERIFICAR_BACKENDS=1` para probar una consulta real a Rutas. Las pruebas requieren `curl` y Node.js.

## Publicar y desplegar en Azure

El [workflow](.github/workflows/azure.yml) valida las plantillas y prueba el gateway mientras el pull request está abierto, y vuelve a validar al fusionar. **Al aprobar y fusionar el pull request en `main` se despliegan ambos componentes**; no se dispara por `push`. También puedes lanzarlo manualmente eligiendo `gateway`, `emisor` o `ambos`. Las imágenes Linux AMD64 se publican en ACR bajo `subete/gateway`, `subete/gateway-config` y `subete/emisor`, etiquetadas con el commit y la ejecución.

### Preparación en Azure y GitHub

1. Prepara el resource group de destino, el Container Apps Environment, ACR y una identidad administrada **asignada por el usuario** con permiso de pull en ese ACR. Con el modelo clásico de ACR usa `AcrPull`. Con ABAC usa el rol de lectura de repositorio. El registro debe permitir tokens con audiencia ARM. [Configuración de ACR con identidad administrada](https://learn.microsoft.com/azure/container-apps/managed-identity-image-pull#prerequisites)
2. Configura una aplicación de Microsoft Entra para GitHub Actions con credencial federada del repositorio y del environment de GitHub llamado `azure`. Dale permisos para desplegar en el resource group, leer el Container Apps Environment, asignar la identidad administrada de pull y publicar en ACR. Con el modelo clásico de ACR usa `AcrPush`. En un ACR con ABAC concede escritura en los repositorios y acceso de lectura al recurso ACR. Limita el environment de GitHub a las ramas autorizadas para desplegar.
3. En **Settings → Environments → azure**, define las siguientes variables y secretos.

| Tipo | Nombres | Valor |
| --- | --- | --- |
| Variables | `ACR_NAME`, `AZURE_RESOURCE_GROUP` | Nombre de ACR y resource group de destino |
| Variables | `AZURE_CONTAINERAPPS_ENVIRONMENT_ID`, `AZURE_ACR_PULL_IDENTITY_ID` | IDs completos del Container Apps Environment y de la identidad de pull |
| Secretos | `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | Datos de la identidad federada de GitHub Actions |
| Secretos | `JWT_SECRET` | Clave HS256 de al menos 32 caracteres, común a emisor y gateway |
| Secretos | `GATEWAY_SECRET`, `CLIENTES_JSON` | Secreto que las APIs esperan en sus cabeceras y registro de clientes con sus alcances |

Para generar trazados viales, registra el cliente de servicio `rutas-crud` con el alcance `rutas:trazados` en `CLIENTES_JSON`. Su JWT autoriza `POST /rutas-mid/interno/trazados`.

Para desplegar KrakenD, define `RUTAS_CRUD_URL`, `RUTAS_MID_URL`, `PERFILES_Y_CALIFICACIONES_URL`, `PUNTAJE_Y_CALIFICACIONES_URL`, `RESERVAS_CRUD_URL` y `RESERVAS_MID_URL`. Usa orígenes alcanzables desde KrakenD. Para las APIs de otro Azure Container Apps Environment, usa sus FQDN HTTPS o una conexión privada entre entornos.

Las apps se llaman `subete-gateway` y `subete-emisor` por defecto. Puedes cambiarlas con `AZURE_GATEWAY_APP` y `AZURE_EMISOR_APP`. El ingress HTTPS del gateway es externo y el del emisor es interno por defecto. El pipeline usa el dominio HTTPS del emisor en el mismo resource group. Si lo despliegas en otro resource group o entorno, configura `EMISOR_URL` con una URL alcanzable desde KrakenD. Para habilitar ingress externo al desplegar el emisor, usa `EMISOR_EXTERNAL=true`. Los valores opcionales `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_KID` y `TOKEN_EXPIRA_SEG` usan los mismos valores por defecto que `.env.example`.

### Cómo se genera la configuración en Azure

[`azure/gateway.bicep`](azure/gateway.bicep) ejecuta `gateway-config` como init container. Este escribe `krakend.json` y `jwks.json` en un volumen `EmptyDir` montado como `/config`. Luego inicia KrakenD. Las imágenes se construyen sin credenciales y el emisor tiene su propia [plantilla Bicep](azure/emisor.bicep).

Al finalizar, revisa `GET https://<gateway>/__health` y prueba `POST https://<gateway>/token`. Para validar el enrutamiento completo, usa el JWT en `GET https://<gateway>/rutas` con un cliente que tenga `rutas:leer`.
