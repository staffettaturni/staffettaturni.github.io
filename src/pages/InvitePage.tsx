import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { acceptInvite, inviteInfo } from "@/data/api";
import { useSession } from "@/session";
import { ErrorText, Loading } from "@/components/ui";

export default function InvitePage() {
  const { token = "" } = useParams();
  const { session, ready } = useSession();
  const nav = useNavigate();
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ["invite", token], queryFn: () => inviteInfo(token) });
  const accept = useMutation({
    mutationFn: () => acceptInvite(token),
    onSuccess: (teamId) => { qc.invalidateQueries({ queryKey: ["teams"] }); nav(`/team/${teamId}`, { replace: true }); },
  });
  if (info.isLoading || !ready) return <Loading />;
  if (!info.data) return (
    <div className="mx-auto mt-10 max-w-md text-center">
      <h1 className="h1">Invito non valido</h1>
      <p className="mt-2 text-sm muted">L'invito è scaduto, è già stato usato o è stato annullato. Chiedine uno nuovo.</p>
    </div>
  );
  const i = info.data;
  return (
    <div className="mx-auto mt-8 max-w-sm">
      <h1 className="h1">Invito a {i.team}</h1>
      <p className="mt-2 text-sm muted">
        {i.person ? <>Entrerai nel team come <strong>{i.person}</strong>, </> : "Entrerai nel team "}
        {i.role === "planner" ? "con il ruolo di planner." : "e vedrai i piani pubblicati e i tuoi turni."}
      </p>
      {session ? (
        <button className="btn btn-primary mt-6 w-full" disabled={accept.isPending} onClick={() => accept.mutate()}>Accetta</button>
      ) : (
        <Link className="btn btn-primary mt-6 w-full" to={`/accedi?dopo=${encodeURIComponent(`/invito/${token}`)}`}>Accedi per accettare</Link>
      )}
      <ErrorText error={info.error ?? accept.error} />
    </div>
  );
}
