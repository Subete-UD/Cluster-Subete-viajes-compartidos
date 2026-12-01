const crypto = require("crypto");
const express = require("express");
const { SignJWT } = require("jose");

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET;
const ISSUER = process.env.JWT_ISSUER || "emisor-cluster";
const AUDIENCE = process.env.JWT_AUDIENCE || "cluster";
const KID = process.env.JWT_KID || "clave-1";
const EXPIRA_SEG = Number(process.env.TOKEN_EXPIRA_SEG || 300);

const formatoAlcance = /^[\x21\x23-\x5b\x5d-\x7e]+$/;

function cargarClientes() {
  let clientes;
  try {
    clientes = JSON.parse(process.env.CLIENTES_JSON || "{}");
  } catch {
    throw new Error("CLIENTES_JSON debe contener JSON válido");
  }

  if (clientes === null || typeof clientes !== "object" || Array.isArray(clientes)) {
    throw new Error("CLIENTES_JSON debe ser un objeto de clientes");
  }

  for (const [id, cliente] of Object.entries(clientes)) {
    if (!id || typeof cliente?.secret !== "string" || !cliente.secret ||
        !Array.isArray(cliente.scopes) ||
        !cliente.scopes.every((scope) => typeof scope === "string" && formatoAlcance.test(scope))) {
      throw new Error("Cada cliente de CLIENTES_JSON debe tener un ID, un secreto y un arreglo de alcances válidos");
    }
  }

  return clientes;
}

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error("JWT_SECRET es obligatorio y debe tener al menos 32 caracteres");
  process.exit(1);
}
const clave = new TextEncoder().encode(JWT_SECRET);
if (!Number.isSafeInteger(EXPIRA_SEG) || EXPIRA_SEG <= 0) {
  console.error("TOKEN_EXPIRA_SEG debe ser un entero positivo");
  process.exit(1);
}

let CLIENTES;
try {
  CLIENTES = cargarClientes();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

const error = (res, status, codigo, descripcion) =>
  res.status(status).json({ error: codigo, error_description: descripcion });

const iguales = (a, b) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

app.get("/health", (req, res) => res.json({ estado: "ok" }));

// Flujo Client Credentials (RFC 6749, sección 4.4).
app.post("/token", async (req, res) => {
  let { grant_type, client_id, client_secret, scope } = req.body || {};

  const authorization = req.get("Authorization");
  const basic = authorization?.match(/^Basic +([A-Za-z0-9+/]+={0,2})$/i);

  if (grant_type !== "client_credentials") {
    return error(res, 400, "unsupported_grant_type", "Solo se admite client_credentials");
  }

  if (authorization) {
    if (client_id !== undefined || client_secret !== undefined) {
      return error(res, 400, "invalid_request", "Usa HTTP Basic o credenciales en el cuerpo");
    }

    res.set("WWW-Authenticate", 'Basic realm="emisor-tokens"');
    if (basic) {
      const credenciales = Buffer.from(basic[1], "base64").toString("utf8");
      const separador = credenciales.indexOf(":");
      if (separador >= 0) {
        client_id = credenciales.slice(0, separador);
        client_secret = credenciales.slice(separador + 1);
      }
    }
  }

  if (typeof client_id !== "string" || typeof client_secret !== "string" ||
      !Object.hasOwn(CLIENTES, client_id) || !iguales(CLIENTES[client_id].secret, client_secret)) {
    return error(res, 401, "invalid_client", "Credenciales inválidas");
  }
  res.removeHeader("WWW-Authenticate");
  const cliente = CLIENTES[client_id];

  // Alcances pedidos (opcionales): deben ser un subconjunto de los permitidos al cliente.
  if (scope !== undefined && typeof scope !== "string") {
    return error(res, 400, "invalid_scope", "El alcance debe ser texto separado por espacios");
  }
  const pedidos = scope ? scope.split(" ").filter(Boolean) : cliente.scopes;
  const noPermitidos = pedidos.filter((s) => !cliente.scopes.includes(s));
  if (noPermitidos.length > 0) {
    return error(res, 400, "invalid_scope", `Alcances no permitidos: ${noPermitidos.join(" ")}`);
  }

  const alcance = pedidos.join(" ");
  const emitido = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ scope: alcance })
    .setProtectedHeader({ alg: "HS256", kid: KID })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject(client_id)
    .setIssuedAt(emitido)
    .setExpirationTime(emitido + EXPIRA_SEG)
    .sign(clave);

  res.set({ "Cache-Control": "no-store", Pragma: "no-cache" }).json({
    access_token: token,
    token_type: "Bearer",
    expires_in: EXPIRA_SEG,
    scope: alcance,
  });
});

app.use((err, req, res, next) => {
  if (req.method === "POST" && req.path === "/token" && err.status >= 400 && err.status < 500) {
    return error(res, err.status, "invalid_request", "No se pudo leer el cuerpo de la solicitud");
  }
  next(err);
});

app.listen(PORT, () => console.log(`Emisor de tokens escuchando en el puerto ${PORT}`));
