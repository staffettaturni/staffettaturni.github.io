// Stack Supabase per le prove, senza Docker: Postgres, Auth, PostgREST e le due Edge Function (Deno).
// Uso: STACK_BIN=<cartella con auth, postgrest, deno> PG_BIN=<bin di Postgres> node e2e/stack/locale.mjs
// Parte sempre da zero, applica le migrazioni e resta in ascolto su 54321 (come `supabase start`); Ctrl+C spegne tutto.
import { spawn, execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { chmodSync, chownSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const bin = process.env.STACK_BIN, pg = process.env.PG_BIN;
if (!bin || !pg) { console.error("Servono STACK_BIN e PG_BIN"); process.exit(2); }
const PORT = { api: 54321, db: 54322, auth: 54331, rest: 54332, "admin-users": 54333, contact: 54334 };

// chiave e token di prova, validi solo per questo stack (gli stessi valori di partenza della CLI di Supabase)
const secret = "super-secret-jwt-token-with-at-least-32-characters-long";
const b64 = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");
const token = (role) => {
  const h = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: "supabase-demo", role, exp: 1983812996 })}`;
  return `${h}.${createHmac("sha256", secret).update(h).digest("base64url")}`;
};
const ANON = token("anon"), SERVICE = token("service_role");

const dir = mkdtempSync(path.join(process.env.STACK_TMP ?? tmpdir(), "staffetta-stack-"));
chmodSync(dir, 0o755);
const data = path.join(dir, "pg");
// Postgres non parte da root: in quel caso si passa all'utente postgres
const isRoot = process.getuid?.() === 0;
const as = (cmd, args) => (isRoot ? ["runuser", ["-u", "postgres", "--", cmd, ...args]] : [cmd, args]);
if (isRoot) { const uid = Number(execFileSync("id", ["-u", "postgres"])); chownSync(dir, uid, uid); }

const kids = [];
const run = (name, cmd, args, env = {}, cwd = "/") => {
  const p = spawn(cmd, args, { cwd, env: { PATH: process.env.PATH, HOME: dir, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const log = (b) => { if (process.env.STACK_LOG) process.stderr.write(`[${name}] ${b}`); };
  p.stdout.on("data", log); p.stderr.on("data", log);
  p.on("exit", (c) => { if (!closing) { console.error(`${name} si è fermato (${c})`); stop(1); } });
  kids.push(p);
};
let closing = false;
function stop(code = 0) {
  if (closing) return; closing = true;
  for (const k of kids.reverse()) k.kill("SIGTERM");
  setTimeout(() => {
    try { const [c, a] = as(`${pg}/pg_ctl`, ["-D", data, "-m", "immediate", "stop"]); execFileSync(c, a, { stdio: "ignore", cwd: "/" }); } catch { /* già fermo */ }
    rmSync(dir, { recursive: true, force: true }); process.exit(code);
  }, 500);
}
process.on("SIGINT", () => stop()); process.on("SIGTERM", () => stop());

const url = (user) => `postgres://${user}:postgres@127.0.0.1:${PORT.db}/postgres`;
const sql = (args) => execFileSync(`${pg}/psql`, [url("postgres"), "-qAt", "-v", "ON_ERROR_STOP=1", ...args], { stdio: ["ignore", "pipe", "inherit"] });
const until = async (what, f) => {
  for (let i = 0; i < 150; i++) { try { if (await f()) return; } catch { /* non ancora */ } await new Promise((r) => setTimeout(r, 200)); }
  console.error(`${what} non risponde`); stop(1); throw new Error(what);
};
const alive = (u) => fetch(u).then((r) => r.status < 500);

{ const [c, a] = as(`${pg}/initdb`, ["-D", data, "-U", "postgres", "-E", "UTF8", "--locale=C.UTF-8", "-A", "trust"]); execFileSync(c, a, { stdio: "ignore", cwd: "/" }); }
{ const [c, a] = as(`${pg}/postgres`, ["-D", data, "-p", String(PORT.db), "-h", "127.0.0.1", "-k", dir, "-c", "fsync=off", "-c", "full_page_writes=off"]); run("postgres", c, a); }
await until("Postgres", () => (sql(["-c", "select 1"]), true));
sql(["-f", path.join(root, "e2e/stack/base.sql")]);

const authEnv = {
  GOTRUE_API_HOST: "127.0.0.1", PORT: String(PORT.auth), API_EXTERNAL_URL: `http://127.0.0.1:${PORT.api}/auth/v1`,
  GOTRUE_DB_DRIVER: "postgres", DATABASE_URL: `${url("supabase_auth_admin")}?search_path=auth`, GOTRUE_DB_MIGRATIONS_PATH: path.join(bin, "migrations"),
  GOTRUE_SITE_URL: "http://localhost:5173", GOTRUE_JWT_SECRET: secret, GOTRUE_JWT_EXP: "3600", GOTRUE_JWT_AUD: "authenticated",
  GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated", GOTRUE_JWT_ADMIN_ROLES: "service_role",
  GOTRUE_DISABLE_SIGNUP: "true", GOTRUE_EXTERNAL_EMAIL_ENABLED: "true", GOTRUE_MAILER_AUTOCONFIRM: "false", GOTRUE_PASSWORD_MIN_LENGTH: "12",
  GOTRUE_MFA_TOTP_ENROLL_ENABLED: "true", GOTRUE_MFA_TOTP_VERIFY_ENABLED: "true", GOTRUE_RATE_LIMIT_TOKEN_REFRESH: "10000", GOTRUE_RATE_LIMIT_VERIFY: "10000",
};
execFileSync(path.join(bin, "auth"), ["migrate"], { env: { PATH: process.env.PATH, ...authEnv }, stdio: ["ignore", "ignore", "inherit"], cwd: bin });
for (const f of readdirSync(path.join(root, "supabase/migrations")).sort()) sql(["-1", "-f", path.join(root, "supabase/migrations", f)]);
run("auth", path.join(bin, "auth"), ["serve"], authEnv, bin);

const conf = path.join(dir, "postgrest.conf");
writeFileSync(conf, `db-uri = "${url("authenticator")}"\ndb-schemas = "public"\ndb-anon-role = "anon"\ndb-extra-search-path = "public, extensions"\njwt-secret = "${secret}"\ndb-max-rows = 1000\nserver-host = "127.0.0.1"\nserver-port = ${PORT.rest}\n`);
run("postgrest", path.join(bin, "postgrest"), [conf]);

for (const f of ["admin-users", "contact"]) {
  run(f, path.join(bin, "deno"), ["run", "--allow-net", "--allow-env", "--no-lock", "--node-modules-dir=none", path.join(root, "supabase/functions", f, "index.ts")], {
    DENO_DIR: process.env.DENO_DIR ?? path.join(tmpdir(), "staffetta-deno"), DENO_NO_UPDATE_CHECK: "1", DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${PORT[f]}`,
    SUPABASE_URL: `http://127.0.0.1:${PORT.api}`, SUPABASE_SERVICE_ROLE_KEY: SERVICE, SUPABASE_ANON_KEY: ANON, ORIGINI_DI_PROVA: "http://localhost:5173",
  });
}

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, apikey, content-type, x-client-info, prefer, range, content-profile, accept-profile, x-supabase-api-version, x-retry-count", "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,HEAD,OPTIONS", "access-control-expose-headers": "*" };
http.createServer((req, res) => {
  const m = /^\/(auth|rest|functions)\/v1(\/.*)?$/.exec(req.url.split("?")[0]);
  const q = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  if (!m) { res.writeHead(404).end(); return; }
  const fn = m[1] === "functions" ? (m[2] ?? "").slice(1).split("/")[0] : null;
  if (req.method === "OPTIONS" && !fn) { res.writeHead(204, cors).end(); return; }
  const port = fn ? PORT[fn] : PORT[m[1]];
  if (!port) { res.writeHead(404).end(); return; }
  const headers = { ...req.headers };
  if (!headers.authorization && headers.apikey) headers.authorization = `Bearer ${headers.apikey}`;
  const up = http.request({ host: "127.0.0.1", port, method: req.method, path: (fn ? "/" : m[2] ?? "/") + q, headers }, (r) => {
    const h = { ...r.headers };
    if (!fn) { for (const k of Object.keys(h)) if (k.startsWith("access-control-")) delete h[k]; Object.assign(h, cors); }
    res.writeHead(r.statusCode, h); r.pipe(res);
  });
  up.on("error", () => { if (!res.headersSent) res.writeHead(502, cors); res.end(); });
  req.pipe(up);
}).listen(PORT.api, "127.0.0.1");

await until("Auth", () => alive(`http://127.0.0.1:${PORT.auth}/health`));
await until("PostgREST", () => alive(`http://127.0.0.1:${PORT.rest}/`));
for (const f of ["admin-users", "contact"]) await until(f, () => fetch(`http://127.0.0.1:${PORT[f]}/`, { method: "OPTIONS" }).then(() => true));
writeFileSync(path.join(root, "e2e/.stack.json"), JSON.stringify({ url: `http://127.0.0.1:${PORT.api}`, anon: ANON, service: SERVICE, db: url("postgres") }));
console.log("Stack pronto");
