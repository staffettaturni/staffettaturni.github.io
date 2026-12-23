// Modulo della pagina pubblica: salva la richiesta e, se configurata, la inoltra per mail
// dalla casella Gmail del servizio. Segreti della funzione (mai nel repository):
// GMAIL_USER (mittente), GMAIL_APP_PASSWORD, CONTACT_TO (se vuoto arriva al mittente).
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.10.1";

const ORIGINS = ["https://staffettaturni.github.io", ...(Deno.env.get("ORIGINI_DI_PROVA")?.split(",") ?? [])];
const EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const h = {
    "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ error: "Richiesta non valida." }, 400);
    if (body.website) return reply({ ok: true }); // campo trappola: lo compilano solo i robot
    if (typeof body.email !== "string" || typeof body.message !== "string") return reply({ error: "Richiesta non valida." }, 400);
    const email = body.email.trim().toLowerCase();
    const message = body.message.trim();
    if (!EMAIL.test(email) || email.length > 254) return reply({ error: "Controlla l'indirizzo mail." }, 400);
    if (message.length < 5 || message.length > 2000) return reply({ error: "Scrivi il messaggio (da 5 a 2000 caratteri)." }, 400);

    // freno agli abusi: 3 richieste l'ora per indirizzo, 30 l'ora in tutto
    const since = new Date(Date.now() - 3600_000).toISOString();
    const mine = await db.from("contact_requests").select("id", { count: "exact", head: true }).eq("email", email).gte("created_at", since);
    const all = await db.from("contact_requests").select("id", { count: "exact", head: true }).gte("created_at", since);
    // e 5 l'ora per origine (si salva solo un'impronta dell'indirizzo, non l'indirizzo)
    const ip = (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
    const ipHash = ip ? hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`staffetta|${ip}`))).slice(0, 32) : null;
    const byIp = ipHash ? await db.from("contact_requests").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since) : { count: 0 };
    if ((mine.count ?? 0) >= 3 || (byIp.count ?? 0) >= 5 || (all.count ?? 0) >= 30) return reply({ error: "Troppe richieste, riprova più tardi." }, 429);

    const { data, error } = await db.from("contact_requests").insert({ email, message, ip_hash: ipHash }).select("id").single();
    if (error) throw new Error(error.message);

    const user = Deno.env.get("GMAIL_USER"), pass = Deno.env.get("GMAIL_APP_PASSWORD")?.replace(/\s/g, "");
    if (user && pass) {
      try {
        // porta 465: le funzioni di Supabase non possono usare 25 e 587
        const smtp = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass }, connectionTimeout: 8000, socketTimeout: 8000 });
        await smtp.sendMail({
          from: { name: "Staffetta", address: user }, to: Deno.env.get("CONTACT_TO") || user, replyTo: email,
          subject: "Staffetta: richiesta dal sito", text: `Da: ${email}\n\n${message}`,
        });
        await db.from("contact_requests").update({ mailed_at: new Date().toISOString() }).eq("id", data.id);
      } catch (e) {
        console.error("mail non inviata", (e as { code?: string }).code ?? "errore");
      }
    }
    return reply({ ok: true });
  } catch (e) {
    console.error(e);
    return reply({ error: "Invio non riuscito, riprova." }, 500);
  }
});
