import { HashRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { SessionProvider, useSession } from "./session";
import { Loading } from "./components/ui";
import LoginPage from "./pages/LoginPage";
import HomePage from "./pages/HomePage";
import TeamPage from "./pages/TeamPage";
import PlanEditorPage from "./pages/PlanEditorPage";
import SharedPage from "./pages/SharedPage";
import InvitePage from "./pages/InvitePage";
import AccountPage from "./pages/AccountPage";
import type { ReactNode } from "react";

function Shell({ children }: { children: ReactNode }) {
  const { session } = useSession();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-[#0b0d10]/95">
        <div className="mx-auto flex h-12 max-w-6xl items-center justify-between px-4 pt-[env(safe-area-inset-top)]">
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <img src="./icon.svg" alt="" className="h-6 w-6" />
            Staffetta
          </Link>
          {session && <Link to="/account" className="text-sm muted hover:text-zinc-900 dark:hover:text-zinc-100">Account</Link>}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-4">{children}</main>
    </div>
  );
}

function Private({ children }: { children: ReactNode }) {
  const { session, ready } = useSession();
  const loc = useLocation();
  if (!ready) return <Loading />;
  if (!session) return <Navigate to={`/accedi?dopo=${encodeURIComponent(loc.pathname)}`} replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <SessionProvider>
      <HashRouter>
        <Shell>
          <Routes>
            <Route path="/accedi" element={<LoginPage />} />
            <Route path="/s/:token" element={<SharedPage />} />
            <Route path="/invito/:token" element={<InvitePage />} />
            <Route path="/" element={<Private><HomePage /></Private>} />
            <Route path="/team/:teamId" element={<Private><TeamPage /></Private>} />
            <Route path="/team/:teamId/piano/:planId" element={<Private><PlanEditorPage /></Private>} />
            <Route path="/account" element={<Private><AccountPage /></Private>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Shell>
      </HashRouter>
    </SessionProvider>
  );
}
