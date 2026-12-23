import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { auth, type Profile, type Session } from "@/data/api";

export type Gate = "loading" | "offline" | "out" | "no-profile" | "disabled" | "mfa-setup" | "mfa-verify" | "password" | "ok";

interface Ctx {
  session: Session | null;
  profile: Profile | null;
  gate: Gate;
  refresh: () => Promise<void>;
}

const C = createContext<Ctx>({ session: null, profile: null, gate: "loading", refresh: async () => undefined });

/**
 * Ordine dei controlli dopo la password: profilo attivo, poi (per chi
 * pianifica) Authenticator da configurare o da verificare, poi password
 * provvisoria da cambiare.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [gate, setGate] = useState<Gate>("loading");

  const qc = useQueryClient();
  const user = useRef<string | null>(null);
  const turn = useRef(0); // conta le verifiche: se ne parte una nuova, la vecchia non scrive più niente

  const refresh = useCallback(async () => {
    const n = ++turn.current;
    const set = (g: Gate, s: Session | null, p: Profile | null) => {
      if (n !== turn.current) return;
      const id = s?.user.id ?? null;
      // i dati scaricati da un utente non devono comparire a quello dopo
      if (user.current !== id) { qc.clear(); user.current = id; }
      setSession(s); setProfile(p); setGate(g);
    };
    try {
      const s = await auth.session();
      if (!s) return set("out", null, null);
      const p = await auth.profile();
      if (!p) return set("no-profile", s, null);
      if (p.disabled) return set("disabled", s, p);
      if (p.needs_mfa) {
        const a = await auth.aal();
        if (a.next !== "aal2") return set("mfa-setup", s, p);
        if (a.current !== "aal2") return set("mfa-verify", s, p);
      }
      set(p.must_change_password ? "password" : "ok", s, p);
    } catch {
      // rete assente: chi è già dentro resta dov'è (i dati li protegge il database), chi sta aprendo l'app può riprovare
      if (n === turn.current) setGate((g) => (g === "loading" || g === "out" ? "offline" : g));
    }
  }, [qc]);

  // il primo avviso arriva subito, con la sessione salvata
  useEffect(() => auth.onChange(() => { void refresh(); }), [refresh]);

  // Un accesso disabilitato deve uscire subito anche se la pagina è già aperta.
  useEffect(() => {
    if (gate !== "ok" && gate !== "offline") return;
    const again = () => { void refresh(); };
    const t = setInterval(again, gate === "ok" ? 60_000 : 10_000);
    window.addEventListener("focus", again);
    window.addEventListener("online", again);
    return () => { clearInterval(t); window.removeEventListener("focus", again); window.removeEventListener("online", again); };
  }, [gate, refresh]);

  return <C.Provider value={{ session, profile, gate, refresh }}>{children}</C.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useSession = () => useContext(C);
