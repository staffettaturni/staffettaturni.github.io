import clsx from "clsx";
import type { Assignment } from "@/types";
import { summarize, type Ctx } from "@/lib/rules";
import { personName } from "@/lib/people";

/** Per persona: giorni di lavoro, spezzati, weekend e festivi lavorati, riposi corti. */
export function SummaryTable({ ctx, assignments }: { ctx: Ctx; assignments: Assignment[] }) {
  const rows = summarize(ctx, assignments);
  const rest = (ctx.rules.riposo_ore ?? 0) > 0;
  const thirds = rows.some((x) => x.thirds > 0);
  const worst = (k: "splits" | "weekends" | "holidays") => Math.max(...rows.map((x) => x[k]));
  const by = new Map(ctx.people.map((p) => [p.id, p]));
  return (
    <div className="overflow-x-auto" role="region" aria-label="Tabella" tabIndex={0}>
      <table className="w-full text-sm tnum">
        <thead>
          <tr className="border-b border-line text-left text-xs muted">
            <th className="py-1.5 pr-3 font-medium">Persona</th><th className="px-2 text-right font-medium">Giorni</th><th className="px-2 text-right font-medium">Spezzati</th>
            <th className="px-2 text-right font-medium">Weekend</th><th className="px-2 text-right font-medium">Festivi</th>{rest && <th className="px-2 text-right font-medium">Riposi corti</th>}{thirds && <th className="px-2 text-right font-medium">Terzi turni</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.person_id} className="border-b border-line/60">
              <td className="py-1.5 pr-3">{personName(by.get(x.person_id)!)}</td>
              <td className="px-2 text-right">{x.days}</td>
              <td className={clsx("px-2 text-right", x.splits > 0 && x.splits === worst("splits") && "font-medium")}>{x.splits}</td>
              <td className={clsx("px-2 text-right", x.weekends > 0 && x.weekends === worst("weekends") && "font-medium")}>{x.weekends}</td>
              <td className={clsx("px-2 text-right", x.holidays > 0 && x.holidays === worst("holidays") && "font-medium")}>{x.holidays}</td>
              {rest && <td className={clsx("px-2 text-right", x.shortRests > 0 && "text-signal")}>{x.shortRests}</td>}
              {thirds && <td className="px-2 text-right">{x.thirds || ""}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
