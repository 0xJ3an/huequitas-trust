import Link from "next/link";
import type { FlowStep, ReviewFlow } from "@huequitas/core";
import { fmtDate } from "@/components/ui";

const COLOR: Record<FlowStep["state"], string> = {
  done: "var(--good)", current: "var(--accent)", pending: "var(--text-3)", skipped: "var(--text-3)", blocked: "var(--lvl-critical)",
};
const STATE_TEXT: Record<FlowStep["state"], string> = { done: "Completado", current: "Etapa actual", pending: "Pendiente", skipped: "No aplica", blocked: "Bloqueado" };

function Dot({ s }: { s: FlowStep }) {
  const c = COLOR[s.state];
  return (
    <span className={`relative grid size-7 shrink-0 place-items-center rounded-full border-2 text-[11px] font-semibold ${s.state === "skipped" ? "border-dashed" : ""}`}
      style={{ borderColor: c, background: s.state === "done" ? c : "var(--surface)", color: s.state === "done" ? "white" : c }}>
      {s.state === "done" ? "✓" : s.n}
      {s.state === "current" && <span className="absolute inset-0 animate-ping rounded-full border-2 opacity-40" style={{ borderColor: c }} />}
    </span>
  );
}

/** Línea de tiempo del flujo de la metodología para una reseña (horizontal resumida + detalle vertical). */
export function FlowTimeline({ flow, compact = false }: { flow: ReviewFlow; compact?: boolean }) {
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="label">Etapa</span>
        <span className="font-medium">{flow.completed ? flow.current_title : `${flow.current} de ${flow.steps.length} · ${flow.current_title}`}</span>
        <span className="ml-auto text-xs text-ink-3">{flow.outcome}</span>
      </div>
      {/* Stepper horizontal */}
      <ol className="mb-4 flex items-start overflow-x-auto pb-1" aria-label="Flujo de la metodología">
        {flow.steps.map((s, i) => (
          <li key={s.key} className="flex min-w-[62px] flex-1 flex-col items-center text-center" title={`${s.title}: ${STATE_TEXT[s.state]}`}>
            <div className="flex w-full items-center">
              <span className="h-0.5 flex-1" style={{ background: i === 0 ? "transparent" : flow.steps[i - 1].state === "done" ? COLOR.done : "var(--border-strong)" }} />
              <Dot s={s} />
              <span className="h-0.5 flex-1" style={{ background: i === flow.steps.length - 1 ? "transparent" : s.state === "done" ? COLOR.done : "var(--border-strong)" }} />
            </div>
            <span className={`mt-1.5 px-0.5 text-[10px] leading-tight ${s.state === "current" ? "font-semibold text-ink" : s.state === "done" ? "text-ink-2" : "text-ink-3"} ${s.key === "revision" ? "font-semibold" : ""}`}>{s.title}</span>
          </li>
        ))}
      </ol>
      {!compact && (
        <ol className="relative ml-3.5 border-l border-line">
          {flow.steps.map((s) => (
            <li key={s.key} className={`relative pb-4 pl-6 last:pb-0 ${s.state === "skipped" || s.state === "pending" ? "opacity-60" : ""}`}>
              <span className="absolute -left-3.5 top-0"><Dot s={s} /></span>
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className={`text-sm ${s.state === "current" ? "font-semibold" : "font-medium"}`}>{s.title}</span>
                <span className="text-[10.5px]" style={{ color: COLOR[s.state] }}>{STATE_TEXT[s.state]}</span>
                <span className="ml-auto whitespace-nowrap text-[11px] text-ink-3">{s.at ? fmtDate(s.at, true) : ""}</span>
              </div>
              <div className="text-[11px] text-ink-3">{s.actor}</div>
              <div className="text-xs text-ink-2">
                {s.detail}
                {s.evidence && <span className="mono ml-1.5 text-ink-3">[{s.evidence}]</span>}
                {s.href && s.state !== "skipped" && <Link href={s.href} className="ml-1.5 text-accent hover:underline">ver →</Link>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Indicador compacto de etapa para tablas. */
export function FlowStage({ current, total, title, completed }: { current: number; total: number; title: string; completed: boolean }) {
  return (
    <div className="min-w-32" title={title}>
      <div className="mb-1 flex gap-0.5">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className="h-1.5 flex-1 rounded-[1px]" style={{ background: completed || i + 1 < current ? COLOR.done : i + 1 === current ? COLOR.current : "var(--surface-3)" }} />
        ))}
      </div>
      <div className="truncate text-[10.5px] text-ink-2">{completed ? title : `${current}/${total} · ${title}`}</div>
    </div>
  );
}
