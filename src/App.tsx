import { HashRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { SessionProvider, useSession } from "./session";
import { Loading } from "./components/ui";
import { Wordmark } from "./components/Brand";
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
  const loc = useLocation();
  const tab = (to: string, label: string, active: boolean) => (
    <Link to={to} className={`flex flex-1 flex-col items-center justify-center gap-1 py-2 text-[12px] font-medium ${active ? "text-ink" : "text-sub"}`}>
      <span className={`h-[3px] w-6 rounded-full ${active ? "bg-signal" : "bg-transparent"}`} />
      {label}
    </Link>
  );
  const onAccount = loc.pathname.startsWith("/account");
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 pt-[env(safe-area-inset-top)]">
          <Link to="/" aria-label="Staffetta, inizio"><Wordmark /></Link>
          {session && (
            <nav className="hidden gap-6 text-sm sm:flex">
              <Link to="/" className={!onAccount ? "font-semibold text-ink" : "text-sub hover:text-ink"}>Turni e team</Link>
              <Link to="/account" className={onAccount ? "font-semibold text-ink" : "text-sub hover:text-ink"}>Account</Link>
            </nav>
          )}
        </div>
      </header>
      <main className={`mx-auto max-w-6xl px-4 pt-6 ${session ? "pb-28 sm:pb-16" : "pb-16"}`}>{children}</main>
      {session && (
        <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
          {tab("/", "Turni e team", !onAccount)}
          {tab("/account", "Account", onAccount)}
        </nav>
      )}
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
