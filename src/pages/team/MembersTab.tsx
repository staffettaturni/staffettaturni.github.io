import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, Plus } from "lucide-react";
import type { Team } from "@/types";
import { createInvite, listInvites, listMemberships, listPeople, removeMembership, revokeInvite, setMembershipRole } from "@/data/api";
import { useSession } from "@/session";
import { personName } from "@/lib/people";
import { appUrl, shareOrCopy } from "@/components/download";
import { Confirm, ErrorText, Field, Loading, Sheet } from "@/components/ui";
import { dayShort } from "@/lib/dates";

export default function MembersTab({ team }: { team: Team }) {
  const qc = useQueryClient();
  const { session } = useSession();
  const members = useQuery({ queryKey: ["members", team.id], queryFn: () => listMemberships(team.id) });
  const invites = useQuery({ queryKey: ["invites", team.id], queryFn: () => listInvites(team.id) });
  const people = useQuery({ queryKey: ["people", team.id], queryFn: () => listPeople(team.id) });
  const [open, setOpen] = useState(false);
  const [personId, setPersonId] = useState("");
  const [role, setRole] = useState("member");
  const [msg, setMsg] = useState("");
  const [drop, setDrop] = useState<string | null>(null);
  const names = new Map((people.data ?? []).map((p) => [p.id, personName(p)]));
  const refresh = () => { qc.invalidateQueries({ queryKey: ["members", team.id] }); qc.invalidateQueries({ queryKey: ["invites", team.id] }); };

  const invite = useMutation({
    mutationFn: () => createInvite(team.id, personId || null, role),
    onSuccess: async (token) => {
      refresh(); setOpen(false);
      const r = await shareOrCopy(`Invito a ${team.name} su Staffetta`, appUrl(`/invito/${token}`));
      setMsg(r === "copied" ? "Link d'invito copiato: incollalo dove vuoi (WhatsApp, mail)." : r === "shared" ? "" : `Link d'invito: ${appUrl(`/invito/${token}`)}`);
    },
  });
  const revoke = useMutation({ mutationFn: (id: string) => revokeInvite(id), onSuccess: refresh });
  const setRoleM = useMutation({ mutationFn: ({ id, r }: { id: string; r: string }) => setMembershipRole(id, r), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => removeMembership(id), onSuccess: () => { refresh(); setDrop(null); } });

  if (members.isLoading || invites.isLoading) return <Loading />;
  const linkedPeople = new Set((members.data ?? []).map((m) => m.person_id).filter(Boolean));
  const openInvites = (invites.data ?? []).filter((i) => !i.used_at && !i.revoked_at && new Date(i.expires_at) > new Date());

  return (
    <div className="space-y-6">
      <p className="text-sm muted">Chi ha un account vede i piani pubblicati e i propri turni. Per inviare il piano a tutti, anche senza account, basta il link di sola lettura del piano.</p>
      {msg && <p className="rounded-md border border-zinc-200 px-3 py-2 text-sm break-all dark:border-zinc-800">{msg}</p>}
      <ErrorText error={members.error ?? invites.error ?? invite.error ?? setRoleM.error} />
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="h2">Account nel team</h2>
          <button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={16} /> Invita</button>
        </div>
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {(members.data ?? []).map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-3 py-2.5">
              <span className="min-w-0 flex-1 truncate text-sm">
                {m.user_id === session?.user.id ? "Tu" : m.person_id ? names.get(m.person_id) ?? "Persona tolta" : "Account senza persona collegata"}
                {m.person_id && m.user_id === session?.user.id && <span className="muted"> · {names.get(m.person_id)}</span>}
              </span>
              <select className="input h-8 w-auto text-xs" value={m.role} disabled={m.user_id === session?.user.id}
                onChange={(e) => setRoleM.mutate({ id: m.id, r: e.target.value })}>
                <option value="member">Membro</option>
                <option value="planner">Planner</option>
              </select>
              {m.user_id !== session?.user.id && <button className="btn btn-ghost h-8 text-xs" onClick={() => setDrop(m.id)}>Togli</button>}
            </li>
          ))}
        </ul>
      </section>
      {openInvites.length > 0 && (
        <section>
          <h2 className="h2 mb-2">Inviti in attesa</h2>
          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {openInvites.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{i.person_id ? names.get(i.person_id) : "Invito generico"} · {i.role === "planner" ? "planner" : "membro"} <span className="muted">· scade il {dayShort(i.expires_at.slice(0, 10))}</span></span>
                <button className="btn btn-ghost h-8 text-xs" onClick={() => shareOrCopy(`Invito a ${team.name}`, appUrl(`/invito/${i.token}`)).then((r) => setMsg(r === "copied" ? "Link d'invito copiato." : ""))}><Link2 size={14} /> Link</button>
                <button className="btn btn-ghost h-8 text-xs" onClick={() => revoke.mutate(i.id)}>Annulla</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Invita nel team"
        footer={<><button className="btn" onClick={() => setOpen(false)}>Annulla</button><button className="btn btn-primary" disabled={invite.isPending} onClick={() => invite.mutate()}>Crea link d'invito</button></>}>
        <Field label="Per quale persona" hint="Chi accetta l'invito vede subito i turni di quella persona.">
          <select className="input" value={personId} onChange={(e) => setPersonId(e.target.value)}>
            <option value="">Nessuna in particolare</option>
            {(people.data ?? []).filter((p) => !p.user_id && !linkedPeople.has(p.id)).map((p) => <option key={p.id} value={p.id}>{personName(p)}</option>)}
          </select>
        </Field>
        <Field label="Ruolo">
          <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="member">Membro: vede i piani pubblicati</option>
            <option value="planner">Planner: crea e modifica i piani</option>
          </select>
        </Field>
        <p className="text-xs muted">Il link vale 30 giorni e si usa una volta sola.</p>
      </Sheet>
      <Confirm open={!!drop} onClose={() => setDrop(null)} title="Togliere l'accesso?" confirmLabel="Togli" danger
        text="Non vedrà più i piani del team. I turni restano." onConfirm={() => drop && remove.mutate(drop)} />
    </div>
  );
}
