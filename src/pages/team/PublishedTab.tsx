import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Team } from "@/types";
import { listVersions } from "@/data/api";
import { dayShort, parseDay } from "@/lib/dates";
import { PublishedView } from "@/components/PublishedView";
import { Empty, ErrorText, Loading } from "@/components/ui";

export default function PublishedTab({ team }: { team: Team }) {
  const versions = useQuery({ queryKey: ["versions", team.id], queryFn: () => listVersions(team.id) });
  const [planId, setPlanId] = useState<string | null>(null);
  if (versions.isLoading) return <Loading />;
  const all = versions.data ?? [];
  const latest = all.filter((v, i) => all.findIndex((x) => x.plan_id === v.plan_id) === i)
    .sort((a, b) => b.snapshot.plan.start_date.localeCompare(a.snapshot.plan.start_date));

  if (planId) {
    const mine = all.filter((v) => v.plan_id === planId);
    const v = mine[0];
    return (
      <div>
        <button className="mb-3 inline-flex items-center gap-1 text-sm muted hover:text-zinc-900 dark:hover:text-zinc-100" onClick={() => setPlanId(null)}><ChevronLeft size={16} /> Piani pubblicati</button>
        <h2 className="text-lg font-semibold">{v.snapshot.plan.name}</h2>
        <p className="mb-4 text-xs muted">Versione {v.version}, pubblicata il {new Date(v.published_at).toLocaleString("it-IT", { dateStyle: "medium", timeStyle: "short" })}</p>
        <PublishedView snap={v.snapshot} previous={mine[1]?.snapshot} me={team.person_id} />
      </div>
    );
  }
  return (
    <div>
      <ErrorText error={versions.error} />
      {latest.length === 0 ? <Empty>Ancora nessun piano pubblicato.</Empty> : (
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {latest.map((v) => (
            <li key={v.plan_id}>
              <button className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900" onClick={() => setPlanId(v.plan_id)}>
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
