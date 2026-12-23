// Prima di pubblicare: il database del sito ha tutte le funzioni che il sito usa? Se manca una migrazione ci si ferma qui.
// Domande da anonimo, con la chiave pubblica: il database risponde «permesso negato» se la funzione c'è, «non trovata» se manca.
import { readFileSync } from "node:fs";
const env = Object.fromEntries(readFileSync(process.argv[2] ?? ".env.production", "utf8").split("\n").filter((r) => /^\w+=/.test(r)).map((r) => [r.slice(0, r.indexOf("=")), r.slice(r.indexOf("=") + 1).trim()]));
const src = readFileSync("src/data/api.ts", "utf8");
const rpc = [...src.matchAll(/\.rpc\("(\w+)"(?:, \{([^}]*)\})?/g)].map((m) => [m[1], [...(m[2] ?? "").matchAll(/\b(p_\w+):/g)].map((x) => x[1])]);
if (rpc.length < 5) throw new Error("Elenco delle funzioni non letto: controllare questo script");
let manca = 0;
for (const [nome, args] of rpc) {
  const r = await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/rpc/${nome}`, { method: "POST", headers: { apikey: env.VITE_SUPABASE_KEY, "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(args.map((a) => [a, null]))) });
  const j = await r.json().catch(() => ({}));
  const c_e = r.status === 401 && j.code === "42501";
  console.log(`${c_e ? "✓" : "✗"} ${nome}${c_e ? "" : ` (${r.status} ${j.code ?? ""})`}`);
  if (!c_e) manca++;
}
if (manca) { console.error("Il database non è allineato a questo sito: prima si applicano le migrazioni (scripts/migra.sh)."); process.exit(1); }
