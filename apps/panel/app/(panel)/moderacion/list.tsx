import Link from "next/link";
import { ENFORCEMENT_TYPES, type EnforcementAction } from "@huequitas/core";
import { fmtDate, Hash } from "@/components/ui";
import { approveAction, rejectAction, revertAction } from "./actions";

export const STATUS_LABEL: Record<string, { t: string; c: string }> = {
  proposed: { t: "Propuesta IA", c: "var(--accent, #6b8afd)" },
  pending_approval: { t: "Pendiente de aprobación", c: "var(--lvl-medium)" },
  applied: { t: "Aplicada", c: "var(--lvl-critical)" },
  simulated: { t: "Simulada", c: "var(--ink-3, #888)" },
  failed: { t: "Error", c: "var(--lvl-critical)" },
  rejected: { t: "Rechazada", c: "var(--ink-3, #888)" },
  reverted: { t: "Revertida", c: "var(--good)" },
  expired: { t: "Vencida", c: "var(--good)" },
};

export function ActionList({ actions, isAdmin, me, showCase = false }: { actions: EnforcementAction[]; isAdmin: boolean; me: string; showCase?: boolean }) {
  if (!actions.length) return <p className="text-xs text-ink-3">Sin acciones registradas.</p>;
  return (
    <ul className="space-y-2">
      {actions.map((a) => {
        const st = STATUS_LABEL[a.status] ?? { t: a.status, c: "inherit" };
        const dualBlocked = a.status === "pending_approval" && a.requested_by === me && a.policy.includes("control dual");
        return (
          <li key={a.action_id} className="rounded-[4px] border border-line p-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-medium">{ENFORCEMENT_TYPES[a.action_type]?.label ?? a.action_type}{a.params.days ? ` · ${a.params.days} d` : ""}{a.batch_id ? <span className="ml-1 text-ink-3">(campaña {a.batch_id})</span> : null}</div>
              <span className="mono rounded-[3px] border px-1.5 py-0.5 text-[10px]" style={{ color: st.c, borderColor: st.c }}>{st.t}{a.mode === "dry_run" && a.status !== "simulated" ? " · simulación" : ""}</span>
            </div>
            <div className="mt-1 text-ink-2">{a.reason}</div>
            <div className="mt-1 text-[11px] text-ink-3">
              {showCase && a.case_id && <><Link href={`/alertas/${a.case_id}`} className="hover:underline">{a.case_id}</Link> · </>}
              {a.target_kind === "user" ? "cuenta" : "reseña"} <Hash value={a.target_pseudonym} n={14} /> · {a.requested_by} · {fmtDate(a.requested_at, true)}
              {a.approved_by && a.approved_by !== a.requested_by ? ` · aprobó ${a.approved_by}` : ""}
              {a.expires_at && ["applied", "simulated"].includes(a.status) ? ` · vence ${fmtDate(a.expires_at, true)}` : ""}
            </div>
            <div className="mt-1 text-[11px] text-ink-3">{a.policy}</div>
            {a.result && <div className="mono mt-1 break-all text-[10.5px] text-ink-3">{a.result}</div>}
            {isAdmin && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {["proposed", "pending_approval"].includes(a.status) && !dualBlocked && (
                  <form action={approveAction}><input type="hidden" name="action_id" value={a.action_id} /><input type="hidden" name="case_id" value={a.case_id ?? ""} /><button className="btn-primary h-7 px-2 text-xs">Aprobar y ejecutar</button></form>
                )}
                {dualBlocked && <span className="text-[11px] text-[var(--lvl-medium)]">Esperando a otro administrador (control dual)</span>}
                {["proposed", "pending_approval"].includes(a.status) && (
                  <form action={rejectAction}><input type="hidden" name="action_id" value={a.action_id} /><input type="hidden" name="case_id" value={a.case_id ?? ""} /><button className="btn-ghost h-7 px-2 text-xs">Rechazar</button></form>
                )}
                {["applied", "simulated"].includes(a.status) && (
                  <form action={revertAction}><input type="hidden" name="action_id" value={a.action_id} /><input type="hidden" name="case_id" value={a.case_id ?? ""} /><button className="btn-ghost h-7 px-2 text-xs">{a.status === "applied" ? "Revertir en Huequitas.com" : "Descartar simulación"}</button></form>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
