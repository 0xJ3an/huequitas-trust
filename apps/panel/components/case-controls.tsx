import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CheckCircle2, CircleDashed, GitBranch, MessageSquareQuote, Radar, ShieldAlert } from "lucide-react";
import type { ConsistencyReport, EcAnalysis, PriorityVersion, SameBusinessGroup, TelemetryCoverage, Contradiction } from "@huequitas/core";
import { fmtDate, LevelBadge, Section } from "@/components/ui";
import { deescalateAction, escalateAction, reevaluateAction } from "@/app/(panel)/escalamiento/actions";

const SOURCE_SHORT: Record<string, string> = {
  modelo_inicial: "IPR original", reanalisis_modelo: "Reanálisis del modelo", reevaluacion_retrospectiva: "Reevaluación retrospectiva",
  escalamiento_humano: "Escalamiento humano", desescalamiento_humano: "Fin del escalamiento",
};
const SEV_COLOR: Record<string, string> = { alta: "var(--lvl-critical)", media: "var(--lvl-high)", baja: "var(--text-3)" };
const PAIR_COLOR: Record<string, string> = {
  contradictorio: "var(--lvl-critical)", duplicado: "var(--lvl-high)", doble_envio: "var(--text-3)", error_corregido: "var(--text-3)",
  experiencias_diferentes: "var(--good)", indeterminado: "var(--text-3)",
};
const PAIR_TEXT: Record<string, string> = {
  doble_envio: "Doble envío (error técnico)", duplicado: "Duplicado", error_corregido: "Error corregido",
  experiencias_diferentes: "Experiencias diferentes", contradictorio: "Contradictorio", indeterminado: "Indeterminado",
};

/** Prioridad versionada: IPR original conservado y cada reevaluación posterior. */
export function PriorityHistory({ history, current, escalation, reviewId, caseId, notice }: {
  history: PriorityVersion[]; current: { ipr: number; level: string } | null; reviewId: string; caseId: string; notice?: string | null;
  escalation: { level: string; reason: string | null; by: string | null; at: string | null } | null;
}) {
  const first = history[0];
  return (
    <Section title="Prioridad versionada" description="El IPR original nunca se sobrescribe: cada reanálisis, reevaluación o escalamiento es una versión encadenada"
      actions={<form action={reevaluateAction}><input type="hidden" name="review_id" value={reviewId} /><input type="hidden" name="case_id" value={caseId} /><button className="btn-ghost py-1 text-[12px]"><GitBranch className="size-3.5" />Reevaluar ahora</button></form>}>
      <div id="prioridad" className="scroll-mt-4" />
      {notice && <p className="mb-2 text-xs" style={{ color: "var(--good)" }}>✓ {notice}</p>}
      <div className="mb-3 grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-[3px] bg-surface-2 p-2"><div className="text-ink-3">IPR original</div><div className="mono text-base">{first?.ipr != null ? first.ipr.toFixed(1) : "—"}</div>{first && <LevelBadge level={first.level} />}</div>
        <div className="rounded-[3px] bg-surface-2 p-2"><div className="text-ink-3">Prioridad vigente</div><div className="mono text-base">{current ? current.ipr.toFixed(1) : "—"}</div>{current && <LevelBadge level={current.level} />}</div>
        <div className="rounded-[3px] bg-surface-2 p-2"><div className="text-ink-3">Escalamiento humano</div>
          {escalation ? <><div className="mt-0.5"><LevelBadge level={escalation.level} /></div><div className="mt-0.5 text-[11px] text-ink-3">{escalation.by} · {escalation.at ? fmtDate(escalation.at) : ""}</div></> : <div className="mt-1 text-ink-3">No escalado</div>}
        </div>
      </div>
      <ol className="relative space-y-2 border-l border-line pl-4">
        {history.map((v) => (
          <li key={v.version_id} className="relative">
            <span className="absolute -left-[21px] top-1 grid size-2.5 place-items-center rounded-full" style={{ background: v.source === "escalamiento_humano" ? "var(--lvl-high)" : v.source === "reevaluacion_retrospectiva" ? "var(--accent)" : "var(--text-3)" }} />
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="mono text-ink-3">v{v.version}</span>
              <span className="font-medium">{SOURCE_SHORT[v.source] ?? v.source}</span>
              {v.ipr != null && <span className="mono">IPR {v.ipr.toFixed(1)}</span>}
              <LevelBadge level={v.level} />
              <span className="text-ink-3">{fmtDate(v.created_at, true)} · {v.actor}</span>
            </div>
            <p className="mt-0.5 text-[11.5px] text-ink-2">{v.reason}</p>
            {Array.isArray(v.evidence) && v.evidence.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-[11px] text-ink-2">
                {(v.evidence as Record<string, unknown>[]).map((e, k) => (
                  <li key={k} className="flex gap-1.5">
                    {"delta" in e
                      ? <><span className="mono shrink-0" style={{ color: Number(e.delta) >= 0 ? "var(--lvl-high)" : "var(--good)" }}>{Number(e.delta) >= 0 ? "+" : ""}{Number(e.delta).toFixed(2)}</span><span><b>{String(e.kind)}</b>: {String(e.detail)}</span></>
                      : <><span className="mono shrink-0 text-ink-3">{String(e.kind)}</span><span>{String(e.ref)}{e.note ? ` — ${String(e.note)}` : ""}</span></>}
                  </li>
                ))}
              </ul>
            )}
            <div className="mono mt-0.5 text-[10px] text-ink-3">hash {v.hash.slice(0, 18)}… ← {v.prev_hash.slice(0, 10)}…</div>
          </li>
        ))}
        {!history.length && <li className="text-xs text-ink-3">Sin versiones registradas todavía.</li>}
      </ol>
    </Section>
  );
}

/** Formulario de escalamiento humano independiente del IPR. */
export function EscalationForm({ reviewId, caseId, back, escalated, error, iprNote }: { reviewId: string; caseId: string | null; back: string; escalated: boolean; error?: string | null; iprNote?: string }) {
  return (
    <Section title="Escalamiento humano independiente del IPR" description="Abra o escale una investigación por evidencias adicionales, aunque el modelo no la haya priorizado. El IPR no se modifica." actions={<ShieldAlert className="size-4 text-ink-3" />}>
      <div id="escalamiento" className="scroll-mt-4" />
      {error && <p className="mb-2 text-xs" style={{ color: "var(--lvl-critical)" }}>⚠ {error}</p>}
      {iprNote && <p className="mb-2 text-xs text-ink-3">{iprNote}</p>}
      <form action={escalateAction} className="space-y-2 text-xs">
        <input type="hidden" name="review_id" value={reviewId} />
        <input type="hidden" name="back" value={back} />
        <label className="flex items-center gap-2">Nivel operativo
          <select name="level" defaultValue="high" className="rounded-[3px] border border-line bg-surface px-2 py-1">
            <option value="medium">Media</option><option value="high">Alta</option><option value="critical">Crítica</option>
          </select>
        </label>
        <textarea name="justification" required minLength={30} maxLength={2000} rows={3} placeholder="Justificación (≥ 30 caracteres): qué evidencia adicional motiva la investigación"
          className="w-full rounded-[3px] border border-line bg-surface p-2" />
        <div className="label">Evidencias citadas (al menos una)</div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid grid-cols-[110px_1fr_1.4fr] gap-1.5">
            <select name={`ev_kind_${i}`} defaultValue={i === 0 ? "externa" : "evento"} className="rounded-[3px] border border-line bg-surface px-1.5 py-1">
              <option value="evento">Evento (seq)</option><option value="caso">Caso</option><option value="resena">Reseña</option><option value="cuenta">Cuenta</option><option value="externa">Externa</option>
            </select>
            <input name={`ev_ref_${i}`} placeholder={i === 0 ? "referencia (opcional)" : "p. ej. 1204 / CASE-… / rev_… / usr_…"} className="mono rounded-[3px] border border-line bg-surface px-2 py-1" />
            <input name={`ev_note_${i}`} placeholder={i === 0 ? "p. ej. denuncia del negocio con capturas" : "nota"} className="rounded-[3px] border border-line bg-surface px-2 py-1" />
          </div>
        ))}
        <button className="btn-primary"><ArrowUpRight className="size-4" />{escalated ? "Actualizar escalamiento" : "Escalar investigación"}</button>
      </form>
      {escalated && caseId && (
        <form action={deescalateAction} className="mt-3 flex gap-2 border-t border-line pt-3 text-xs">
          <input type="hidden" name="case_id" value={caseId} />
          <input name="justification" required minLength={15} placeholder="Motivo para retirar el escalamiento" className="flex-1 rounded-[3px] border border-line bg-surface px-2 py-1" />
          <button className="btn-ghost">Retirar escalamiento</button>
        </form>
      )}
    </Section>
  );
}

/** Cobertura de telemetría: ausencia de información frente a comportamiento anómalo. */
export function TelemetryPanel({ cov }: { cov: TelemetryCoverage }) {
  const color = cov.level === "completa" ? "var(--good)" : cov.level === "parcial" ? "var(--lvl-medium)" : "var(--lvl-high)";
  return (
    <Section title="Cobertura de telemetría" description="Una señal solo es anómala si había instrumentación para observarla" actions={<Radar className="size-4 text-ink-3" />}>
      <div className="mb-2 flex items-center gap-2 text-xs">
        <span className="rounded-[3px] px-1.5 py-0.5 font-medium text-white" style={{ background: color }}>{cov.level}</span>
        <span className="mono">{Math.round(cov.coverage * 100)} %</span>
        <span className="text-ink-3">origen: {cov.origin}{cov.instrumented ? " (rastreador en el navegador)" : " (sin rastreador de navegación)"}</span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11.5px]">
        {cov.channels.map((c) => (
          <div key={c.key} className="flex items-start gap-1.5" title={c.detail}>
            {c.present ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" style={{ color: "var(--good)" }} /> : <CircleDashed className="mt-0.5 size-3.5 shrink-0 text-ink-3" />}
            <span><span className={c.present ? "" : "text-ink-3"}>{c.label}</span><span className="block text-[10.5px] text-ink-3">{c.detail}</span></span>
          </div>
        ))}
      </div>
      <table className="mt-3 w-full text-[11.5px]">
        <thead className="text-left text-ink-3"><tr><th className="py-1 font-medium">Señal</th><th className="py-1 font-medium">Lectura</th><th className="py-1 font-medium">Interpretación</th></tr></thead>
        <tbody className="divide-y divide-line">
          {cov.readings.map((r) => (
            <tr key={r.signal}>
              <td className="py-1 pr-2">{r.signal}</td>
              <td className="py-1 pr-2"><span className="rounded-[2px] px-1.5 py-0.5 text-[10.5px] font-medium"
                style={{ background: r.status === "anomalia" ? "color-mix(in srgb, var(--lvl-critical) 18%, transparent)" : r.status === "normal" ? "color-mix(in srgb, var(--good) 18%, transparent)" : "var(--surface-3)", color: r.status === "anomalia" ? "var(--lvl-critical)" : r.status === "normal" ? "var(--good)" : "var(--text-2)" }}>
                {r.status === "anomalia" ? "anomalía" : r.status === "normal" ? "normal" : "sin datos"}</span></td>
              <td className="py-1 text-ink-2">{r.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-ink-3">{cov.summary}</p>
    </Section>
  );
}

function ContradictionItem({ c, focus }: { c: Contradiction; focus?: string }) {
  return (
    <li className="rounded-[3px] border border-line p-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <AlertTriangle className="size-3.5" style={{ color: SEV_COLOR[c.severity] }} />
        <span className="font-medium">{c.label}</span>
        <span className="rounded-[2px] px-1 text-[10px] uppercase" style={{ color: SEV_COLOR[c.severity], border: `1px solid ${SEV_COLOR[c.severity]}` }}>{c.severity}</span>
        <span className="text-ink-3">{fmtDate(c.at)}</span>
      </div>
      <p className="mt-1 text-[11.5px] text-ink-2">{c.explanation}</p>
      <div className="mt-1 flex flex-wrap gap-2 text-[10.5px]">{c.reviews.map((r) => <Link key={r} href={`/resenas/${r}`} className={`mono hover:underline ${r === focus ? "font-semibold text-accent" : "text-ink-3"}`}>{r}</Link>)}</div>
    </li>
  );
}

function SameBusiness({ g, focus }: { g: SameBusinessGroup; focus?: string }) {
  return (
    <div className="rounded-[3px] border border-line p-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">{g.business}</span><span className="text-ink-3">· {g.zone} · {g.reviews.length} reseñas</span>
        <span className="ml-auto rounded-[2px] px-1.5 py-0.5 text-[10.5px] font-medium" style={{ color: PAIR_COLOR[g.verdict], border: `1px solid ${PAIR_COLOR[g.verdict]}` }}>{PAIR_TEXT[g.verdict]}</span>
      </div>
      <ol className="mt-1.5 space-y-1 text-[11.5px]">
        {g.reviews.map((r, k) => (
          <li key={r.review_id}>
            <div className="flex gap-2"><span className="mono text-ink-3">{r.rating}★</span><span className="text-ink-3">{fmtDate(r.created_at, true)}</span>
              <Link href={`/resenas/${r.review_id}`} className={`truncate hover:underline ${r.review_id === focus ? "font-semibold text-accent" : "text-ink-2"}`}>“{r.excerpt}”</Link>{r.status !== "active" && <span className="text-ink-3">({r.status})</span>}</div>
            {k < g.pairs.length && (
              <div className="my-0.5 ml-4 border-l-2 pl-2 text-[11px]" style={{ borderColor: PAIR_COLOR[g.pairs[k].class] }}>
                <b style={{ color: PAIR_COLOR[g.pairs[k].class] }}>{PAIR_TEXT[g.pairs[k].class]}</b> · {g.pairs[k].reason}
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Contradicciones de la cuenta y validación de reseñas múltiples sobre un mismo negocio. */
export function ConsistencyPanel({ contradictions, groups, focus, title = "Coherencia de las reseñas de la cuenta", total }: { contradictions: Contradiction[]; groups: SameBusinessGroup[]; focus?: string; title?: string; total?: ConsistencyReport["summary"] }) {
  return (
    <Section title={title} description="Cambios de opinión incompatibles y reseñas múltiples sobre un mismo negocio (duplicación, error o experiencias distintas)" actions={<MessageSquareQuote className="size-4 text-ink-3" />}>
      {total && <p className="mb-2 text-xs text-ink-2">{total.contradictions} contradicción(es) · {total.high} de severidad alta · {total.duplicates} duplicado(s) · {total.legit_revisits} revisita(s) legítima(s)</p>}
      {contradictions.length ? <ul className="space-y-1.5">{contradictions.map((c, k) => <ContradictionItem key={k} c={c} focus={focus} />)}</ul> : <p className="text-xs text-ink-3">Sin contradicciones detectadas.</p>}
      {groups.length > 0 && (
        <div className="mt-3 space-y-2">
          <div className="label">Varias reseñas sobre un mismo negocio</div>
          {groups.map((g) => <SameBusiness key={g.business_hash} g={g} focus={focus} />)}
        </div>
      )}
    </Section>
  );
}

/** Expresiones del español ecuatoriano reconocidas en el texto. */
export function LanguagePanel({ ec }: { ec: Pick<EcAnalysis, "expressions" | "dishes" | "dialect_density" | "lexicon_version"> }) {
  const color: Record<string, string> = { positivo: "var(--good)", negativo: "var(--lvl-critical)", intensificador: "var(--accent)", atenuador: "var(--lvl-medium)", muletilla: "var(--text-3)", local: "var(--text-2)" };
  return (
    <Section title="Lectura en español ecuatoriano" description={`Coloquialismos y expresiones locales reconocidos (${ec.lexicon_version})`}>
      {ec.expressions.length ? (
        <ul className="space-y-1 text-[11.5px]">
          {ec.expressions.map((e, k) => (
            <li key={k} className="flex gap-2"><span className="shrink-0 rounded-[2px] px-1.5 text-[10.5px] font-medium" style={{ color: color[e.effect], border: `1px solid ${color[e.effect]}` }}>{e.effect}</span>
              <span><b>«{e.match}»</b> <span className="text-ink-2">— {e.gloss}</span></span></li>
          ))}
        </ul>
      ) : <p className="text-xs text-ink-3">No se reconocieron expresiones locales en el texto.</p>}
      {ec.dishes.length > 0 && <p className="mt-2 text-[11.5px] text-ink-2">Platos o productos mencionados: {ec.dishes.join(", ")}</p>}
      <p className="mt-2 text-[11px] text-ink-3">Las muletillas («no ve», «nomás») no se tratan como negación y los modismos no se consideran indicio de texto generado. Densidad dialectal: {Math.round(ec.dialect_density * 100)} %.</p>
    </Section>
  );
}
