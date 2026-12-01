# Gateway de Súbete

KrakenD y el emisor OAuth2 se construyen desde este repositorio. Para ejecutar las seis APIs y sus bases, usa `iniciar-cluster.ps1` del [fork de infraestructura](https://github.com/Subete-UD/subete-infra). El Compose del fork reutiliza los tres servicios definidos aquí. Para trabajar solo en el gateway, configura las variables de `.env.example` en `.env` y ejecuta `docker compose up --build -d`. Las rutas de negocio requieren los servicios de destino en la red de Compose.

`gateway/generar-config.js` lee los seis OpenAPI de `contratos/`. Conserva los métodos, rutas y parámetros de consulta. Omite las rutas internas y los health checks individuales. El servicio config genera la configuración y la clave JWK en un volumen local. El emisor atiende `POST /token` con `grant_type=client_credentials`, `client_id`, `client_secret` y un `scope` opcional. KrakenD valida el JWT y los alcances e inyecta la cabecera que espera cada grupo.

| Cliente MID | Alcances permitidos |
| --- | --- |
| rutas | rutas:leer, perfiles:leer |
| perfiles | perfiles:leer, calificaciones:escribir, reservas:leer |
| reservas | reservas:leer, reservas:escribir, rutas:leer, rutas:escribir, perfiles:leer |

Para las operaciones de Reservas que solo declaran Bearer, el generador exige `reservas:leer` en GET y `reservas:escribir` en escritura. Rutas recibe `X-Cluster-Secret` y los otros dos grupos reciben `X-Gateway-Secret`. Los responsables del clúster pueden registrar aquí al líder y su suplente cuando el grupo los designe.

Con el clúster en ejecución, exporta `RUTAS_SECRET` y ejecuta `bash pruebas/pruebas-gateway.sh`. El workflow de pull requests valida la configuración y comprueba autenticación y alcances contra KrakenD. El despliegue remoto requiere un destino y credenciales del equipo.
