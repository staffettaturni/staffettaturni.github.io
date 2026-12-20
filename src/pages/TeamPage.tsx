import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { listTeams } from "@/data/api";
import { Loading, Tabs } from "@/components/ui";
import PlansTab from "./team/PlansTab";
import PeopleTab from "./team/PeopleTab";
import ShiftTypesTab from "./team/ShiftTypesTab";
import ServicesTab from "./team/ServicesTab";
import MembersTab from "./team/MembersTab";
import PublishedTab from "./team/PublishedTab";

type Tab = "piani" | "pubblicati" | "persone" | "turni" | "servizi" | "accessi";

export default function TeamPage() {
  const { teamId = "" } = useParams();
  const teams = useQuery({ queryKey: ["teams"], queryFn: listTeams });
  const team = teams.data?.find((t) => t.id === teamId);
  const planner = team?.role === "planner";
  const [tab, setTab] = useState<Tab | null>(null);
  const current: Tab = tab ?? (planner ? "piani" : "pubblicati");

  if (teams.isLoading) return <Loading />;
  if (!team) return <p className="text-sm muted">Team non trovato. <Link className="underline" to="/">Torna all'inizio</Link></p>;

  return (
    <div>
      <Link to="/" className="mb-2 inline-flex items-center gap-1 text-sm muted hover:text-zinc-900 dark:hover:text-zinc-100"><ChevronLeft size={16} /> Team</Link>
      <h1 className="h1 mb-3">{team.name}</h1>
      <Tabs<Tab> value={current} onChange={setTab} items={planner ? [
        { value: "piani", label: "Piani" },
        { value: "persone", label: "Persone" },
        { value: "turni", label: "Turni" },
        { value: "servizi", label: "Servizi" },
        { value: "accessi", label: "Accessi" },
        { value: "pubblicati", label: "Pubblicati" },
      ] : [{ value: "pubblicati", label: "Piani pubblicati" }]} />
      {current === "piani" && <PlansTab team={team} />}
      {current === "persone" && <PeopleTab team={team} />}
      {current === "turni" && <ShiftTypesTab team={team} />}
      {current === "servizi" && <ServicesTab team={team} />}
      {current === "accessi" && <MembersTab team={team} />}
      {current === "pubblicati" && <PublishedTab team={team} />}
    </div>
  );
}
