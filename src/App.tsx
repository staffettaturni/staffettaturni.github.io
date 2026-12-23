import { HashRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { auth } from "./data/api";
import { SessionProvider, useSession } from "./session";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Loading } from "./components/ui";
import { Wordmark } from "./components/Brand";
import LoginPage from "./pages/LoginPage";
import NewTeamPage from "@/pages/NewTeamPage";
import HomePage from "./pages/HomePage";
import TeamPage from "./pages/TeamPage";
import PlanEditorPage from "./pages/PlanEditorPage";
import AdminPage from "./pages/AdminPage";
import { BlockedPage, ChangePasswordPage, OfflinePage, MfaSetupPage, MfaVerifyPage } from "./pages/SecurityPages";
import AccountPage from "./pages/AccountPage";
import NotificationsPage from "./pages/NotificationsPage";
import { NotificationBell } from "./components/NotificationBell";
import LandingPage from "./landing/LandingPage";
import type { ReactNode } from "react";

function Shell({ children }: { children: ReactNode }) {
  const { gate, profile } = useSession();
  const session = gate === "ok";
  const loc = useLocation();
  const tab = (to: string, label: string, active: boolean) => (
    <Link to={to} className={`flex flex-1 flex-col items-center justify-center gap-1 py-2 text-[12px] font-medium ${active ? "text-ink" : "text-sub"}`}>
      <span className={`h-[3px] w-6 rounded-full ${active ? "bg-signal" : "bg-transparent"}`} />
      {label}
    </Link>
  );
  const onAccount = loc.pathname.startsWith("/account");
  const onAdmin = loc.pathname.startsWith("/admin");
  const sa = !!profile?.is_superadmin;
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 pt-[env(safe-area-inset-top)]">
          <Link to="/" aria-label="Staffetta, inizio"><Wordmark /></Link>
          {session && (
            <nav className="hidden items-center gap-6 text-sm sm:flex">
              <Link to="/" className={!onAccount && !onAdmin ? "font-semibold text-ink" : "text-sub hover:text-ink"}>Turni e team</Link>
              {sa && <Link to="/admin" className={onAdmin ? "font-semibold text-ink" : "text-sub hover:text-ink"}>Utenti</Link>}
              <Link to="/account" className={onAccount ? "font-semibold text-ink" : "text-sub hover:text-ink"}>Account</Link>
              <NotificationBell />
            </nav>
          )}
          {session && <div className="sm:hidden"><NotificationBell /></div>}
        </div>
      </header>
      <main className={`mx-auto max-w-6xl px-4 pt-6 ${session ? "pb-28 sm:pb-16" : "pb-16"}`}><ErrorBoundary key={loc.pathname}>{children}</ErrorBoundary></main>
      {session && (
        <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
          {tab("/", "Turni e team", !onAccount && !onAdmin)}
          {sa && tab("/admin", "Utenti", onAdmin)}
          {tab("/account", "Account", onAccount)}
        </nav>
      )}
    </div>
  );
}

const NEXT = "staffetta-next";

// Chi non ha fatto l'accesso non vede mai una pagina interna, nemmeno il modulo di accesso: torna alla vetrina.
// Si ricorda solo il percorso (niente dati), così dopo l'accesso si arriva dove si voleva andare.
function Private({ children }: { children: ReactNode }) {
  const { gate } = useSession();
  const loc = useLocation();
  switch (gate) {
    case "loading": return <Loading />;
    case "out":
      try { if (auth.left) sessionStorage.removeItem(NEXT); else sessionStorage.setItem(NEXT, loc.pathname + loc.search); } catch { /* niente */ }
      return <Navigate to="/" replace />;
    case "offline": return <OfflinePage />;
    case "no-profile": return <BlockedPage disabled={false} />;
    case "disabled": return <BlockedPage disabled />;
    case "mfa-setup": return <MfaSetupPage />;
    case "mfa-verify": return <MfaVerifyPage />;
    case "password": return <ChangePasswordPage />;
    default: return <>{children}</>;
  }
}

function SignIn() {
  const { gate } = useSession();
  if (gate === "loading") return <Loading />;
  if (gate === "offline") return <OfflinePage />;
  if (gate === "out") return <LoginPage />;
  auth.left = false;
  let next = "/";
  try { next = sessionStorage.getItem(NEXT) || "/"; sessionStorage.removeItem(NEXT); } catch { /* niente */ }
  return <Navigate to={next.startsWith("/") && !next.startsWith("//") ? next : "/"} replace />;
}

// Senza accesso la radice è la vetrina; con l'accesso sono i propri turni.
function Root() {
  const { gate } = useSession();
  if (gate === "loading") return <Loading />;
  if (gate === "out") return <LandingPage />;
  return <Shell><Private><HomePage /></Private></Shell>;
}

export default function App() {
  return (
    <SessionProvider>
      <HashRouter>
        <Routes>
          <Route path="/" element={<Root />} />
          <Route element={<Shell><Outlet /></Shell>}>
            <Route path="/accedi" element={<SignIn />} />
            <Route path="/nuovo/:modello?" element={<Private><NewTeamPage /></Private>} />
            <Route path="/team/:teamId" element={<Private><TeamPage /></Private>} />
            <Route path="/team/:teamId/piano/:planId" element={<Private><PlanEditorPage /></Private>} />
            <Route path="/notifiche" element={<Private><NotificationsPage /></Private>} />
            <Route path="/account" element={<Private><AccountPage /></Private>} />
            <Route path="/admin" element={<Private><AdminPage /></Private>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </SessionProvider>
  );
}
