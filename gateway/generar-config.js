// Genera la configuración de KrakenD a partir de los contratos OpenAPI.
// --runtime habilita las rutas del clúster en la imagen de despliegue.
const fs = require("fs");
const path = require("path");
const YAML = require("yaml");

const DIR_CONTRATOS = path.join(__dirname, "..", "contratos");
const runtime = process.argv.includes("--runtime");
const DIR_SALIDA = process.env.GATEWAY_OUTPUT_DIR || path.join(__dirname, "salida");
const JWK_PATH = process.env.GATEWAY_OUTPUT_DIR ? path.join(DIR_SALIDA, "jwks.json") : "/etc/krakend/jwks.json";
const METODOS = ["get", "post", "put", "patch", "delete"];

function requerida(nombre, alias = nombre) {
  const valor = process.env[nombre] || process.env[alias];
  if (!valor) faltantes.push(nombre);
  return valor;
}
const faltantes = [];

const JWT_SECRET = requerida("JWT_SECRET");
const GATEWAY_SECRET = requerida("GATEWAY_SECRET");
const EMISOR_URL = requerida("EMISOR_URL");
const ISSUER = process.env.JWT_ISSUER || "emisor-cluster";
const AUDIENCE = process.env.JWT_AUDIENCE || "cluster";
const KID = process.env.JWT_KID || "clave-1";

const prefijosRutas = {
  "rutas-crud": "rutas-crud",
  "rutas-mid": "rutas-mid",
};
const archivos = fs.readdirSync(DIR_CONTRATOS).filter((f) => /\.ya?ml$/.test(f));
const servicios = archivos.map((archivo) => {
  const contrato = path.basename(archivo, path.extname(archivo));
  // El prefijo HTTP de Rutas se mantiene aunque cambie el nombre del archivo.
  const nombre = prefijosRutas[contrato] ?? contrato;
  const variableAnterior = nombre.toUpperCase().replace(/-/g, "_") + "_URL";
  const variable = variableAnterior.replace(".OPENAPI", "");
  return { nombre, url: requerida(variable, variableAnterior), contrato: YAML.parse(fs.readFileSync(path.join(DIR_CONTRATOS, archivo), "utf8")) };
});

if (faltantes.length > 0) {
  console.error("Faltan variables de entorno: " + faltantes.join(", "));
  process.exit(1);
}

if (runtime && JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET debe tener al menos 32 caracteres");
}

function alcancesDe(operacion, contrato) {
  const seguridad = operacion.security ?? contrato.security;
  if (!seguridad) throw new Error(`La operación ${operacion.operationId} no declara security`);
  if (seguridad.length === 0) return null; // pública
  return Object.values(seguridad[0])[0]; // lista de alcances del primer requisito
}

const endpoints = [];
const rutasRegistradas = new Set();

function agregar(endpoint) {
  const clave = `${endpoint.method} ${endpoint.endpoint}`;
  if (rutasRegistradas.has(clave)) throw new Error(`Ruta de gateway duplicada: ${clave}`);
  rutasRegistradas.add(clave);
  endpoints.push(endpoint);
}

// 1. Ruta pública para pedir tokens (la atiende el emisor de tokens).
agregar({
  endpoint: "/token",
  method: "POST",
  output_encoding: "no-op",
  input_headers: ["Content-Type", "Authorization"],
  backend: [{ host: [EMISOR_URL], url_pattern: "/token", encoding: "no-op" }],
});

// 2. Una ruta por cada operación de cada contrato.
for (const s of servicios) {
  const esRutas = s.nombre.startsWith("rutas-");
  const esReservas = s.nombre.startsWith("reservas-");
  for (const [ruta, item] of Object.entries(s.contrato.paths)) {
    const esInterna = ruta.startsWith("/interno/");
    for (const metodo of METODOS.filter((m) => item[m])) {
      if (esInterna && (s.nombre !== "rutas-mid" || ruta !== "/interno/trazados" || metodo !== "post")) continue;
      const operacion = item[metodo];
      let alcances = alcancesDe(operacion, s.contrato);
      if (esInterna && !alcances?.includes("rutas:trazados")) {
        throw new Error("POST /rutas-mid/interno/trazados requiere rutas:trazados");
      }
      if (runtime && esReservas && alcances?.length === 0) {
        alcances = [metodo === "get" ? "reservas:leer" : "reservas:escribir"];
      }
      const method = metodo.toUpperCase();
      const consultas = [...(item.parameters || []), ...(operacion.parameters || [])]
        .map((p) => runtime && p.$ref ? s.contrato.components.parameters[p.$ref.split("/").at(-1)] : p)
        .filter((p) => p.in === "query")
        .map((p) => p.name);

      const endpoint = {
        endpoint: `/${s.nombre}${ruta}`,
        method,
        output_encoding: "no-op",
        input_headers: runtime ? ["Content-Type", "X-Request-Id"] : ["Content-Type"],
        input_query_strings: runtime ? [...new Set(consultas)] : consultas,
        backend: [
          {
            host: [s.url],
            url_pattern: ruta,
            ...(runtime ? { method } : {}),
            encoding: "no-op",
            extra_config: {
              "modifier/martian": {
                "header.Modifier": {
                  scope: ["request"],
                  name: "X-Gateway-Secret",
                  value: GATEWAY_SECRET,
                },
              },
            },
          },
        ],
      };

      if (alcances) {
        const propagaIdentidad = runtime && esRutas;
        if (propagaIdentidad) endpoint.input_headers.push("X-Usuario-Id");
        endpoint.extra_config = {
          "auth/validator": {
            alg: "HS256",
            jwk_local_path: JWK_PATH,
            disable_jwk_security: true,
            audience: [AUDIENCE],
            issuer: ISSUER,
            scopes_key: "scope",
            scopes_matcher: "all",
            scopes: alcances,
            ...(propagaIdentidad ? { propagate_claims: [["sub", "X-Usuario-Id"]] } : {}),
          },
        };
      }
      agregar(endpoint);
      if (runtime && !esInterna && ruta !== "/health") agregar({ ...endpoint, endpoint: ruta });
    }
  }

  const health = `/${s.nombre}/health`;
  if (runtime && esReservas && !rutasRegistradas.has(`GET ${health}`)) {
    agregar({
      endpoint: health,
      method: "GET",
      output_encoding: "no-op",
      backend: [{ host: [s.url], url_pattern: "/health", encoding: "no-op" }],
    });
  }
}

const config = {
  $schema: "https://www.krakend.io/schema/krakend.json",
  version: 3,
  name: "Gateway del clúster",
  port: 8080,
  timeout: runtime ? "10s" : "3s",
  endpoints,
};

// 3. El conjunto de claves (JWK) con la que el gateway verifica la firma de los tokens.
const jwks = { keys: [{ kty: "oct", kid: KID, alg: "HS256", use: "sig", k: Buffer.from(JWT_SECRET).toString("base64url") }] };

fs.mkdirSync(DIR_SALIDA, { recursive: true });
fs.writeFileSync(path.join(DIR_SALIDA, "krakend.json"), JSON.stringify(config, null, 2));
fs.writeFileSync(path.join(DIR_SALIDA, "jwks.json"), JSON.stringify(jwks, null, 2));
console.log(`Listo: ${endpoints.length} rutas en ${DIR_SALIDA}`);
