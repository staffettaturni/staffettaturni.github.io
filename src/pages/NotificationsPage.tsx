import { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { listNotifications, markNotificationsRead } from "@/data/api";
import { Empty, ErrorText, Loading } from "@/components/ui";

const when = (iso: string) => new Date(iso).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function NotificationsPage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["notifications"], queryFn: listNotifications });
  const read = useMutation({ mutationFn: (ids?: string[]) => markNotificationsRead(ids), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  const unread = (q.data ?? []).filter((n) => !n.read_at);
  // le notifiche si segnano lette quando si chiude la pagina, così restano evidenziate mentre si leggono
  const some = useRef(false);
  useEffect(() => { some.current = unread.length > 0; });
  useEffect(() => () => { if (some.current) markNotificationsRead().then(() => qc.invalidateQueries({ queryKey: ["notifications"] })).catch(() => undefined); }, [qc]);
  if (q.isLoading) return <Loading />;
  return (
    <div className="max-w-2xl">
      <button type="button" onClick={() => nav(-1)} className="mb-2 inline-flex items-center gap-1 text-sm muted hover:text-ink"><ChevronLeft size={16} /> Indietro</button>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h1 className="h1">Notifiche</h1>
        {unread.length > 0 && <button className="btn" onClick={() => read.mutate(undefined)}>Segna tutte come lette</button>}
      </div>
      <ErrorText error={q.error ?? read.error} />
      {(q.data ?? []).length === 0 ? <Empty>Nessuna notifica. Qui arrivano le richieste del tuo team e gli aggiornamenti dei piani.</Empty> : (
        <ul className="list">
          {q.data!.map((n) => {
            const inner = (
              <>
                <span className="flex items-start justify-between gap-3">
                  <span className={clsx("block text-sm", !n.read_at ? "font-semibold" : "font-medium")}>{!n.read_at && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-signal align-middle" />}{n.title}</span>
                  <span className="shrink-0 text-xs muted tnum">{when(n.created_at)}</span>
                </span>
                <span className="mt-0.5 block text-sm muted">{n.body}</span>
              </>
            );
            return <li key={n.id}>{n.link ? <Link to={n.link} className="block px-3 py-3 hover:bg-ink/[0.04]">{inner}</Link> : <div className="px-3 py-3">{inner}</div>}</li>;
          })}
        </ul>
      )}
    </div>
  );
}
