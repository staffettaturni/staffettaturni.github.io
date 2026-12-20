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
import RulesTab from "./team/RulesTab";

type Tab = "piani" | "pubblicati" | "persone" | "turni" | "servizi" | "regole" | "accessi";

export default function TeamPage() {
  const { teamId = "" } = useParams();
  const teams = useQuery({ queryKey: ["teams"], queryFn: listTeams });
  const team = teams.data?.find((t) => t.id === teamId);
  const planner = team?.role === "planner";
  const [tab, setTab] = useState<Tab | null>(null);
  const current: Tab = tab ?? (planner ? "piani" : "pubblicati");

  const hotel = team?.category === "hotel_ristoranti";
  if (teams.isLoading) return <Loading />;
  if (!team) return <p className="text-sm muted">Team non trovato. <Link className="underline" to="/">Torna all'inizio</Link></p>;

  return (
    <div>
      <Link to="/" className="mb-2 inline-flex items-center gap-1 text-sm muted hover:text-ink"><ChevronLeft size={16} /> Team</Link>
      <h1 className="h1 mb-3">{team.name}</h1>
      <Tabs<Tab> value={current} onChange={setTab} items={planner ? [
        { value: "piani", label: "Piani" },
        { value: "persone", label: "Persone" },
        { value: "turni", label: hotel ? "Servizi" : "Turni" },
        { value: "servizi", label: hotel ? "Ristoranti" : "Reparti" },
        { value: "regole", label: "Regole" },
        { value: "accessi", label: "Account" },
        { value: "pubblicati", label: "Pubblicati" },
      ] : [{ value: "pubblicati", label: "Piani pubblicati" }]} />
      {current === "piani" && <PlansTab team={team} />}
      {current === "persone" && <PeopleTab team={team} />}
      {current === "turni" && <ShiftTypesTab team={team} />}
      {current === "servizi" && <ServicesTab team={team} />}
      {current === "regole" && <RulesTab team={team} />}
      {current === "accessi" && <MembersTab team={team} />}
      {current === "pubblicati" && <PublishedTab team={team} />}
    </div>
  );
}
