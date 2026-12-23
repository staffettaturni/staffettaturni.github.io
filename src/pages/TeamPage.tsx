import { Link, useParams, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Pencil } from "lucide-react";
import { listTeams, renameTeam } from "@/data/api";
import { ErrorText, Field, Loading, Sheet, Tabs } from "@/components/ui";
import PlansTab from "./team/PlansTab";
import PeopleTab from "./team/PeopleTab";
import ShiftTypesTab from "./team/ShiftTypesTab";
import PublishedTab from "./team/PublishedTab";
import RulesTab from "./team/RulesTab";
import RequestsTab from "./team/RequestsTab";
import HistoryTab from "./team/HistoryTab";
import { listMemberRequests } from "@/data/api";

type Tab = "piani" | "pubblicati" | "richieste" | "storico" | "persone" | "turni" | "servizi" | "regole" | "accessi";

export default function TeamPage() {
  const { teamId = "" } = useParams();
  const teams = useQuery({ queryKey: ["teams"], queryFn: listTeams });
  const qc = useQueryClient();
  const [renaming, setRenaming] = useState<string | null>(null);
  const rename = useMutation({ mutationFn: (n: string) => renameTeam(teamId, n.trim()), onSuccess: () => { qc.invalidateQueries({ queryKey: ["teams"] }); setRenaming(null); } });
  const team = teams.data?.find((t) => t.id === teamId);
  const planner = team?.role === "planner";
  // la scheda aperta sta nell'indirizzo (?tab=…): così i link delle notifiche funzionano anche a pagina già aperta
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab") as Tab | null;
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  // le schede unite: i vecchi indirizzi (?tab=pubblicati, accessi, servizi) portano a quella nuova
  const OLD: Partial<Record<Tab, Tab>> = { pubblicati: "piani", accessi: "persone", servizi: "turni" };
  const pending = useQuery({ queryKey: ["member-requests", teamId], queryFn: () => listMemberRequests(teamId), enabled: !!team });
  const waiting = planner ? (pending.data ?? []).filter((r) => r.status === "in_attesa").length : 0;
  const hotel = team?.category === "hotel_ristoranti";
  const farm = team?.category === "farmacia";
  const tabs: { value: Tab; label: string }[] = planner ? [
    { value: "piani", label: "Piani" },
    { value: "persone", label: "Persone" },
    ...(farm ? [] : [{ value: "turni" as Tab, label: hotel ? "Servizi" : "Turni" }]),
    { value: "regole", label: "Regole" },
    { value: "richieste", label: waiting > 0 ? `Richieste (${waiting})` : "Richieste" },
    { value: "storico", label: "Storico" },
  ] : [
    { value: "pubblicati", label: "Piani pubblicati" },
    { value: "storico", label: "Storico" },
    { value: "richieste", label: "Le mie richieste" },
  ];
  // una scheda che non esiste, o che non spetta a questo ruolo, porta alla prima
  const asked = raw && planner ? (OLD[raw] ?? raw) : raw;
  const current: Tab = tabs.find((t) => t.value === asked)?.value ?? tabs[0].value;
  if (teams.isLoading) return <Loading />;
  if (teams.error) return <ErrorText error={teams.error} />;
  if (!team) return <p className="text-sm muted">Team non trovato. <Link className="underline" to="/">Torna all'inizio</Link></p>;

  return (
    <div>
      <Link to="/" className="mb-2 inline-flex items-center gap-1 text-sm muted hover:text-ink"><ChevronLeft size={16} /> Team</Link>
      <div className="mb-3 flex items-center gap-2">
        <h1 className="h1">{team.name}</h1>
        {planner && <button className="btn btn-ghost h-8 w-8 p-0" aria-label="Cambia il nome del team" title="Cambia il nome" onClick={() => setRenaming(team.name)}><Pencil size={15} /></button>}
      </div>
      <Sheet open={renaming !== null} onClose={() => setRenaming(null)} title="Nome del team"
        footer={<><button className="btn" onClick={() => setRenaming(null)}>Annulla</button>
          <button className="btn btn-primary" disabled={!renaming?.trim() || rename.isPending} onClick={() => rename.mutate(renaming!)}>Salva</button></>}>
        <Field label="Nome"><input className="input" value={renaming ?? ""} maxLength={80} autoFocus onChange={(e) => setRenaming(e.target.value)} /></Field>
        <ErrorText error={rename.error} />
      </Sheet>
      <Tabs<Tab> value={current} onChange={setTab} items={tabs} />
      {current === "piani" && <PlansTab team={team} />}
      {current === "persone" && <PeopleTab team={team} />}
      {current === "turni" && <ShiftTypesTab team={team} />}
      {current === "regole" && <RulesTab team={team} />}
      {current === "pubblicati" && <PublishedTab team={team} />}
      {current === "richieste" && <RequestsTab team={team} />}
      {current === "storico" && <HistoryTab team={team} />}
    </div>
  );
}
