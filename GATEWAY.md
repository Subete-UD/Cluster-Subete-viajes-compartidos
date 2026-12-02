# Gateway del clúster Súbete

En el clúster Súbete tenemos seis APIs: Rutas CRUD y MID, Perfiles y calificaciones CRUD y MID, y Reservas CRUD y MID. Todas entran por un único gateway KrakenD. El gateway valida el JWT, revisa el alcance de la operación, agrega la cabecera `X-Gateway-Secret` y reenvía al servicio dueño. El emisor de tokens es un servicio aparte, en Node y Express, que atiende `POST /token` con el flujo Client Credentials.

La configuración de KrakenD no la escribimos a mano. `gateway/generar-config.js` la arma al arrancar a partir de los seis contratos de `contratos/`. Cada operación del contrato se vuelve una ruta, y el bloque `security` de esa operación define el alcance que el gateway exige. Un contrato nuevo o un alcance cambiado llega al gateway en el siguiente despliegue.

## Quién es el líder

Para el gateway designamos a Juan David Orduz Sastoque, del grupo B (Pasajeros y reputación). Lo acordamos entre los tres grupos.

Lo elegimos por lo que ya había hecho. El 26 de noviembre armó la primera versión en el commit `8706c96`: el emisor de tokens, el generador de configuración, el compose local, el script de pruebas y este documento. Después mantuvo los contratos del grupo B (PRs #2 y #5), revisó los de Reservas (PR #4) y llevó el despliegue a Azure Container Apps (PRs #7 y #8). También desplegó el grupo B en Azure (PRs #9 y #10 de `Subete-ServicePyC-TSNode`), así que conoce los dos lados de la integración. Entre el 26 de noviembre y el 1 de diciembre tuvo actividad en los tres repos, y eso pesó: el líder tiene que atender bloqueos de los tres grupos.

El rol no significa que haga todo. Las tareas del gateway se reparten en el tablero y entran por PR como las demás. Él coordina, revisa y responde por la configuración.

### Reemplazo

Si Juan David no está para una revisión, un despliegue o la demo, asume Jhojan Aragón, del grupo A. Él escribió el modo `--runtime`, las rutas raíz, la exclusión de `/interno/` y la propagación de `X-Usuario-Id`, y unificó la cabecera de Rutas en el PR #10. Mantiene el CRUD de Rutas, uno de los servicios con más rutas y el que usa la identidad que propaga el gateway.

Para cambios de contrato, Jhojan coordina con Nicolás Ortiz, que mantiene los contratos de Reservas y lidera el grupo C. Si la ausencia pasa de un día hábil, Jhojan toma las decisiones de operación y las anota en la tabla. Un cambio de contrato sigue necesitando el visto bueno del grupo consumidor.

## Qué asume el líder

Estas son las tareas que asume, aunque el trabajo se reparta:

- Definir los alcances con los tres grupos y emitir las credenciales. El registro vive en `CLIENTES_JSON`, como secreto de GitHub y de Container Apps.
- Mantener el enrutamiento por prefijo y el endpoint de token. Eso incluye `gateway/generar-config.js`, `/token` y `/__health`.
- Revisar los PRs de contratos y de configuración con los consumidores. En el historial aprobó el #4 y fusionó el #2, #3 y #5.
- Mantener la colección de pruebas con el flujo de la demo. La colección está en `subete-infra/postman/` y el script en `pruebas/pruebas-gateway.sh`.
- Ser el punto de contacto cuando una integración falla. Diagnostica 401, 403, 404, 409 y 5xx, y coordina con el grupo dueño del servicio y con el consumidor.
- Rotar los secretos cuando toca. Cambia `CLIENTES_JSON`, `GATEWAY_SECRET` y `JWT_SECRET` en la plataforma, avisa a los grupos y verifica `/health` y una llamada real.
- Mantener este documento y el diagrama, y coordinar el despliegue y la prueba de humo.

## Cómo decidimos

Los contratos mandan. Si cambia una ruta, un esquema, un código de error o un alcance, se propone en un PR sobre `contratos/` y lo aprueban el líder y los grupos que consumen esa API. Si el cambio rompe a un consumidor, no entra.

Los cambios de mecánica del gateway (`gateway/`, `azure/`, `.github/workflows/azure.yml`, `.env.example`) también van por PR y necesitan al menos una aprobación de otra persona. El líder revisa lo que toca enrutamiento, alcances, secretos o despliegue. La documentación y las pruebas siguen el mismo camino, con una revisión más liviana.

Las credenciales las cambia el líder con el grupo afectado. El nuevo `CLIENTES_JSON` se carga como secreto en el environment `azure` y en Container Apps; no se escribe en el repo ni aquí. Después de rotar, probamos que el emisor entregue el token y que el gateway acepte una llamada con el alcance nuevo.

Si hay desacuerdo sobre un alcance, decide el contrato: consumidor y proveedor acuerdan el mínimo. El líder decide la forma técnica, no la necesidad del negocio. Si no hay acuerdo, el cambio espera.

Cada decisión que cambia el gateway queda en la tabla de abajo.

## Decisiones tomadas

| Fecha | Decisión | Por qué | Evidencia |
| --- | --- | --- | --- |
| 2026-11-26 | KrakenD 2.13 y un emisor propio en Node/Express con `jose` y HS256 | KrakenD ya valida firma, vencimiento y alcances; el emisor son 80 líneas y se despliega aparte. Los tokens duran 5 minutos | `8706c96`, `emisor-tokens/src/server.js`, `gateway/Dockerfile` |
| 2026-11-26 | Generar `krakend.json` desde los contratos | Una sola fuente de verdad. Un cambio de contrato cambia rutas y alcances, y el generador falla si una operación no declara `security` o si hay rutas duplicadas | `gateway/generar-config.js` |
| 2026-11-30 | Un prefijo por servicio y alias cortos en el runtime | El enunciado pide enrutamiento por prefijo; los alias (`/rutas`, `/perfiles`, `/reservas`) permiten la demo y Postman con las rutas del contrato | `ade571c`, PR #7 |
| 2026-11-30 | Un alcance por operación, con `scopes_matcher: all` | El token tiene que traer todos los alcances de la operación. Si falta uno, el gateway responde 403 | `gateway/generar-config.js`, `pruebas/pruebas-gateway.sh` |
| 2026-11-30 | Inyectar `X-Gateway-Secret` en KrakenD y rechazar llamadas directas en cada servicio | El secreto no viaja del cliente al gateway: lo agrega KrakenD y los servicios lo exigen | `8706c96`, PR #10, `pruebas/pruebas-gateway.sh` |
| 2026-12-01 | Unificar `X-Gateway-Secret` para Rutas | El runtime usaba `X-Cluster-Secret`, y el CRUD y el MID esperan la misma cabecera. Dos nombres obligaban a configurar dos secretos | PR #10, `5c92f1a` |
| 2026-12-01 | Azure Container Apps con ACR, `gateway-config` como init container, emisor interno y gateway externo | URLs HTTPS estables, secretos en la plataforma y configuración generada en el arranque. Así el gateway se actualiza sin recompilar las APIs | PRs #7 y #8, `azure/gateway.bicep`, `azure/emisor.bicep`, `azure/desplegar.sh` |
| 2026-12-01 | Pipeline solo por `pull_request` | El enunciado prohíbe `push`. Validamos y probamos al abrir o actualizar el PR, y desplegamos al fusionar. `workflow_dispatch` queda para operar a mano | `.github/workflows/azure.yml` |
| 2026-12-01 | Mientras los contratos de Reservas no declaren `security`, el gateway aplica `reservas:leer` a GET y `reservas:escribir` al resto | Evita dejar Reservas sin alcance. La regla definitiva tiene que estar en el contrato | `gateway/generar-config.js` (runtime), PR #12 |

## Cómo está armado

### Rutas y prefijos

| Prefijo | Servicio | Contrato | Puerto local en el clúster |
| --- | --- | --- | --- |
| `/rutas-crud` | Rutas CRUD (Go + chi, MongoDB) | `rutas-crud.yml` | 8081 |
| `/rutas-mid` | Rutas MID (Go + chi) | `rutas-mid.yml` | 8082 |
| `/perfiles-y-calificaciones` | Perfiles y calificaciones CRUD (TypeScript + Express, PostgreSQL) | `perfiles-y-calificaciones.yaml` | 3001 |
| `/puntaje-y-calificaciones` | Puntaje y calificaciones MID (TypeScript + Express) | `puntaje-y-calificaciones.yaml` | 3002 |
| `/reservas-crud` | Reservas CRUD (TypeScript + Express, PostgreSQL) | `reservas-crud.yaml` | 3003 |
| `/reservas-mid` | Reservas MID (TypeScript + Express) | `reservas-mid.yaml` | 3004 |
| `/token` | Emisor de tokens (Node + Express) | No tiene contrato OpenAPI propio | 4000 |

Los puertos son los del compose de `subete-infra`. El repositorio de Reservas usa 3001 y 3002 cuando corre solo; en el clúster se publica en 3003 y 3004 para no chocar con Perfiles.

En el modo `--runtime` el generador registra dos rutas por operación, salvo `/health`: la del prefijo (`/rutas-crud/rutas`) y la del contrato (`/rutas`). La segunda es la que usan la demo y Postman. Si dos contratos declaran el mismo método y la misma ruta, el generador se detiene con `Ruta de gateway duplicada`, así que los alias no se pisan.

Las rutas que empiezan con `/interno/` no se publican en el runtime. Hoy la única es `POST /interno/trazados`, que el CRUD de Rutas llama directo al MID para generar el trazado cuando el conductor no lo dibuja. Es la excepción a la regla de que todo pasa por el gateway y está anotada abajo.

### Token

`POST /token` es la única ruta pública de negocio y la atiende el emisor. Acepta formulario o JSON con `grant_type=client_credentials`, `client_id`, `client_secret` y, si se quiere, `scope`. También acepta HTTP Basic. Devuelve `access_token`, `token_type`, `expires_in` y `scope`, con `Cache-Control: no-store`.

El token es un JWT HS256 firmado con `JWT_SECRET`, con `iss`, `aud`, `sub` (el `client_id`), `iat` y `exp`. Dura 300 segundos por defecto (`TOKEN_EXPIRA_SEG`). El emisor solo entrega los alcances que el cliente tiene en `CLIENTES_JSON`; si pide uno que no tiene, responde 400 `invalid_scope`. Si las credenciales no coinciden, 401 `invalid_client`. La comparación usa `timingSafeEqual`.

### Cabeceras

| Cabecera | Quién la pone | Para qué |
| --- | --- | --- |
| `Authorization: Bearer <JWT>` | El cliente | El gateway valida firma, emisor, audiencia, vencimiento y alcance |
| `X-Gateway-Secret` | KrakenD | Los servicios la exigen; no está en `input_headers`, así que un cliente no puede inyectarla. Si `GATEWAY_SECRET` queda vacío en un servicio de Rutas, el servicio arranca abierto y lo advierte en el log; en el clúster siempre está definido |
| `X-Usuario-Id` | KrakenD, desde el claim `sub` | Rutas la usa como identidad del conductor en el runtime |
| `X-Request-Id` | El cliente o el MID | Trazabilidad entre servicios; el gateway la reenvía en el runtime |

El `sub` de un token de servicio es el `client_id` (`rutas-mid`, por ejemplo), no el id de una persona. Para la demo usamos `usr-01`, que representa a un pasajero. Un flujo con usuarios reales necesitaría un token de usuario o un claim distinto; hoy trabajamos con Client Credentials, como pide el enunciado.

### Errores

| Código | Quién lo emite | Cuándo | Qué hace el consumidor |
| --- | --- | --- | --- |
| 401 | Gateway o servicio | Token ausente, inválido o vencido. En los servicios, la cabecera `X-Gateway-Secret` falta o no coincide; el código exacto depende del servicio | Pide un token nuevo y reintenta una vez. Si sigue, registra el error de credenciales |
| 403 | Gateway o servicio | Token válido sin el alcance. En los servicios, una regla de negocio o de propiedad | No reintenta; corrige permisos o el dato |
| 404 | Servicio dueño | El recurso no existe | Es una respuesta de negocio; la informa a su cliente |
| 400, 409 | Servicio dueño | Datos inválidos, transición inválida, `sin_cupos`, `reserva_duplicada` | No reintenta; traduce el error a su contrato |
| 5xx | Gateway o servicio | Servicio caído, timeout o dependencia no disponible | Trata cualquier 5xx como dependencia no disponible, reintenta con límite y plazo total, y devuelve su propio 503 |

KrakenD puede responder 500, 503 o 504 cuando el backend no contesta. La regla del clúster es no depender del código exacto: el MID consumidor trata cualquier 5xx como caída, reintenta con límite y, si no hay respuesta, devuelve 503. El gateway usa un `timeout` de 10 s en el runtime y de 3 s cuando la configuración se genera sin `--runtime`.

Cuando el gateway rechaza con 401 o 403, el cuerpo puede venir vacío. Los servicios sí usan `{codigo, mensaje, detalle}`. Para 401 y 403, el consumidor se guía por el código de estado.

### Generación de la configuración

El generador hace cinco cosas:

1. Lee los `.yaml` y `.yml` de `contratos/`. El nombre del archivo es el prefijo y la variable de entorno: `rutas-crud.yml` usa `RUTAS_CRUD_URL`.
2. Crea una ruta por operación, con el método, la ruta y los parámetros de consulta del contrato.
3. Exige `security` en cada operación. Si falta, el script falla. Si el arreglo está vacío, la ruta es pública; si tiene alcances, agrega el validador con `scopes_matcher: all`.
4. Agrega `X-Gateway-Secret` a cada backend, salvo a `/token`.
5. Escribe `krakend.json` y `jwks.json` en la salida. En el contenedor, la salida es `/config`, que KrakenD monta como volumen.

Con `--runtime` se publican los alias cortos, se excluye `/interno/` y se propaga `X-Usuario-Id` en Rutas. El `Dockerfile.config` usa `--runtime`; `npm run config` no, para revisar la configuración base en local.

El generador se detiene si falta una variable, si un contrato no declara `security` o si hay dos rutas con el mismo método y la misma ruta. Esas fallas ocurren en el build, no en la demo.

Ojo: `krakend.json` lleva el valor de `GATEWAY_SECRET` y `jwks.json` lleva la clave. No se comparten fuera del contenedor.

## Clientes y alcances

### Alcances

Estos son los alcances que aplica el gateway hoy:

| Alcance | Qué permite | Clientes que lo tienen |
| --- | --- | --- |
| `rutas:leer` | Consultar rutas y cupos | `rutas-mid`, `reservas-mid`, `super-admin` |
| `rutas:escribir` | Crear, editar y cerrar rutas; ajustar cupos | `reservas-mid`, `super-admin` |
| `perfiles:leer` | Consultar perfiles, calificaciones y puntajes | `rutas-mid`, `perfiles-mid`, `reservas-mid`, `super-admin` |
| `perfiles:escribir` | Crear, actualizar y desactivar perfiles | `super-admin` |
| `calificaciones:escribir` | Crear calificaciones | `perfiles-mid`, `super-admin` |
| `reservas:leer` | Consultar reservas e historial | `perfiles-mid`, `reservas-mid`, `super-admin` |
| `reservas:escribir` | Crear, confirmar, cancelar y completar reservas | `reservas-mid`, `super-admin` |

Los cuatro alcances del enunciado (`rutas:leer`, `rutas:escribir`, `perfiles:leer`, `reservas:leer`) no alcanzaban para los CRUD: crear un perfil o una reserva necesita un alcance de escritura propio. Los contratos agregaron `perfiles:escribir`, `calificaciones:escribir` y `reservas:escribir`.

### Clientes registrados

| `client_id` | Servicio | Alcances | Para qué |
| --- | --- | --- | --- |
| `rutas-mid` | MID de Rutas (A) | `rutas:leer`, `perfiles:leer` | Lee su propio CRUD y el puntaje de B para la búsqueda compatible y el panel |
| `perfiles-mid` | MID de Pasajeros y reputación (B) | `perfiles:leer`, `calificaciones:escribir`, `reservas:leer` | Calcula el puntaje con el historial de Reservas y crea calificaciones validadas |
| `reservas-mid` | MID de Reservas (C) | `rutas:leer`, `rutas:escribir`, `perfiles:leer`, `reservas:leer`, `reservas:escribir` | Reserva y cancela: consulta la ruta, descuenta cupos, consulta el puntaje y confirma en su CRUD |
| `super-admin` | Cliente de operación | Los siete alcances | Pruebas manuales y tareas de operación; el compose local usa `usr-01` para la demostración |

Los secretos no están aquí. Viven en `CLIENTES_JSON`, que es secreto en el environment `azure` de GitHub y en `subete-emisor` en Container Apps. Para agregar un cliente se cambia ese JSON, se redespliega el emisor y se avisa a los grupos.

La tabla sale del `.env.example` de este repositorio, que es la plantilla para Azure. El compose local de `subete-infra` le agrega `perfiles:escribir` a `perfiles-mid` y usa `usr-01` como cliente de demostración con los siete alcances. Nos falta unificar los dos registros.

## Arquitectura y flujo

Este es el mapa que usamos para explicar el clúster. Haz clic en la imagen para verla en tamaño completo.

[![Diagrama de comunicación del gateway con AWS y Azure](docs/gateway-aws.png)](docs/gateway-aws.png)

El diagrama usa los iconos oficiales AWS4 para Rutas y iconos generales para el gateway, el emisor y los grupos B/C. Las líneas continuas muestran el camino del cliente al gateway y del gateway a cada servicio; las líneas finas conectan cada servicio con su base o API de tercero. Los alcances están en la tabla de la derecha y en la sección de clientes. Las consultas entre MIDs están descritas en la leyenda; el diagrama prioriza el camino del cliente al servicio. Las URLs de las seis APIs son variables; si una cambia de nube, se cambia la variable y se redespliega el gateway. El diagrama muestra el destino de despliegue; el README del grupo C aclara que su primer CD aún no tiene evidencia.

La versión editable está en [`docs/gateway-aws.drawio`](docs/gateway-aws.drawio).

### Flujo de una reserva

```mermaid
sequenceDiagram
    autonumber
    participant P as Pasajero (cliente)
    participant G as Gateway
    participant S as Reservas MID
    participant R as Rutas CRUD
    participant B as Reputación MID
    P->>G: POST /reservas/reservar-cupo (Bearer)
    G->>S: reenvía con X-Gateway-Secret
    S->>G: GET /rutas/{id} (token de reservas-mid)
    G->>R: consulta la ruta
    R-->>G: ruta y cupos
    G-->>S: 200
    S->>G: GET /perfiles/{id}/puntaje
    G->>B: consulta el puntaje
    B-->>G: puntaje e insignia
    G-->>S: 200
    S->>G: PATCH /rutas/{id}/cupos {delta: -1}
    G->>R: descuenta el cupo
    R-->>G: 200
    G-->>S: 200
    S-->>G: 201 reserva y desglose
    G-->>P: 201
```

El diagrama está simplificado. Después de descontar el cupo, el MID de Reservas confirma la reserva en su propio CRUD con `POST /reservas/confirmadas`, también por el gateway. Si esa escritura falla, devuelve el cupo con `delta: +1`.

## Dónde está desplegado

En local corre todo con Docker Compose. En la nube, el gateway y el emisor están en Azure Container Apps; Rutas se opera en ECS y B/C en Container Apps.

| Pieza | Local | Nube |
| --- | --- | --- |
| Gateway | KrakenD 2.13 en `127.0.0.1:8080` | `subete-gateway` en Azure Container Apps, ingress externo en el puerto 8080, HTTPS |
| Emisor | `emisor:4000` en el compose | `subete-emisor` en Azure Container Apps, ingress interno en el puerto 4000 |
| Configuración | `gateway-config` genera `/config` y termina | Init container `gateway-config` con un volumen `EmptyDir` en `/config` |
| Imágenes | Build local | ACR: `subete/gateway`, `subete/gateway-config`, `subete/emisor` |
| Rutas CRUD y MID | 8081 y 8082 | AWS ECS Express, según la guía de operación de Rutas |
| Perfiles CRUD y MID | 3001 y 3002 | Azure Container Apps |
| Reservas CRUD y MID | 3003 y 3004 | Azure Container Apps |
| MongoDB de Rutas | 27017 | EC2 con EBS |
| PostgreSQL de B y C | 5433 y 5434 | PostgreSQL Flexible Server |

El README del grupo C registra que el primer CD y el flujo por el gateway todavía no tienen evidencia. La fila de Reservas es el destino configurado, no una confirmación.

### Local

```bash
cp .env.example .env
docker compose up -d --build --wait
```

Ese compose levanta el emisor, el generador y KrakenD, y apunta a las seis APIs en las URLs del `.env`. Para levantar el clúster completo, con las seis APIs, MongoDB, PostgreSQL y la semilla, usamos el compose de `subete-infra`:

```bash
docker compose --env-file .env.cluster -f compose.yaml -f compose.local.yaml up -d --build --wait
```

Con ese compose el gateway queda en `http://127.0.0.1:8080`, el emisor en `http://127.0.0.1:4000` y las APIs en los puertos de la tabla anterior. La colección de Postman está en `subete-infra/postman/`; `npm run verificar` recorre las 64 rutas del gateway.

### Coordenadas del despliegue

Todo lo del clúster vive en **un solo resource group**, en la región **Mexico Central**. La suscripción, el tenant y la identidad no se escriben en el repo: están en los secrets del environment `azure` de GitHub (`AZURE_SUBSCRIPTION_ID`, `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`).

| Dato | Valor |
| --- | --- |
| Resource group | `rg-pipeline-subete-B` (el mismo de los grupos B y C) |
| Environment del gateway | `cae-subete-std`, tipo **Workload Profiles** |
| Environment de B y C | `cae-subete-b`, tipo Consumption |
| Apps | `subete-gateway` (ingress externo, puerto 8080) y `subete-emisor` (ingress interno, puerto 4000) |
| URL pública | `https://subete-gateway.agreeablepebble-3a7f22fc.mexicocentral.azurecontainerapps.io` |
| Registro (ACR) | `acrorduzsubete.azurecr.io` → `subete/gateway`, `subete/gateway-config`, `subete/emisor` |
| Identidad | `id-pipeline-subete-b` (User Assigned), la misma que usa el pipeline del grupo B |

⚠️ El FQDN (`agreeablepebble-3a7f22fc`) lo asigna Azure al crear el environment. **Si el environment se recrea, el dominio cambia**, y con él todas las `*_URL` que apuntan al gateway.

### Cómo se despliega

El pipeline del gateway es `.github/workflows/azure.yml`. Se dispara con `pull_request` a `main` (abierto, actualizado, reabierto o cerrado) y con `workflow_dispatch`. Mientras el PR está abierto, valida las plantillas Bicep, construye las imágenes, levanta el compose de prueba y corre `pruebas/pruebas-gateway.sh`. Al fusionar, publica las imágenes en ACR y despliega. No hay `push` en el workflow.

`azure/desplegar.sh` despliega primero el emisor, resuelve su FQDN y lo pasa como `EMISOR_URL` al gateway. Si el emisor es interno, el gateway lo alcanza por la red del Container Apps Environment. Para un emisor externo, `EMISOR_EXTERNAL=true`.

Los secretos del pipeline están en el environment `azure`: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `JWT_SECRET`, `GATEWAY_SECRET` y `CLIENTES_JSON`. Las URLs y los nombres de las apps son variables. El login usa OIDC; no hay contraseña de Azure en el repositorio.

### Por qué así

**Un solo resource group.** El pipeline, la identidad, el registro de imágenes y los dos environments ya estaban en `rg-pipeline-subete-B`. Compartirlo evita duplicar permisos y deja un solo lugar donde mirar el clúster entero: un `az containerapp ... -g rg-pipeline-subete-B` basta para diagnosticar cualquier servicio.

**Un environment distinto para el gateway.** Tres razones:

- *Aislamiento.* Si el environment de B y C se reconfigura o se cae, el gateway y el emisor siguen en pie. La demo puede entonces mostrar el 503 `dependencia no disponible`, que es un mensaje con significado, en vez de una pantalla muerta.
- *Emisor interno.* `subete-emisor` se despliega con ingress interno (`EMISOR_EXTERNAL=false` por defecto), así que solo es alcanzable **desde dentro de la red del environment**. El `POST /token` se publica a través del gateway, no del emisor.
- *Requisitos técnicos.* El gateway necesita un **init container** (`gateway-config`) y un volumen `EmptyDir` para generar `krakend.json` en cada arranque, y `revisionSuffix` para etiquetar la revisión. Son los recursos que usa `azure/gateway.bicep`.

**El environment se tuvo que recrear como Workload Profiles.** El primero se creó Consumption (Express), y Express **no admite `initContainers` ni `revisionSuffix`**, justamente los dos recursos anteriores: el despliegue se quedaba trancado ahí. Además de corregir el Bicep, hizo falta borrar `cae-subete-std` y volverlo a crear con `--environment-mode WorkloadProfiles`. Ese fue el paso que habilitó el init container y, con él, la generación de la configuración en el arranque.

**La configuración se genera al arrancar, no al construir.** Las URLs de los seis backends son variables de entorno que `gateway-config` hornea en `/config/krakend.json` cuando el contenedor arranca. Por eso una URL nueva **no exige recompilar ni re-tocar la imagen** de KrakenD: se cambia la variable y se vuelve a desplegar con `DEPLOY_TARGET=gateway`. Es el mismo motivo por el que cambiar un backend no requiere PR.

**Las variables de entorno no viven en git.** `GATEWAY_URL`, las seis `*_URL` y todos los secretos se guardan **solo en Azure** —en la plantilla de la revisión activa y en *Secrets*—. El workflow solo publica la imagen y despliega; nunca escribe variables. Es deliberado (nadie debe poder leer un secreto en el repo), pero tiene un costo práctico que conviene tener presente: **un error ahí no se corrige con un PR ni con un redespliegue de código**. Un placeholder olvidado —`https://PENDIENTE-DE-LIDER`, por ejemplo— deja un servicio corriendo y aun así roto, y ni el log ni el pipeline lo señalan; solo se ve al hacer una llamada real.

**Identidad federada, sin Service Principal.** El pipeline hace `id-token: write`, se autentica por OIDC con `id-pipeline-subete-b` y opera con el rol mínimo sobre el resource group y el ACR. No hay contraseñas de Azure en el repo ni en GitHub.

## Cómo lo probamos

El script `pruebas/pruebas-gateway.sh` cubre los casos de seguridad sin depender de las APIs de negocio:

```bash
CLIENT_ID=rutas-mid CLIENT_SECRET=... npm run pruebas
VERIFICAR_BACKENDS=1 CLIENT_ID=rutas-mid CLIENT_SECRET=... npm run pruebas
```

Sin `VERIFICAR_BACKENDS` prueba `/__health`, credenciales incorrectas (401), emisión del JWT, lectura sin token (401), escritura con alcance de lectura (403), Reservas con alcance de Rutas (403) y la ruta interna fuera del gateway (404). Con `VERIFICAR_BACKENDS=1` consulta `/health` de Rutas y hace una lectura real.

La prueba de la ruta interna llama a `rutas-mid/interno/trazados`, que no se publica en el runtime. El 404 confirma la exclusión.

Para revisar un token a mano:

```bash
npm run verificar-token -- <token> rutas:leer
```

El comando valida firma, emisor, audiencia y vencimiento, y dice si el alcance está presente.

Para la demo, el orden que toca al gateway es:

| Paso | Llamada | Resultado esperado |
| --- | --- | --- |
| 1 | `GET /rutas` sin token | 401 |
| 2 | `PATCH /rutas/{id}/cupos` con token de `rutas-mid` | 403 |
| 3 | `GET /rutas/compatibles` con un token con `rutas:leer` | 200, rutas ordenadas y sin conductores `en_observacion` |
| 4 | `GET /perfiles/{id}/puntaje` con `perfiles:leer` | 200 con insignia y tasa de cancelación |
| 5 | `POST /reservas/reservar-cupo` con `reservas:escribir` | 201, cupo descontado y costo calculado |
| 6 | Repetir la reserva del paso 5 | 409 `reserva_duplicada` |
| 7 | Reservar con un pasajero `en_observacion` | 403 `usuario_bloqueado` |
| 8 | Dos reservas simultáneas por el último cupo | Una 201 y una 409 `sin_cupos` |
| 9 | Apagar Pasajeros y reputación y repetir el paso 3 | 503 |

La colección de `subete-infra/postman/` cubre las rutas del flujo; el script cubre los casos negativos. Para el video de respaldo mostramos también los 401, 403 y 409, además de los 200.

## PRs y commits

Esto es lo que respalda el documento. Los números salen del historial del repositorio.

| Fecha | PR o commit | Qué aportó |
| --- | --- | --- |
| 2026-11-26 | `8706c96` | Plantilla del gateway: emisor, generador, compose, pruebas y este documento |
| 2026-11-30 | PRs #1 a #5 | Contratos de Rutas, B y Reservas. Los revisamos entre grupos: Nicolás revisó Rutas y B, y Juan David revisó Reservas |
| 2026-11-30 | PR #6 | Reversión de la implementación de la guía de KrakenD |
| 2026-11-30 y 2026-12-01 | PRs #7 y #8 | Azure Container Apps: workflow, Bicep, script de despliegue y corrección de `revisionSuffix` |
| 2026-12-01 | PRs #9, #10 y #11 | Prefijos de Rutas, `X-Gateway-Secret` y `X-Usuario-Id` |
| 2026-12-01 | PR #12 | Actualización de los contratos de Reservas, aprobada por Jhojan |
| 2026-11-30 y 2026-12-01 | PRs #9 y #10 de `Subete-ServicePyC-TSNode` | Despliegue del grupo B en Azure y corrección del comando de CLI |
