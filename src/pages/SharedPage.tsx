import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getSharedPlan } from "@/data/api";
import { dayShort } from "@/lib/dates";
import { PublishedView } from "@/components/PublishedView";
import { ErrorText, Loading } from "@/components/ui";

export default function SharedPage() {
  const { token = "" } = useParams();
  const q = useQuery({ queryKey: ["shared", token], queryFn: () => getSharedPlan(token) });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorText error={q.error} />;
  const snap = q.data;
  if (!snap) return (
    <div className="mx-auto mt-10 max-w-md text-center">
      <h1 className="h1">Link non valido</h1>
      <p className="mt-2 text-sm muted">Il link è stato disattivato, il piano è stato archiviato o non è ancora pubblicato, oppure il tuo account non fa parte di questo team. Chiedi a chi organizza i turni.</p>
    </div>
  );
  return (
    <div>
      <p className="text-sm muted">{snap.team.name}</p>
      <h1 className="h1">{snap.plan.name}</h1>
      <p className="mb-4 text-xs muted tnum">{dayShort(snap.plan.start_date)} - {dayShort(snap.plan.end_date)} · versione {snap.plan.version}</p>
      <PublishedView snap={snap} />
    </div>
  );
}
