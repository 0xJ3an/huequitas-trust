import Link from "next/link";
import { availableActions, listEnforcement } from "@huequitas/core";
import { ActionList } from "./list";
import { RequestForm } from "./forms";

/** Panel de moderación dentro del expediente de un caso. */
export async function CaseModeration({ caseId, me, isAdmin }: { caseId: string; me: string; isAdmin: boolean }) {
  const av = await availableActions(caseId);
  if (!av) return null;
  const actions = await listEnforcement({ case_id: caseId });
  const s = av.settings;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className={`mono rounded-[3px] border px-1.5 py-0.5 ${s.mode === "live" ? "border-[var(--lvl-critical)] text-[var(--lvl-critical)]" : "border-line text-ink-3"}`}>{s.mode === "live" ? "EJECUCIÓN REAL" : "SIMULACIÓN"}</span>
        <span className="text-ink-3">Nivel {av.ctx.level} · IPR {av.ctx.ipr} · decisión humana: {av.ctx.decision ?? "pendiente"}</span>
        <Link href="/moderacion" className="ml-auto text-ink-3 hover:underline">Cola de moderación →</Link>
      </div>
      <RequestForm caseId={caseId} options={av.options} campaignSize={av.campaign.length} mode={s.mode}
        maxQ={s.quarantine_max_days} maxS={s.suspend_max_days} dualDays={s.dual_control_days} dual={s.dual_control} />
      <div>
        <div className="label mb-2">Acciones del caso</div>
        <ActionList actions={actions} isAdmin={isAdmin} me={me} />
      </div>
    </div>
  );
}
