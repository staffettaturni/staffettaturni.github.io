import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { answerInvite, myInvites } from "@/data/api";
import { dayShort } from "@/lib/dates";
import { ErrorText } from "@/components/ui";

/** Inviti ricevuti: si entra in un team solo accettando. */
export function Invites() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-invites"], queryFn: myInvites });
  const answer = useMutation({
    mutationFn: ({ id, ok }: { id: string; ok: boolean }) => answerInvite(id, ok),
    onSettled: () => { for (const k of ["my-invites", "teams", "latest"]) qc.invalidateQueries({ queryKey: [k] }); },
  });
  if (!q.data?.length && !q.error && !answer.error) return null;
  return (
    <section className="mb-8">
      <h2 className="h1 mb-3">Inviti</h2>
      <ErrorText error={q.error ?? answer.error} />
      <ul className="list">
        {(q.data ?? []).map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3">
            <span className="min-w-0 flex-1 basis-56">
              <span className="block font-medium">{i.team_name}</span>
              <span className="block text-xs muted">{i.invited_by ? `${i.invited_by} ti invita` : "Ti invitano"} come {i.role === "planner" ? "planner" : "membro"}{i.person ? `, nei piani sei ${i.person}` : ""} · vale fino al {dayShort(i.expires_at.slice(0, 10))}</span>
              {i.role === "planner" && <span className="block text-xs muted">Chi è planner deve usare l'app Authenticator.</span>}
            </span>
            <button className="btn" disabled={answer.isPending} onClick={() => answer.mutate({ id: i.id, ok: false })}>Rifiuta</button>
            <button className="btn btn-primary" disabled={answer.isPending} onClick={() => answer.mutate({ id: i.id, ok: true })}>Accetta</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
