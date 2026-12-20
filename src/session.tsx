import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { auth, type Profile, type Session } from "@/data/api";

export type Gate = "loading" | "out" | "no-profile" | "disabled" | "mfa-setup" | "mfa-verify" | "password" | "ok";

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

  const evaluate = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) { setProfile(null); setGate("out"); return; }
    try {
      const p = await auth.profile();
      setProfile(p);
      if (!p) return setGate("no-profile");
      if (p.disabled) return setGate("disabled");
      if (p.needs_mfa) {
        const a = await auth.aal();
        if (a.next !== "aal2") return setGate("mfa-setup");
        if (a.current !== "aal2") return setGate("mfa-verify");
      }
      setGate(p.must_change_password ? "password" : "ok");
    } catch {
      setGate("out");
    }
  }, []);

  useEffect(() => {
    auth.session().then(evaluate);
    return auth.onChange((s) => { void evaluate(s); });
  }, [evaluate]);

  // Un accesso disabilitato deve uscire subito anche se la pagina è già aperta.
  useEffect(() => {
    if (gate !== "ok") return;
    const again = () => { void auth.session().then(evaluate); };
    const t = setInterval(again, 60_000);
    window.addEventListener("focus", again);
    return () => { clearInterval(t); window.removeEventListener("focus", again); };
  }, [gate, evaluate]);

  const refresh = useCallback(async () => { await evaluate(await auth.session()); }, [evaluate]);
  return <C.Provider value={{ session, profile, gate, refresh }}>{children}</C.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useSession = () => useContext(C);
