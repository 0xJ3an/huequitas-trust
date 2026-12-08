import Link from "next/link";
import { StateBadge } from "@/components/entity-ui";
import { FlowTimeline } from "@/components/flow-timeline";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AlertTriangle, Bot, CheckCircle2, FileText, Fingerprint, GitCommitVertical, ShieldCheck, XCircle } from "lucide-react";
import { analyzeEcuadorian, custodyLog, DECISIONS, evidenceQuality, priorityHistory, reviewConsistency, telemetryCoverage, FEATURES, GRADE_TEXT, forensicCasePackage, get, investigationsForCase, recordCustody, recordHumanReview, type Decision, operationalPriority, reviewFlow } from "@huequitas/core";
import { PlayCircle, Share2 } from "lucide-react";
import { InvestigateButton } from "@/components/investigate-button";
import { requireSession } from "@/lib/auth";
import { ContributionChart } from "@/components/charts";
import { EvidenceGrade } from "@/components/model-ui";
import { ConsistencyPanel, EscalationForm, LanguagePanel, PriorityHistory, TelemetryPanel } from "@/components/case-controls";
import { fmtDate, Hash, LevelBadge, PageHeader, ScoreBar, Section, STATUS_TEXT } from "@/components/ui";
import { ACTION_TEXT } from "@/lib/labels";
import { CaseModeration } from "../../moderacion/case-panel";
import { Gavel } from "lucide-react";

export const metadata = { title: "Caso" };

async function decide(formData: FormData) {
  "use server";
  const s = await requireSession();
  const caseId = String(formData.get("case_id"));
  const decision = String(formData.get("decision")) as Decision;
  const justification = String(formData.get("justification") ?? "").trim().slice(0, 2000);
  if (!(decision in DECISIONS) || justification.length < 15 || !/^CASE-[A-F0-9]{10}$/.test(caseId)) redirect(`/alertas/${caseId}?e=1`);
  await recordHumanReview(caseId, s.user, decision, justification, formData.get("train") === "on");
  revalidatePath(`/alertas/${caseId}`);
  redirect(`/alertas/${caseId}?ok=1`);
}

export default async function CasePage({ params, searchParams }: { params: Promise<{ caseId: string }>; searchParams: Promise<{ e?: string; ok?: string; esc_e?: string; esc_ok?: string; reev?: string }> }) {
  const session = await requireSession();
  const { caseId } = await params;
  const sp = await searchParams;
  if (!/^CASE-[A-F0-9]{10}$/.test(caseId)) notFound();
  const pkg = await forensicCasePackage(caseId);
  if (!pkg) notFound();
  if (!sp.ok && !sp.e) await recordCustody(caseId, pkg.analysis.user_hash, session.user, "consulta_caso", "Revisión de caso en el panel");

  const a = pkg.analysis;
  const eq = await evidenceQuality(a);
  const alert = pkg.alert as Record<string, unknown> | null;
  const current = pkg.review_versions.at(-1) as { rating: number; text: string; version: number } | undefined;
  const custody = await custodyLog({ case_id: caseId }) as { seq: number; actor: string; action: string; purpose: string; at: string; hash: string }[];
  const contrib = a.feature_contributions.map((c) => ({ label: c.label, contribution: c.contribution, value: c.value }));
  const closed = alert?.status === "closed";
  const sessionId = (await get<{ session_id: string }>("SELECT session_id FROM reviews WHERE review_id=?", a.review_id))?.session_id;
  const dossiers = await investigationsForCase(caseId);
  const biz = await get<{ business_hash: string; name: string; active: number | null }>("SELECT b.business_hash, b.name, b.active FROM reviews r JOIN businesses b ON b.business_hash=r.business_hash WHERE r.review_id=?", a.review_id);
  const flow = await reviewFlow(a.review_id);
  const [history, telemetry, consistency] = await Promise.all([priorityHistory(caseId), telemetryCoverage(a.review_id), reviewConsistency(a.review_id, a.user_hash)]);
  const ecText = current?.text ?? (await get<{ text: string }>("SELECT text FROM reviews WHERE review_id=?", a.review_id))?.text ?? "";
  const ec = analyzeEcuadorian(ecText);
  const escalation = alert?.escalated ? { level: String(alert.escalation_level), reason: (alert.escalation_reason as string) ?? null, by: (alert.escalated_by as string) ?? null, at: (alert.escalated_at as string) ?? null } : null;
  const priorityNotice = sp.esc_ok === "1" ? "Escalamiento registrado como nueva versión de prioridad." : sp.esc_ok === "0" ? "Escalamiento retirado (queda versionado)." : sp.reev ? "Reevaluación ejecutada: se versiona solo si cambió la evidencia." : null;
  const bizActive = biz?.active === null || biz?.active === undefined ? null : Number(biz.active);

  return (
    <>
      <PageHeader
        eyebrow="Caso priorizado · expediente forense"
        title={caseId}
        description={<>Usuario <Link className="hover:underline" href={`/usuarios/${a.user_hash}`}><Hash value={a.user_hash} n={20} /></Link> · reseña <Hash value={a.review_id} n={20} /></>}
        actions={<>
          {sessionId && <Link href={`/replay/${sessionId}`} className="btn-ghost"><PlayCircle className="size-4" />Replay de la sesión</Link>}
          <Link href={`/grafo?user=${a.user_hash}`} className="btn-ghost"><Share2 className="size-4" />Grafo</Link>
          <Link href={`/reportes/caso/${caseId}`} className="btn-ghost"><FileText className="size-4" />Informe forense</Link>
          <a href={`/api/reportes/caso/${caseId}`} className="btn-ghost">JSON</a>
        </>}
      />

      {biz && (
        <div className={`card mb-4 flex flex-wrap items-center gap-3 p-3 text-sm ${bizActive === 0 ? "border-[var(--lvl-high)]" : ""}`}>
          <span className="text-ink-3">Negocio</span>
          <Link href={`/negocios/${biz.business_hash}`} className="font-medium hover:underline">{biz.name}</Link>
          <StateBadge state={bizActive === 0 ? "no_disponible" : "activo"} />
          <span className="ml-auto text-xs">IPR <span className="mono">{Number(a.ipr).toFixed(1)}</span> · prioridad operativa <span className="mono font-medium">{operationalPriority(Number(a.ipr), bizActive).toFixed(1)}</span></span>
          {bizActive === 0 && <p className="w-full text-xs text-ink-3">El negocio ya no está disponible en Huequitas.com: la reseña no es visible al público, por lo que el caso baja en la cola (prioridad × 0,5). El IPR y la evidencia no se modifican.</p>}
        </div>
      )}

      {flow && (
        <Section title="Flujo del caso" description="En qué etapa de la metodología está esta reseña; la última etapa es la revisión humana" className="mb-4">
          <FlowTimeline flow={flow} />
        </Section>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Section title="Reseña analizada" description={`${pkg.review_versions.length} versión(es) preservada(s)`}
            actions={<span className="text-xs text-ink-3">{alert?.reinforced_preservation ? "Preservación reforzada activa" : ""}</span>}>
            <div className="mb-2 flex items-center gap-2 text-sm"><span className="font-medium">{"★".repeat(current?.rating ?? 0)}<span className="text-ink-3">{"★".repeat(5 - (current?.rating ?? 0))}</span></span></div>
            <blockquote className="rounded-lg bg-surface-2 px-4 py-3 text-sm leading-relaxed">{current?.text}</blockquote>
            {pkg.review_versions.length > 1 && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-ink-2">Versiones anteriores (evidencia preservada)</summary>
                <ul className="mt-2 space-y-2">
                  {(pkg.review_versions as unknown as { version: number; rating: number; text: string; recorded_at: string; text_sha256: string }[]).slice(0, -1).map((v) => (
                    <li key={v.version} className="rounded-lg border border-line p-3">
                      <div className="mb-1 flex justify-between text-xs text-ink-3"><span>v{v.version} · {v.rating}★ · {fmtDate(v.recorded_at, true)}</span><Hash value={v.text_sha256} /></div>
                      <p>{v.text}</p>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Section>

          <Section title="Señales y contribución al IPR" description="zᵢ = β₀ + Σ βⱼ·x̃ⱼ · rojo aumenta la prioridad, azul la reduce">
            <ContributionChart data={contrib} />
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[520px] text-xs">
                <thead className="text-left text-ink-3"><tr><th className="py-1.5 font-medium">Variable</th><th className="font-medium">Dimensión</th><th className="text-right font-medium">xⱼ</th><th className="text-right font-medium">βⱼ</th><th className="text-right font-medium">βⱼ·x̃ⱼ</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {a.feature_contributions.map((c) => (
                    <tr key={c.key}>
                      <td className="py-1.5"><span className="mono text-ink-3">{c.key.split("_")[0]}</span> {c.label}</td>
                      <td className="text-ink-3">{FEATURES.find((f) => f.key === c.key)?.dim}</td>
                      <td className="mono text-right">{c.value === null ? <span className="text-ink-3" title="Faltante: imputado con la media de entrenamiento (x̃ = 0)">faltante</span> : c.value.toFixed(3)}</td>
                      <td className="mono text-right text-ink-3">{c.beta.toFixed(3)}</td>
                      <td className="mono text-right">{c.contribution > 0 ? "+" : ""}{c.contribution.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title="Línea de tiempo reconstruida" description={`${pkg.timeline.length} eventos de evidencia · hora de Ecuador`}>
            <ol className="relative space-y-0">
              {pkg.timeline.map((e) => {
                const focal = e.review_id === a.review_id;
                return (
                  <li key={e.seq} className="grid grid-cols-[auto_1fr] gap-3">
                    <div className="flex flex-col items-center">
                      <GitCommitVertical className={`size-4 ${focal ? "text-[var(--lvl-critical)]" : "text-ink-3"}`} />
                      <span className="w-px flex-1 bg-line" />
                    </div>
                    <div className="pb-3">
                      <div className="flex flex-wrap items-center gap-x-2 text-sm">
                        <span className="mono text-xs text-ink-3">{fmtDate(e.ts, true)}</span>
                        <span className={focal ? "font-medium" : ""}>{ACTION_TEXT[e.type] ?? e.type}</span>
                        {e.user_hash && e.user_hash !== a.user_hash && <span className="text-xs text-ink-3">· otra cuenta <Hash value={e.user_hash} n={10} /></span>}
                      </div>
                      <div className="text-[11px] text-ink-3">seq {e.seq} · <Hash value={e.hash} n={16} /></div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </Section>

          <ConsistencyPanel contradictions={consistency.contradictions} groups={consistency.same_business ? [consistency.same_business] : []} focus={a.review_id} />
          <div className="grid gap-4 xl:grid-cols-2">
            {telemetry && <TelemetryPanel cov={telemetry} />}
            <LanguagePanel ec={ec} />
          </div>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="card p-4">
            <div className="label">Índice de Prioridad de Revisión</div>
            <div className="mt-2 flex items-end justify-between">
              <span className="text-4xl font-semibold tracking-tight tnum">{a.ipr.toFixed(1)}</span>
              <LevelBadge level={a.priority_level} size="md" />
            </div>
            <div className="mt-3"><ScoreBar value={a.ipr} label="IPR" /></div>
            <dl className="mt-4 grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-ink-3">pᵢ</dt><dd className="mono text-right">{a.probability_suspicious.toFixed(4)}</dd>
              <dt className="text-ink-3">Dimensiones correlacionadas</dt><dd className="mono text-right">{a.dimensions}/3</dd>
              <dt className="text-ink-3">model_version</dt><dd className="mono text-right">{a.model_version}</dd>
              <dt className="text-ink-3">preprocessing_version</dt><dd className="mono text-right">{a.preprocessing_version}</dd>
              <dt className="text-ink-3">threshold_version</dt><dd className="mono text-right">{a.threshold_version}</dd>
              <dt className="text-ink-3">Estado</dt><dd className="text-right">{STATUS_TEXT[String(alert?.status)] ?? "—"}</dd>
            </dl>
            {a.level_adjustment && <p className="mt-3 rounded-lg bg-surface-2 p-2.5 text-xs text-ink-2">{a.level_adjustment}</p>}
            <p className="mt-3 text-xs text-ink-3">{a.decision_notice}</p>
          </div>

          <PriorityHistory history={history} current={alert ? { ipr: Number(alert.ipr), level: String(alert.priority_level) } : null} escalation={escalation}
            reviewId={a.review_id} caseId={caseId} notice={priorityNotice} />
          <EscalationForm reviewId={a.review_id} caseId={caseId} back={`/alertas/${caseId}`} escalated={!!escalation} error={sp.esc_e ?? null} />

          <div className="card p-4">
            <div className="flex items-center justify-between"><div className="label">Calidad de la evidencia</div><EvidenceGrade grade={eq.grade} score={eq.score} /></div>
            <p className="mt-1 text-xs text-ink-2">{GRADE_TEXT[eq.grade]} · {eq.observed}/{eq.total} señales observadas · cobertura ponderada {Math.round(eq.weighted_coverage * 100)} %</p>
            <div className="mt-3 text-xs">
              <div className="flex justify-between"><span className="text-ink-3">IPR si las faltantes fueran 0 o 1</span><span className="mono">{eq.ipr_interval[0].toFixed(1)} – {eq.ipr_interval[1].toFixed(1)}</span></div>
              <div className="relative mt-1.5 h-1.5 rounded bg-surface-3">
                <div className="absolute h-1.5 rounded" style={{ left: `${eq.ipr_interval[0]}%`, width: `${Math.max(0.8, eq.interval_width)}%`, background: "var(--accent)", opacity: 0.45 }} />
                <div className="absolute -top-0.5 h-2.5 w-0.5 bg-ink" style={{ left: `${a.ipr}%` }} />
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-y-1 text-xs">
              {Object.entries(eq.components).flatMap(([k, v]) => [<dt key={`${k}-t`} className="text-ink-3">{k.replace("_", " ")}</dt>, <dd key={`${k}-v`} className="mono text-right">{Math.round(v * 100)} %</dd>])}
            </dl>
            {eq.missing.length > 0 && <p className="mt-2 text-[11px] text-ink-3">Faltantes: {eq.missing.map((m) => m.label).join(", ")}</p>}
            {eq.notes.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-ink-2">{eq.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            <p className="mt-2 text-[11px] text-ink-3">No modifica el IPR: indica cuánto se apoya en datos observados.</p>
          </div>

          <Section title="Investigación asistida por IA" description="El agente usa solo herramientas MCP; su dictamen pasa por las reglas R1–R10 y llega a revisión manual" actions={<Bot className="size-4 text-accent" />}>
            <InvestigateButton caseId={caseId} />
            {dossiers.length > 0 && (
              <ul className="mt-3 space-y-1.5 border-t border-line pt-3 text-[12px]">
                {dossiers.map((d) => (
                  <li key={d.investigation_id}>
                    <Link href={`/investigaciones/${d.investigation_id}`} className="flex items-center gap-2 hover:text-accent">
                      <span className="mono">{d.investigation_id}</span><LevelBadge level={d.suggested_priority} />
                      <span className="ml-auto text-ink-3">{d.status === "pending_review" ? "pendiente" : d.status === "endorsed" ? "respaldado" : "rechazado"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Evaluación de IA" actions={<Bot className="size-4 text-ink-3" />}>
            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between"><dt className="text-ink-3">Proveedor</dt><dd className="mono">{a.ai.provider}{a.ai.model ? ` · ${a.ai.model}` : ""}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-3">Texto generado/plantilla</dt><dd className="mono">{(a.ai.generated_likelihood ?? 0).toFixed(2)}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-3">PII redactada antes del envío</dt><dd className="mono">{a.ai.pii_redactions}</dd></div>
            </dl>
            {a.ai.rationale && <p className="mt-3 text-sm text-ink-2">“{a.ai.rationale}”</p>}
            {a.ai.injection_suspected && (
              <p className="mt-3 flex gap-2 rounded-lg border border-line p-2.5 text-xs"><AlertTriangle className="size-4 shrink-0" style={{ color: "var(--lvl-high)" }} />Se detectó un intento de inyección de instrucciones en el texto (OWASP LLM01). El texto se trató solo como dato.</p>
            )}
            {a.ai.error && <p className="mt-2 text-xs text-ink-3">{a.ai.error}</p>}
          </Section>

          <Section title="Integridad de la evidencia" actions={<Fingerprint className="size-4 text-ink-3" />}>
            <div className="flex items-center gap-2 text-sm font-medium">
              {pkg.integrity.evidence_intact ? <CheckCircle2 className="size-4" style={{ color: "var(--good)" }} /> : <XCircle className="size-4" style={{ color: "var(--lvl-critical)" }} />}
              {pkg.integrity.evidence_intact ? "Raíz de Merkle verificada" : "La evidencia no coincide"}
            </div>
            <dl className="mt-2 space-y-1 text-xs">
              <div className="flex justify-between gap-2"><dt className="text-ink-3">Registrada</dt><dd><Hash value={pkg.integrity.evidence_root_recorded} n={20} /></dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-3">Recalculada</dt><dd><Hash value={pkg.integrity.evidence_root_recomputed} n={20} /></dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-3">Hash del resultado</dt><dd><Hash value={a.output_hash} n={20} /></dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-3">Consultas MCP</dt><dd className="mono">{a.mcp_requests.length}</dd></div>
            </dl>
          </Section>

          <Section title="Revisión humana" description="Decisión documentada · no se aplican sanciones automáticas" actions={<ShieldCheck className="size-4 text-ink-3" />}>
            {(pkg.human_reviews as { id: string; reviewer: string; decision: Decision; justification: string; recorded_at: string; hash: string }[]).map((h) => (
              <div key={h.id} className="mb-3 rounded-lg border border-line p-3 text-sm">
                <div className="font-medium">{DECISIONS[h.decision]}</div>
                <p className="mt-1 text-ink-2">{h.justification}</p>
                <div className="mt-2 text-[11px] text-ink-3">{h.reviewer} · {fmtDate(h.recorded_at, true)} · <Hash value={h.hash} /></div>
              </div>
            ))}
            {sp.ok && <p className="mb-3 text-sm" style={{ color: "var(--good)" }}>Decisión registrada y encadenada.</p>}
            {!closed && (
              <form action={decide} className="space-y-3">
                <input type="hidden" name="case_id" value={caseId} />
                <div className="space-y-1.5">
                  <label className="label" htmlFor="decision">Decisión</label>
                  <select id="decision" name="decision" className="input" defaultValue="suspicious_monitor">
                    {Object.entries(DECISIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="label" htmlFor="justification">Justificación</label>
                  <textarea id="justification" name="justification" rows={3} minLength={15} required className="input" placeholder="Evidencia considerada y motivo de la decisión…" />
                </div>
                <label className="flex items-start gap-2 text-xs text-ink-2">
                  <input type="checkbox" name="train" className="mt-0.5" />
                  Incorporar al conjunto de revisión para un futuro reentrenamiento (no modifica el modelo en producción)
                </label>
                {sp.e && <p className="text-xs" style={{ color: "var(--lvl-critical)" }}>Justificación demasiado corta (mínimo 15 caracteres).</p>}
                <button className="btn-primary w-full justify-center">Registrar decisión</button>
              </form>
            )}
          </Section>

          <Section title="Moderación en Huequitas.com" description="Medidas reales sobre la reseña o la cuenta, proporcionales a la evidencia y reversibles" actions={<Gavel className="size-4 text-ink-3" />}>
            <CaseModeration caseId={caseId} me={session.user} isAdmin={session.role === "admin"} />
          </Section>

          <Section title="Cadena de custodia del caso">
            <ul className="space-y-2 text-xs">
              {custody.slice(-8).reverse().map((c) => (
                <li key={c.seq} className="flex justify-between gap-2"><span><span className="font-medium">{c.actor}</span> · {c.action.replaceAll("_", " ")}</span><span className="text-ink-3">{fmtDate(c.at)}</span></li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </>
  );
}
