const fs = require("node:fs");
const YAML = require("yaml");
const path = require("node:path");
const out = process.env.OUTPUT_DIR || path.join(__dirname, "salida");
const secret = process.env.JWT_SECRET || process.env.CLUSTER_JWT;
const gatewaySecret = process.env.GATEWAY_SECRET || process.env.CLUSTER_SECRET;
if (!secret || Buffer.byteLength(secret) < 32 || !gatewaySecret) throw Error("Configura los secretos del gateway y del JWT");
fs.mkdirSync(out, { recursive: true });
const backends = {
  "rutas-crud.openapi": "rutas-crud:8081",
  "rutas-mid.openapi": "rutas-mid:8082",
  "perfiles-y-calificaciones": "perfiles-crud:3001",
  "puntaje-y-calificaciones": "perfiles-mid:3002",
  "reservas-crud": "reservas-crud:3001",
  "reservas-mid": "reservas-mid:3002",
};
const endpoints = [
  {
    endpoint: "/token",
    method: "POST",
    output_encoding: "no-op",
    input_headers: ["Authorization", "Content-Type"],
    backend: [
      {
        host: ["http://emisor:4000"],
        method: "POST",
        url_pattern: "/token",
        encoding: "no-op",
      },
    ],
  },
];
for (const [file, host] of Object.entries(backends)) {
  const doc = YAML.parse(
    fs.readFileSync(path.join(__dirname, "..", "contratos", file + ".yaml"), "utf8"),
  );
  for (const [path, item] of Object.entries(doc.paths)) {
    if (path === "/health" || path.startsWith("/interno/")) continue;
    for (const [verb, op] of Object.entries(item)) {
      if (!["get", "post", "put", "delete", "patch"].includes(verb)) continue;
      const scopes = (op.security || doc.security || []).flatMap(
        (rule) => rule.oauth2 || rule.clientCredentials || [],
      );
      if (!scopes.length && file.startsWith("reservas-"))
        scopes.push(verb === "get" ? "reservas:leer" : "reservas:escribir");
      if (!scopes.length) throw Error("Falta alcance en " + verb + " " + path);
      const method = verb.toUpperCase();
      const params = [...(item.parameters || []), ...(op.parameters || [])].map(
        (p) =>
          p.$ref ? doc.components.parameters[p.$ref.split("/").pop()] : p,
      );
      endpoints.push({
        endpoint: path,
        method,
        output_encoding: "no-op",
        input_query_strings: params
          .filter((p) => p.in === "query")
          .map((p) => p.name),
        input_headers: ["Content-Type", "X-Usuario-Id", "X-Request-Id"],
        extra_config: {
          "auth/validator": {
            alg: "HS256",
            issuer: "emisor-cluster",
            audience: ["cluster"],
            jwk_local_path: "/etc/krakend/jwks.json",
            disable_jwk_security: true,
            scopes_key: "scope",
            scopes_matcher: "all",
            scopes,
          },
        },
        backend: [
          {
            host: ["http://" + host],
            method,
            url_pattern: path,
            encoding: "no-op",
            extra_config: {
              "modifier/martian": {
                "header.Modifier": {
                  scope: ["request"],
                  name: file.startsWith("rutas-")
                    ? "X-Cluster-Secret"
                    : "X-Gateway-Secret",
                  value: gatewaySecret,
                },
              },
            },
          },
        ],
      });
    }
  }
}
fs.writeFileSync(
  path.join(out, "jwks.json"),
  JSON.stringify({
    keys: [
      {
        kty: "oct",
        kid: "clave-1",
        alg: "HS256",
        k: Buffer.from(secret).toString("base64url"),
      },
    ],
  }),
);
fs.writeFileSync(
  path.join(out, "krakend.json"),
  JSON.stringify({ version: 3, port: 8080, timeout: "10s", endpoints }),
);
