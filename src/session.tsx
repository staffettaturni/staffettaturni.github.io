import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { auth, type Session } from "@/data/api";

const Ctx = createContext<{ session: Session | null; ready: boolean }>({ session: null, ready: false });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    auth.fromLinkInUrl().catch(() => false).then(() => auth.session()).then((s) => { setSession(s); setReady(true); });
    return auth.onChange((s) => setSession(s));
  }, []);
  return <Ctx.Provider value={{ session, ready }}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useSession = () => useContext(Ctx);
