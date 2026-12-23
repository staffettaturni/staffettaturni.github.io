import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import type { MemberRequest, MemberRequestKind, MemberRequestStatus, Team } from "@/types";
import { answerMemberRequest, cancelMemberRequest, createMemberRequest, listMemberRequests, listPeople, revokeMemberRequest } from "@/data/api";
import { dayShort } from "@/lib/dates";
import { personName } from "@/lib/people";
import { todayRome } from "@/lib/dates";
import { Empty, ErrorText, Field, Loading, Sheet } from "@/components/ui";

const KINDS: { v: MemberRequestKind; label: string }[] = [
  { v: "off", label: "Giorno libero" },
  { v: "ferie", label: "Ferie" },
  { v: "solo_mattina", label: "Solo mattina" },
  { v: "solo_pomeriggio", label: "Solo pomeriggio" },
  { v: "non_disponibile", label: "Non disponibile" },
];
const kindLabel = (k: MemberRequestKind) => KINDS.find((x) => x.v === k)?.label ?? k;
const STATUS: Record<MemberRequestStatus, string> = { in_attesa: "In attesa", accettata: "Accettata", rifiutata: "Non accettata", annullata: "Annullata", revocata: "Tolta dal planner" };
const periodLabel = (r: { day: string; day_to: string | null }) => (r.day_to && r.day_to !== r.day ? `${dayShort(r.day)} - ${dayShort(r.day_to)}` : dayShort(r.day));

/** Richieste dei membri: chi è nel team le fa, il planner le accetta o le rifiuta con una nota. */
export default function RequestsTab({ team }: { team: Team }) {
  const planner = team.role === "planner";
  const qc = useQueryClient();
  const reqs = useQuery({ queryKey: ["member-requests", team.id], queryFn: () => listMemberRequests(team.id) });
  const people = useQuery({ queryKey: ["people", team.id], queryFn: () => listPeople(team.id) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["member-requests", team.id] }); qc.invalidateQueries({ queryKey: ["notifications"] }); };
  const [deciding, setDeciding] = useState<{ r: MemberRequest; mode: "accept" | "refuse" | "revoke" } | null>(null);
  const [answer, setAnswer] = useState("");
  const decide = useMutation({
    mutationFn: async () => {
      if (!deciding) return;
      if (deciding.mode === "revoke") await revokeMemberRequest(deciding.r.id, answer);
      else await answerMemberRequest(deciding.r.id, deciding.mode === "accept", answer);
    },
    onSuccess: () => { setDeciding(null); setAnswer(""); refresh(); },
  });
  const cancel = useMutation({ mutationFn: (id: string) => cancelMemberRequest(id), onSuccess: refresh });
  const name = (id: string) => { const p = people.data?.find((x) => x.id === id); return p ? personName(p) : "?"; };
  if (reqs.isLoading) return <Loading />;
  const all = reqs.data ?? [];
  const mine = all.filter((r) => r.person_id === team.person_id);
  const pending = all.filter((r) => r.status === "in_attesa");
  const done = all.filter((r) => r.status !== "in_attesa");

  const row = (r: MemberRequest, withName: boolean) => (
    <li key={r.id} className="px-3 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="block text-sm font-medium">{withName && <>{name(r.person_id)} · </>}{kindLabel(r.kind)} · <span className="tnum">{periodLabel(r)}</span></span>
          {r.note && <span className="block text-sm muted">«{r.note}»</span>}
          {r.answer && <span className="block text-sm muted">Nota del planner: «{r.answer}»</span>}
        </div>
        <span className={clsx("pill shrink-0 text-xs", r.status === "accettata" && "font-semibold")}>{STATUS[r.status]}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {planner && r.status === "in_attesa" && <>
          <button className="btn btn-primary h-8 text-xs" onClick={() => { setAnswer(""); setDeciding({ r, mode: "accept" }); }}>Accetta</button>
          <button className="btn h-8 text-xs" onClick={() => { setAnswer(""); setDeciding({ r, mode: "refuse" }); }}>Rifiuta</button>
        </>}
        {planner && r.status === "accettata" && <button className="btn h-8 text-xs" onClick={() => { setAnswer(""); setDeciding({ r, mode: "revoke" }); }}>Togli</button>}
        {!planner && r.status === "in_attesa" && <button className="btn h-8 text-xs" disabled={cancel.isPending} onClick={() => cancel.mutate(r.id)}>Annulla la richiesta</button>}
      </div>
    </li>
  );

  return (
    <div className="max-w-2xl">
      <ErrorText error={reqs.error ?? cancel.error} />
      {team.person_id && <NewRequest team={team} onDone={refresh} />}
      {!team.person_id && !planner && <Empty>Il tuo account non è ancora collegato a una persona del team: chiedi al planner di collegarlo per poter fare richieste.</Empty>}

      {planner && (<>
        <h2 className="h2 mb-2 mt-6">Da decidere {pending.length > 0 && <span className="muted">({pending.length})</span>}</h2>
        {pending.length === 0 ? <Empty>Nessuna richiesta in attesa.</Empty> : <ul className="list">{pending.map((r) => row(r, true))}</ul>}
        <h2 className="h2 mb-2 mt-6">Già decise</h2>
        {done.length === 0 ? <Empty>Ancora niente.</Empty> : <ul className="list">{done.map((r) => row(r, true))}</ul>}
        <p className="mt-2 text-xs muted">Le richieste accettate valgono come esigenze in tutti i piani di quei giorni, anche per la proposta automatica. «Togli» le cancella e avvisa chi le aveva fatte.</p>
      </>)}

      {!planner && team.person_id && (<>
        <h2 className="h2 mb-2 mt-6">Le mie richieste</h2>
        {mine.length === 0 ? <Empty>Non hai ancora fatto richieste.</Empty> : <ul className="list">{mine.map((r) => row(r, false))}</ul>}
      </>)}

      <Sheet open={!!deciding} onClose={() => setDeciding(null)}
        title={deciding?.mode === "accept" ? "Accettare la richiesta?" : deciding?.mode === "refuse" ? "Rifiutare la richiesta?" : "Togliere la richiesta?"}
        footer={<><button className="btn" onClick={() => setDeciding(null)}>Annulla</button>
          <button className={clsx("btn", deciding?.mode === "accept" ? "btn-primary" : "btn-danger")} disabled={decide.isPending} onClick={() => decide.mutate()}>
            {deciding?.mode === "accept" ? "Accetta" : deciding?.mode === "refuse" ? "Rifiuta" : "Togli"}</button></>}>
        {deciding && <p className="mb-3 text-sm">{name(deciding.r.person_id)} · {kindLabel(deciding.r.kind)} · <span className="tnum">{periodLabel(deciding.r)}</span></p>}
        <Field label="Nota per chi l'ha chiesta (facoltativa)"><textarea className="input min-h-[4.5rem]" maxLength={200} value={answer} onChange={(e) => setAnswer(e.target.value)} /></Field>
        <p className="text-xs muted">{deciding?.mode === "accept" ? "Diventa un vincolo per i piani di quei giorni." : "Chi l'ha chiesta riceve una notifica con la tua nota."}</p>
        <ErrorText error={decide.error} />
      </Sheet>
    </div>
  );
}

function NewRequest({ team, onDone }: { team: Team; onDone: () => void }) {
  const [kind, setKind] = useState<MemberRequestKind>("off");
  const [day, setDay] = useState(todayRome());
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [ok, setOk] = useState(false);
  const send = useMutation({
    mutationFn: () => createMemberRequest(team.id, kind, day, to && to > day ? to : null, note),
    onSuccess: () => { setNote(""); setTo(""); setOk(true); onDone(); },
  });
  return (
    <div className="rounded-lg border border-line p-3">
      <h2 className="h2 mb-2">Nuova richiesta</h2>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {KINDS.map((k) => <button key={k.v} onClick={() => { setKind(k.v); setOk(false); }} className={clsx("pick", kind === k.v && "pick-on")}>{k.label}</button>)}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Dal giorno"><input type="date" className="input" value={day} min={todayRome()} onChange={(e) => { setDay(e.target.value); setOk(false); }} /></Field>
        <Field label="Al giorno" hint="solo se sono più giorni"><input type="date" className="input" value={to} min={day} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <Field label="Nota (facoltativa)"><input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="per esempio: visita medica" /></Field>
      <ErrorText error={send.error} />
      <div className="mt-3 flex items-center gap-3">
        <button className="btn btn-primary" disabled={send.isPending || !day || day < todayRome() || (!!to && to < day)} onClick={() => send.mutate()}>Invia la richiesta</button>
        {ok && <span className="text-sm muted">Inviata: il planner riceve una notifica.</span>}
      </div>
    </div>
  );
}
