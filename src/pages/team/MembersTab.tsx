import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Team } from "@/types";
import { adminCall, inviteAccount, listInvites, listMemberships, listPeople, listProfiles, removeMembership, setMembershipRole, withdrawInvite } from "@/data/api";
import { useSession } from "@/session";
import { personName } from "@/lib/people";
import { dayShort } from "@/lib/dates";
import { Credentials } from "@/components/Credentials";
import { Confirm, ErrorText, Field, Loading, Sheet } from "@/components/ui";

export default function MembersTab({ team }: { team: Team }) {
  const qc = useQueryClient();
  const { session } = useSession();
  const members = useQuery({ queryKey: ["members", team.id], queryFn: () => listMemberships(team.id) });
  const people = useQuery({ queryKey: ["people", team.id], queryFn: () => listPeople(team.id) });
  const invites = useQuery({ queryKey: ["invites", team.id], queryFn: () => listInvites(team.id) });
  const ids = (members.data ?? []).map((m) => m.user_id).filter((x): x is string => !!x);
  const profiles = useQuery({ queryKey: ["profiles", ids], queryFn: () => listProfiles(ids), enabled: ids.length > 0 });
  const prof = new Map((profiles.data ?? []).map((p) => [p.user_id, p]));
  const names = new Map((people.data ?? []).map((p) => [p.id, personName(p)]));

  const [newFor, setNewFor] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [creds, setCreds] = useState<{ email: string; password: string } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [add, setAdd] = useState({ email: "", role: "member", person_id: "" });
  const [drop, setDrop] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<{ user_id: string; email: string } | null>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["members", team.id] }); qc.invalidateQueries({ queryKey: ["people", team.id] }); };

  const createMember = useMutation({
    mutationFn: () => adminCall<{ email: string; password: string }>("create_member", { team_id: team.id, person_id: newFor, email }),
    onSuccess: (r) => { setCreds(r); refresh(); },
  });
  const addExisting = useMutation({
    mutationFn: () => inviteAccount(team.id, add.email, add.role, add.person_id || null),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["invites", team.id] }); setAddOpen(false); setAdd({ email: "", role: "member", person_id: "" }); },
  });
  const reset = useMutation({
    mutationFn: (u: { user_id: string; email: string }) => adminCall<{ password: string }>("reset_password", { user_id: u.user_id }),
    onSuccess: (r, u) => setCreds({ email: u.email, password: r.password }),
  });
  const setRoleM = useMutation({ mutationFn: ({ id, r }: { id: string; r: string }) => setMembershipRole(id, r), onSuccess: refresh });
  const withdraw = useMutation({ mutationFn: withdrawInvite, onSettled: () => qc.invalidateQueries({ queryKey: ["invites", team.id] }) });
  const remove = useMutation({ mutationFn: (id: string) => removeMembership(id), onSuccess: () => { refresh(); setDrop(null); } });

  if (members.isLoading || people.isLoading) return <Loading />;
  const withoutAccount = (people.data ?? []).filter((p) => !p.user_id);

  return (
    <div className="space-y-8">
      <ErrorText error={members.error ?? invites.error ?? withdraw.error ?? setRoleM.error ?? remove.error ?? reset.error} />

      <section>
        <div className="mb-2 flex items-center justify-between">
          <div><h2 className="h2">Accessi al team</h2>
          <p className="text-sm muted">Chi ha un accesso vede i piani pubblicati e può fare richieste; chi è planner può anche pianificare. Chi non ce l'ha compare nei piani ma non vede niente.</p></div>
          <button className="btn" onClick={() => { addExisting.reset(); setAddOpen(true); }}>Invita un account esistente</button>
        </div>
        <ul className="list">
          {(members.data ?? []).map((m) => {
            const p = m.user_id ? prof.get(m.user_id) : undefined;
            const me = m.user_id === session?.user.id;
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px]">{me ? "Tu" : p?.display_name ?? "Account"} {p && <span className="mono text-sm muted">{p.email}</span>}</span>
                  {m.person_id && <span className="block truncate text-xs muted">nei piani come {names.get(m.person_id) ?? "persona tolta"}</span>}
                </span>
                <select aria-label={`Ruolo di ${p?.display_name ?? "questo account"}`} className="input h-9 w-auto text-sm" value={m.role} disabled={me} onChange={(e) => setRoleM.mutate({ id: m.id, r: e.target.value })}>
                  <option value="member">Membro</option>
                  <option value="planner">Planner</option>
                </select>
                {!me && m.role === "member" && p && <button className="btn btn-ghost h-9 text-sm" onClick={() => setResetFor({ user_id: p.user_id, email: p.email })}>Password</button>}
                {!me && <button className="btn btn-ghost h-9 text-sm" onClick={() => setDrop(m.id)}>Togli</button>}
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs muted">Chi diventa planner dovrà collegare l'app Authenticator al prossimo accesso.</p>
      </section>

      {(invites.data ?? []).length > 0 && (
        <section>
          <h2 className="h2 mb-2">Inviti</h2>
          <ul className="list">
            {invites.data!.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate mono text-sm">{i.email}</span>
                  <span className="block text-xs muted">{i.declined_at ? "Rifiutato" : `In attesa, vale fino al ${dayShort(i.expires_at.slice(0, 10))}`} · {i.role === "planner" ? "Planner" : "Membro"}{i.person_id && names.has(i.person_id) ? ` · nei piani come ${names.get(i.person_id)}` : ""}</span>
                </span>
                {!i.declined_at && <button className="btn btn-ghost h-9 text-sm" disabled={withdraw.isPending} onClick={() => withdraw.mutate(i.id)}>Ritira l'invito</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {withoutAccount.length > 0 && (
        <section>
          <h2 className="h2 mb-2">Persone senza account</h2>
          <ul className="list">
            {withoutAccount.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="min-w-0 flex-1 truncate text-[15px]">{personName(p)}</span>
                <button className="btn h-9 text-sm" onClick={() => { setCreds(null); setEmail(""); createMember.reset(); setNewFor(p.id); }}>Crea accesso</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Sheet open={!!newFor} onClose={() => { setNewFor(null); setCreds(null); }} title={`Accesso per ${names.get(newFor ?? "") ?? ""}`}
        footer={creds ? <button className="btn btn-primary" onClick={() => { setNewFor(null); setCreds(null); }}>Fatto</button> : <>
          <button className="btn" onClick={() => setNewFor(null)}>Annulla</button>
          <button className="btn btn-primary" disabled={!email.includes("@") || createMember.isPending} onClick={() => createMember.mutate()}>Crea</button>
        </>}>
        {creds ? <Credentials {...creds} /> : <>
          <Field label="Mail" hint="Serve solo per entrare: Staffetta non manda mail.">
            <input className="input mono" type="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value.trim())} />
          </Field>
          <p className="text-sm muted">Sarà membro del team: vede i piani pubblicati e i propri turni.</p>
          <ErrorText error={createMember.error} />
        </>}
      </Sheet>

      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="Invita un account esistente"
        footer={<><button className="btn" onClick={() => setAddOpen(false)}>Annulla</button>
          <button className="btn btn-primary" disabled={!add.email.includes("@") || addExisting.isPending} onClick={() => addExisting.mutate()}>Invita</button></>}>
        <Field label="Mail"><input className="input mono" type="email" autoCapitalize="none" value={add.email} onChange={(e) => setAdd({ ...add, email: e.target.value.trim() })} /></Field>
        <Field label="Ruolo">
          <select className="input" value={add.role} onChange={(e) => setAdd({ ...add, role: e.target.value })}>
            <option value="member">Membro</option><option value="planner">Planner</option>
          </select>
        </Field>
        <Field label="È questa persona nei piani (facoltativo)">
          <select className="input" value={add.person_id} onChange={(e) => setAdd({ ...add, person_id: e.target.value })}>
            <option value="">Nessuna</option>{withoutAccount.map((p) => <option key={p.id} value={p.id}>{personName(p)}</option>)}
          </select>
        </Field>
        <p className="text-sm muted">Se la mail ha un account, la persona trova l'invito in Staffetta ed entra solo se accetta. Per riservatezza qui non si vede se l'account esiste. Se non ne ha uno, usa «Crea accesso».</p>
        <ErrorText error={addExisting.error} />
      </Sheet>

      <Sheet open={!!creds && !newFor} onClose={() => setCreds(null)} title="Nuova password provvisoria"
        footer={<button className="btn btn-primary" onClick={() => setCreds(null)}>Fatto</button>}>
        {creds && <Credentials {...creds} />}
      </Sheet>

      <Confirm open={!!resetFor} onClose={() => setResetFor(null)} title="Reimpostare la password?" confirmLabel="Reimposta"
        text="Viene generata una password provvisoria da consegnare." onConfirm={() => { if (resetFor) reset.mutate(resetFor); setResetFor(null); }} />
      <Confirm open={!!drop} onClose={() => setDrop(null)} title="Togliere dal team?" confirmLabel="Togli" danger
        text="Non vedrà più i piani del team. L'account e i turni restano." onConfirm={() => { if (drop) remove.mutate(drop); setDrop(null); }} />
    </div>
  );
}
