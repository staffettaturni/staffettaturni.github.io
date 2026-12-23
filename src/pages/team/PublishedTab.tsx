import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Team } from "@/types";
import { lastVersions, latestVersions } from "@/data/api";
import { dayShort, parseDay } from "@/lib/dates";
import { PublishedView } from "@/components/PublishedView";
import { Empty, ErrorText, Loading } from "@/components/ui";

export default function PublishedTab({ team }: { team: Team }) {
  const versions = useQuery({ queryKey: ["versions", team.id], queryFn: () => latestVersions([team.id]) });
  const [planId, setPlanId] = useState<string | null>(null);
  const one = useQuery({ queryKey: ["versions", team.id, planId], queryFn: () => lastVersions(planId!), enabled: !!planId });
  if (versions.isLoading) return <Loading />;
  const latest = [...(versions.data ?? [])].sort((a, b) => b.snapshot.plan.start_date.localeCompare(a.snapshot.plan.start_date));

  if (planId) {
    const v = one.data?.[0];
    return (
      <div>
        <button className="mb-3 inline-flex items-center gap-1 text-sm muted hover:text-ink" onClick={() => setPlanId(null)}><ChevronLeft size={16} /> Piani pubblicati</button>
        <ErrorText error={one.error} />
        {!v ? (one.isLoading && <Loading />) : <>
          <h2 className="text-lg font-semibold">{v.snapshot.plan.name}</h2>
          <p className="mb-4 text-xs muted">Versione {v.version}, pubblicata il {new Date(v.published_at).toLocaleString("it-IT", { dateStyle: "medium", timeStyle: "short" })}</p>
          <PublishedView key={v.id} snap={v.snapshot} previous={one.data?.[1]?.snapshot} me={team.person_id} />
        </>}
      </div>
    );
  }
  return (
    <div>
      <ErrorText error={versions.error} />
      {latest.length === 0 ? <Empty>Ancora nessun piano pubblicato.</Empty> : (
        <ul className="list">
          {latest.map((v) => (
            <li key={v.plan_id}>
              <button className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left hover:bg-ink/[0.04]" onClick={() => setPlanId(v.plan_id)}>
                <span>
                  <span className="block font-medium">{v.snapshot.plan.name}</span>
                  <span className="block text-xs muted tnum">{dayShort(v.snapshot.plan.start_date)} - {dayShort(v.snapshot.plan.end_date)} {parseDay(v.snapshot.plan.end_date).getUTCFullYear()}</span>
                </span>
                <span className="flex items-center gap-2 text-xs muted">versione {v.version} <ChevronRight size={16} /></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
