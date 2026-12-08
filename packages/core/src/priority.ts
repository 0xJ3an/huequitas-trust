/**
 * Prioridad versionada, reevaluación retrospectiva y escalamiento independiente del IPR.
 *
 * - Versionado de prioridades. Cada cambio de prioridad de un caso es una versión nueva, inmutable y encadenada
 *   (priority_versions, solo inserción). La versión 1 es el IPR original del modelo y nunca se sobrescribe.
 *   El orden de las versiones también se conserva en alerts.original_ipr y original_level.
 * - Reevaluación retrospectiva. El IPR del modelo usa solo datos con marca temporal ≤ tᵢ, por eso es reproducible.
 *   La evidencia posterior se suma como ajuste explícito en la escala logit, sin reentrenar el modelo:
 *       IPR′ = 100·σ(zᵢ + Σ Δₖ),  Σ Δₖ acotado a [−1, +2].
 *   Evidencias posteriores consideradas:
 *     - contradicciones de la cuenta
 *     - copias posteriores del texto por otras cuentas
 *     - ráfaga posterior de la misma cuenta
 *     - cuentas vinculadas confirmadas o alertadas
 *     - duplicados sobre el mismo negocio
 *     - decisiones exculpatorias, que restan prioridad
 *   Se crea una versión solo cuando cambia el conjunto de evidencias.
 * - Escalamiento humano. Un analista puede abrir o escalar una investigación por evidencias adicionales aunque el IPR sea bajo.
 *   El escalamiento no modifica el IPR: fija un nivel operativo propio, justificado, con evidencias citadas y auditado.
 */
import { canonicalJson, newId, sha256 } from "./crypto.ts";
import { all, get, run, tx } from "./db.ts";
import { appendSystemEvent, appendCustodyInTx } from "./events.ts";
import { activeThresholds, LEVEL_ORDER, levelFor, round, sigmoid, type PriorityLevel } from "./model.ts";
import { cosineSimilarity } from "./text.ts";
import { userConsistency } from "./consistency.ts";

export type PrioritySource = "modelo_inicial" | "reanalisis_modelo" | "reevaluacion_retrospectiva" | "escalamiento_humano" | "desescalamiento_humano";
export const SOURCE_TEXT: Record<PrioritySource, string> = {
  modelo_inicial: "IPR original del modelo", reanalisis_modelo: "Reanálisis del modelo (nueva versión de la reseña o del modelo)",
  reevaluacion_retrospectiva: "Reevaluación retrospectiva por evidencia nueva", escalamiento_humano: "Escalamiento humano independiente del IPR",
  desescalamiento_humano: "Fin del escalamiento humano",
};

export interface PriorityVersion {
  version_id: string; case_id: string; review_id: string; version: number; created_at: string; source: PrioritySource;
  ipr: number | null; level: PriorityLevel; model_ipr: number | null; analysis_id: string | null; model_version: string | null;
  reason: string; evidence: RetroEvidence[] | EscalationEvidence[] | Record<string, unknown>[]; fingerprint: string | null; actor: string; prev_hash: string; hash: string;
}
export interface RetroEvidence { key: string; kind: string; delta: number; detail: string; at: string; refs: string[] }
export interface EscalationEvidence { kind: "evento" | "caso" | "resena" | "cuenta" | "externa"; ref: string; note: string }

const GENESIS = "0".repeat(64);
const logit = (p: number) => { const q = Math.min(1 - 1e-9, Math.max(1e-9, p)); return Math.log(q / (1 - q)); };

export async function priorityHistory(caseId: string): Promise<PriorityVersion[]> {
  const rows = await all<Record<string, unknown>>("SELECT * FROM priority_versions WHERE case_id=? ORDER BY version", caseId);
  return rows.map((r) => ({ ...(r as unknown as PriorityVersion), version: Number(r.version), ipr: r.ipr === null ? null : Number(r.ipr), model_ipr: r.model_ipr === null ? null : Number(r.model_ipr), evidence: JSON.parse(String(r.evidence)) }));
}

/** Verifica el encadenamiento de las versiones de un caso. */
export async function verifyPriorityChain(caseId: string) {
  const vs = await priorityHistory(caseId);
  let prev = GENESIS;
  for (const v of vs) {
    const { version_id, hash, prev_hash, ...body } = v;
    if (prev_hash !== prev || sha256(prev + canonicalJson({ ...body, version_id })) !== hash) return { ok: false, broken_at: v.version, versions: vs.length };
    prev = hash;
  }
  return { ok: true, broken_at: null, versions: vs.length };
}

/** Añade una versión (dentro o fuera de transacción) y actualiza la vista operativa del caso. */
export async function appendPriorityVersion(v: Omit<PriorityVersion, "version_id" | "version" | "created_at" | "prev_hash" | "hash"> & { created_at?: string }) {
  const last = await get<{ version: number; hash: string }>("SELECT version, hash FROM priority_versions WHERE case_id=? ORDER BY version DESC LIMIT 1", v.case_id);
  const body = {
    case_id: v.case_id, review_id: v.review_id, version: (last ? Number(last.version) : 0) + 1, created_at: v.created_at ?? new Date().toISOString(),
    source: v.source, ipr: v.ipr === null ? null : round(v.ipr, 2), level: v.level, model_ipr: v.model_ipr === null ? null : round(v.model_ipr, 2),
    analysis_id: v.analysis_id, model_version: v.model_version, reason: v.reason, evidence: v.evidence, fingerprint: v.fingerprint, actor: v.actor,
  };
  const version_id = newId("prv");
  const prev_hash = last?.hash ?? GENESIS;
  const hash = sha256(prev_hash + canonicalJson({ ...body, version_id }));
  await run(`INSERT INTO priority_versions(version_id,case_id,review_id,version,created_at,source,ipr,level,model_ipr,analysis_id,model_version,reason,evidence,fingerprint,actor,prev_hash,hash)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    version_id, body.case_id, body.review_id, body.version, body.created_at, body.source, body.ipr, body.level, body.model_ipr, body.analysis_id,
    body.model_version, body.reason, JSON.stringify(body.evidence), body.fingerprint, body.actor, prev_hash, hash);
  return { ...body, version_id, prev_hash, hash };
}

/**
 * Registra la prioridad que produce un análisis del modelo. La llama persistAnalysis dentro de su transacción.
 * La primera versión queda como IPR original. Las siguientes son reanálisis.
 */
export async function recordModelPriority(a: { case_id: string; review_id: string; analysis_id: string; ipr: number; priority_level: PriorityLevel; model_version: string; created_at: string; review_version: number }) {
  const first = !(await get("SELECT 1 AS x FROM priority_versions WHERE case_id=?", a.case_id));
  const pv = await appendPriorityVersion({
    case_id: a.case_id, review_id: a.review_id, source: first ? "modelo_inicial" : "reanalisis_modelo", ipr: a.ipr, level: a.priority_level, model_ipr: a.ipr,
    analysis_id: a.analysis_id, model_version: a.model_version, created_at: a.created_at, fingerprint: null, actor: "servicio-analitico",
    reason: first ? `IPR calculado con datos ≤ tᵢ (modelo ${a.model_version}).` : `Nuevo análisis (versión ${a.review_version} de la reseña, modelo ${a.model_version}). El IPR original se conserva en la versión 1.`,
    evidence: [],
  });
  await run(`UPDATE alerts SET model_ipr=?, priority_version=?, priority_source=?,
       original_ipr=COALESCE(original_ipr, ?), original_level=COALESCE(original_level, ?) WHERE case_id=?`,
    a.ipr, pv.version, pv.source, a.ipr, a.priority_level, a.case_id);
  return pv;
}

// ---------------------------------------------------------------- Reevaluación retrospectiva

const MAX_UP = 2, MAX_DOWN = -1;

/** Reúne la evidencia posterior a tᵢ para una reseña y calcula el ajuste propuesto. */
export async function retrospectiveEvidence(reviewId: string) {
  const a = await get<{ analysis_id: string; case_id: string; user_hash: string; business_hash: string; probability: number; ipr: number; priority_level: string; created_at: string; dimensions: number; model_version: string }>(
    `SELECT analysis_id, case_id, user_hash, business_hash, probability, ipr, priority_level, created_at, dimensions, model_version FROM analyses WHERE review_id=? ORDER BY created_at DESC LIMIT 1`, reviewId);
  const r = await get<{ text: string; created_at: string; user_hash: string; business_hash: string }>("SELECT text, created_at, user_hash, business_hash FROM reviews WHERE review_id=?", reviewId);
  if (!a || !r) return null;
  const t = r.created_at;
  const ev: RetroEvidence[] = [];

  // 1. Contradicciones de la cuenta que involucran a la reseña (o duplicados sobre el mismo negocio)
  const cons = await userConsistency(r.user_hash);
  for (const c of cons.contradictions.filter((c) => c.reviews.includes(reviewId))) {
    const d = c.severity === "alta" ? 0.8 : c.severity === "media" ? 0.4 : 0.15;
    ev.push({ key: `contradiccion:${c.type}:${c.reviews.join("+")}`, kind: "Contradicción de la cuenta", delta: d, detail: `${c.label}: ${c.explanation}`, at: c.at, refs: c.reviews });
  }
  const grp = cons.same_business.find((g) => g.reviews.some((x) => x.review_id === reviewId));
  for (const p of grp?.pairs.filter((p) => p.b === reviewId || p.a === reviewId) ?? []) {
    if (p.class === "duplicado") ev.push({ key: `duplicado:${p.a}+${p.b}`, kind: "Duplicado sobre el mismo negocio", delta: 0.4, detail: p.reason, at: t, refs: [p.a, p.b] });
    if (p.class === "experiencias_diferentes") ev.push({ key: `revisita:${p.a}+${p.b}`, kind: "Visitas distintas verificadas", delta: -0.2, detail: p.reason, at: t, refs: [p.a, p.b] });
  }

  // 2. Copias posteriores del texto por otras cuentas
  if (r.text.length >= 30) {
    const later = await all<{ review_id: string; text: string; created_at: string }>(
      "SELECT review_id, text, created_at FROM reviews WHERE created_at > ? AND user_hash <> ? ORDER BY created_at LIMIT 400", t, r.user_hash);
    const copies = later.filter((x) => cosineSimilarity(r.text, x.text) >= 0.85);
    if (copies.length) ev.push({ key: `copias:${copies.map((c) => c.review_id).sort().join(",")}`, kind: "Texto copiado después por otras cuentas", delta: Math.min(1, 0.5 * copies.length),
      detail: `${copies.length} reseña(s) posteriores de otras cuentas reproducen este texto (similitud ≥ 0,85).`, at: copies.at(-1)!.created_at, refs: copies.map((c) => c.review_id) });
  }

  // 3. Ráfaga posterior de la misma cuenta (tᵢ, tᵢ + 24 h]
  const burst = await all<{ review_id: string; created_at: string }>("SELECT review_id, created_at FROM reviews WHERE user_hash=? AND created_at > ? AND created_at <= ? ORDER BY created_at",
    r.user_hash, t, new Date(Date.parse(t) + 24 * 3600_000).toISOString());
  if (burst.length >= 3) ev.push({ key: `rafaga:${burst.length >= 6 ? "6+" : "3+"}`, kind: "Ráfaga posterior de la cuenta", delta: burst.length >= 6 ? 0.8 : 0.4,
    detail: `La cuenta publicó ${burst.length} reseñas en las 24 h siguientes.`, at: burst.at(-1)!.created_at, refs: burst.map((b) => b.review_id) });

  // 4. Cuentas vinculadas (dispositivo o red compartidos) con decisiones o alertas posteriores
  const linked = await all<{ user_hash: string }>(
    `SELECT DISTINCT s2.user_hash FROM sessions s1 JOIN sessions s2 ON (s2.device_hash=s1.device_hash OR s2.net_hash=s1.net_hash)
      WHERE s1.user_hash=? AND s2.user_hash IS NOT NULL AND s2.user_hash<>? LIMIT 50`, r.user_hash, r.user_hash);
  if (linked.length) {
    const ids = linked.map((l) => l.user_hash);
    const confirmed = await all<{ case_id: string; recorded_at: string }>(
      `SELECT h.case_id, h.recorded_at FROM human_reviews h JOIN alerts al ON al.case_id=h.case_id
        WHERE al.user_hash IN (${ids.map(() => "?").join(",")}) AND h.decision='manipulation_confirmed' AND h.recorded_at > ?`, ...ids, t);
    if (confirmed.length) ev.push({ key: `vinculada_confirmada:${confirmed.map((c) => c.case_id).sort().join(",")}`, kind: "Cuenta vinculada con manipulación confirmada", delta: 1,
      detail: `${confirmed.length} caso(s) de cuentas que comparten dispositivo o red fueron confirmados por revisión humana después de esta reseña.`, at: confirmed.at(-1)!.recorded_at, refs: confirmed.map((c) => c.case_id) });
    const alerted = await all<{ case_id: string; created_at: string }>(
      `SELECT case_id, created_at FROM alerts WHERE user_hash IN (${ids.map(() => "?").join(",")}) AND priority_level IN ('high','critical') AND created_at > ?`, ...ids, t);
    if (alerted.length && !confirmed.length) ev.push({ key: `vinculada_alertada:${alerted.length}`, kind: "Cuentas vinculadas alertadas después", delta: 0.4,
      detail: `${alerted.length} alerta(s) alta(s) o crítica(s) posteriores en cuentas vinculadas.`, at: alerted.at(-1)!.created_at, refs: alerted.map((x) => x.case_id) });
  }

  // 5. Evidencia exculpatoria: otros casos de la misma cuenta declarados legítimos después de tᵢ
  const legit = await all<{ case_id: string; recorded_at: string }>(
    `SELECT h.case_id, h.recorded_at FROM human_reviews h JOIN alerts al ON al.case_id=h.case_id
      WHERE al.user_hash=? AND al.review_id<>? AND h.decision='legitimate' AND h.recorded_at > ?`, r.user_hash, reviewId, t);
  if (legit.length) ev.push({ key: `legitima:${legit.map((l) => l.case_id).sort().join(",")}`, kind: "Otros casos de la cuenta declarados legítimos", delta: -0.3 * Math.min(2, legit.length),
    detail: `${legit.length} caso(s) de la misma cuenta se revisaron después y resultaron legítimos.`, at: legit.at(-1)!.recorded_at, refs: legit.map((l) => l.case_id) });

  const raw = ev.reduce((s, e) => s + e.delta, 0);
  const delta = Math.max(MAX_DOWN, Math.min(MAX_UP, raw));
  const z = logit(Number(a.probability));
  const ipr = round(100 * sigmoid(z + delta), 1);
  const thr = await activeThresholds();
  let level = levelFor(ipr, thr);
  // La evidencia retrospectiva fuerte cuenta como una dimensión adicional para el tope de la Tabla 22
  const dims = Number(a.dimensions) + (delta >= 0.8 ? 1 : 0);
  const cap: PriorityLevel = dims >= 3 ? "critical" : dims === 2 ? "high" : "medium";
  if (LEVEL_ORDER.indexOf(level) > LEVEL_ORDER.indexOf(cap)) level = cap;
  const fingerprint = sha256(ev.map((e) => e.key).sort().join("|"));
  return { analysis: a, evidence: ev, raw_delta: round(raw, 3), delta: round(delta, 3), ipr, level, fingerprint, model_ipr: Number(a.ipr), cutoff: t };
}

/** Aplica la reevaluación si el conjunto de evidencias cambió desde la última versión retrospectiva. */
export async function reevaluateCase(reviewId: string, actor = "sistema:reevaluacion") {
  const rx = await retrospectiveEvidence(reviewId);
  if (!rx) return null;
  const caseId = rx.analysis.case_id;
  const lastRetro = await get<{ fingerprint: string | null }>("SELECT fingerprint FROM priority_versions WHERE case_id=? AND source='reevaluacion_retrospectiva' ORDER BY version DESC LIMIT 1", caseId);
  const lastModel = await get<{ created_at: string }>("SELECT created_at FROM priority_versions WHERE case_id=? AND source IN ('modelo_inicial','reanalisis_modelo') ORDER BY version DESC LIMIT 1", caseId);
  const lastRetroAt = await get<{ created_at: string }>("SELECT created_at FROM priority_versions WHERE case_id=? AND source='reevaluacion_retrospectiva' ORDER BY version DESC LIMIT 1", caseId);
  const modelNewer = !!lastModel && (!lastRetroAt || lastModel.created_at > lastRetroAt.created_at);
  const emptyNow = rx.evidence.length === 0;
  // Sin evidencia nueva y sin versión retrospectiva previa → nada que versionar
  if (emptyNow && !lastRetro) return { changed: false, ...rx };
  if (lastRetro?.fingerprint === rx.fingerprint && !modelNewer) return { changed: false, ...rx };
  if (emptyNow && modelNewer) return { changed: false, ...rx };

  return tx(async () => {
    const pv = await appendPriorityVersion({
      case_id: caseId, review_id: reviewId, source: "reevaluacion_retrospectiva", ipr: rx.ipr, level: rx.level, model_ipr: rx.model_ipr,
      analysis_id: rx.analysis.analysis_id, model_version: rx.analysis.model_version, fingerprint: rx.fingerprint, actor, evidence: rx.evidence,
      reason: emptyNow ? "La evidencia posterior que motivó la reevaluación ya no está presente: la prioridad vuelve al IPR del modelo."
        : `IPR′ = 100·σ(zᵢ ${rx.delta >= 0 ? "+" : "−"} ${Math.abs(rx.delta).toFixed(2)}) por ${rx.evidence.length} evidencia(s) que el IPR original no contemplaba (posteriores a tᵢ o de coherencia entre reseñas de la cuenta)${rx.raw_delta !== rx.delta ? ` (ajuste acotado desde ${rx.raw_delta.toFixed(2)})` : ""}.`,
    });
    const existing = await get<{ status: string }>("SELECT status FROM alerts WHERE case_id=?", caseId);
    const alertable = LEVEL_ORDER.indexOf(rx.level) >= LEVEL_ORDER.indexOf("medium");
    if (existing) {
      await run(`UPDATE alerts SET ipr=?, priority_level=?, priority_version=?, priority_source=?, updated_at=?,
           human_review_required=CASE WHEN ? THEN 1 ELSE human_review_required END,
           status=CASE WHEN status='closed' AND ? THEN 'reopened' ELSE status END WHERE case_id=?`,
        rx.ipr, rx.level, pv.version, pv.source, pv.created_at, alertable ? 1 : 0, alertable && rx.delta > 0 ? 1 : 0, caseId);
    } else if (alertable) {
      await run(`INSERT INTO alerts(case_id,review_id,user_hash,business_hash,analysis_id,priority_level,ipr,status,human_review_required,created_at,updated_at,original_ipr,original_level,model_ipr,priority_version,priority_source)
           VALUES (?,?,?,?,?,?,?,'open',1,?,?,?,?,?,?,?)`,
        caseId, reviewId, rx.analysis.user_hash, rx.analysis.business_hash, rx.analysis.analysis_id, rx.level, rx.ipr, pv.created_at, pv.created_at,
        rx.model_ipr, rx.analysis.priority_level, rx.model_ipr, pv.version, pv.source);
    }
    await appendSystemEvent("ai.reevaluation", { user_hash: rx.analysis.user_hash, business_hash: rx.analysis.business_hash, review_id: reviewId },
      { case_id: caseId, version: pv.version, model_ipr: rx.model_ipr, ipr: rx.ipr, level: rx.level, delta: rx.delta, evidence: rx.evidence.map((e) => e.key) });
    return { changed: true, version: pv.version, ...rx };
  });
}

/** Barrido: reevalúa los casos con actividad relacionada posterior a su última versión (planificador). */
export async function retrospectiveSweep(opts: { limit?: number; actor?: string } = {}) {
  const since = new Date(Date.now() - 90 * 86400_000).toISOString();
  const rows = await all<{ review_id: string }>(
    `SELECT DISTINCT a.review_id FROM analyses a WHERE a.created_at >= ? ORDER BY a.review_id LIMIT ?`, since, opts.limit ?? 500);
  let changed = 0;
  for (const r of rows) {
    const out = await reevaluateCase(r.review_id, opts.actor).catch(() => null);
    if (out?.changed) changed++;
  }
  return { checked: rows.length, changed };
}

let lastSweep = 0;
export async function retrospectiveSweepIfDue(minutes = Number(process.env.REEVALUATION_INTERVAL_MIN ?? 30)) {
  if (!(minutes > 0) || Date.now() - lastSweep < minutes * 60_000) return null;
  lastSweep = Date.now();
  return retrospectiveSweep();
}

// ---------------------------------------------------------------- Escalamiento independiente del IPR

export const ESCALATION_LEVELS: PriorityLevel[] = ["medium", "high", "critical"];

/**
 * Abre o escala una investigación por decisión humana, aunque el IPR no la haya priorizado.
 * Requiere una justificación (≥ 30 caracteres) y al menos una evidencia citada. No modifica el IPR del modelo.
 */
export async function escalateCase(input: { review_id: string; level: PriorityLevel; justification: string; evidence: EscalationEvidence[]; actor: string }) {
  const justification = input.justification.trim().slice(0, 2000);
  if (!ESCALATION_LEVELS.includes(input.level)) throw new Error("Nivel de escalamiento no válido");
  if (justification.length < 30) throw new Error("La justificación debe tener al menos 30 caracteres");
  const evidence = input.evidence.filter((e) => e.ref.trim() || e.note.trim()).slice(0, 20).map((e) => ({ kind: e.kind, ref: e.ref.trim().slice(0, 200), note: e.note.trim().slice(0, 500) }));
  if (!evidence.length) throw new Error("Cite al menos una evidencia adicional (evento, caso, reseña, cuenta o evidencia externa)");
  // Las referencias internas deben existir
  for (const e of evidence) {
    const ok = e.kind === "externa" ? e.note.length >= 10
      : e.kind === "evento" ? /^\d+$/.test(e.ref) && !!(await get("SELECT 1 AS x FROM events WHERE seq=?", Number(e.ref)))
      : e.kind === "caso" ? !!(await get("SELECT 1 AS x FROM alerts WHERE case_id=?", e.ref))
      : e.kind === "resena" ? !!(await get("SELECT 1 AS x FROM reviews WHERE review_id=?", e.ref))
      : !!(await get("SELECT 1 AS x FROM users WHERE user_hash=?", e.ref));
    if (!ok) throw new Error(`Evidencia no verificable: ${e.kind} ${e.ref || "(sin referencia)"}${e.kind === "externa" ? " — describa la evidencia externa (≥ 10 caracteres)" : ""}`);
  }
  const r = await get<{ review_id: string; user_hash: string; business_hash: string }>("SELECT review_id, user_hash, business_hash FROM reviews WHERE review_id=?", input.review_id);
  if (!r) throw new Error("Reseña inexistente");
  const a = await get<{ analysis_id: string; case_id: string; ipr: number; priority_level: string; model_version: string }>(
    "SELECT analysis_id, case_id, ipr, priority_level, model_version FROM analyses WHERE review_id=? ORDER BY created_at DESC LIMIT 1", r.review_id);
  const caseId = a?.case_id ?? `CASE-${r.review_id.slice(4, 14).toUpperCase()}`;
  const now = new Date().toISOString();
  return tx(async () => {
    const pv = await appendPriorityVersion({
      case_id: caseId, review_id: r.review_id, source: "escalamiento_humano", ipr: a ? Number(a.ipr) : null, level: input.level, model_ipr: a ? Number(a.ipr) : null,
      analysis_id: a?.analysis_id ?? null, model_version: a?.model_version ?? null, fingerprint: null, actor: input.actor, evidence,
      reason: `Escalamiento humano a «${input.level}» independiente del IPR${a ? ` (IPR del modelo ${Number(a.ipr).toFixed(1)}, sin modificar)` : " (reseña sin análisis del modelo)"}: ${justification}`,
    });
    const existing = await get("SELECT 1 AS x FROM alerts WHERE case_id=?", caseId);
    if (existing) {
      await run(`UPDATE alerts SET escalated=1, escalation_level=?, escalation_reason=?, escalated_by=?, escalated_at=?, human_review_required=1, updated_at=?,
           priority_version=?, priority_source=?, status=CASE WHEN status='closed' THEN 'reopened' ELSE status END WHERE case_id=?`,
        input.level, justification, input.actor, now, now, pv.version, pv.source, caseId);
    } else {
      await run(`INSERT INTO alerts(case_id,review_id,user_hash,business_hash,analysis_id,priority_level,ipr,status,human_review_required,created_at,updated_at,
           original_ipr,original_level,model_ipr,priority_version,priority_source,escalated,escalation_level,escalation_reason,escalated_by,escalated_at)
           VALUES (?,?,?,?,?,?,?,'open',1,?,?,?,?,?,?,?,1,?,?,?,?)`,
        caseId, r.review_id, r.user_hash, r.business_hash, a?.analysis_id ?? "sin-analisis", a?.priority_level ?? "none", a ? Number(a.ipr) : 0, now, now,
        a ? Number(a.ipr) : null, a?.priority_level ?? null, a ? Number(a.ipr) : null, pv.version, pv.source, input.level, justification, input.actor, now);
    }
    await appendSystemEvent("human.escalation", { user_hash: r.user_hash, business_hash: r.business_hash, review_id: r.review_id },
      { case_id: caseId, level: input.level, version: pv.version, evidence: evidence.map((e) => `${e.kind}:${e.ref}`), model_ipr: a ? Number(a.ipr) : null });
    await appendCustodyInTx(caseId, r.user_hash, input.actor, "escalamiento_humano", "Investigación humana justificada por evidencias adicionales", { level: input.level, version: pv.version, evidence });
    return { case_id: caseId, version: pv.version };
  });
}

/** Retira el escalamiento (queda versionado); el caso vuelve a su prioridad por IPR. */
export async function deescalateCase(caseId: string, actor: string, justification: string) {
  const j = justification.trim().slice(0, 2000);
  if (j.length < 15) throw new Error("Justifique el fin del escalamiento (≥ 15 caracteres)");
  const al = await get<{ review_id: string; user_hash: string; ipr: number; priority_level: string; escalated: number | null; model_ipr: number | null }>(
    "SELECT review_id, user_hash, ipr, priority_level, escalated, model_ipr FROM alerts WHERE case_id=?", caseId);
  if (!al || !al.escalated) throw new Error("El caso no está escalado");
  return tx(async () => {
    const pv = await appendPriorityVersion({
      case_id: caseId, review_id: al.review_id, source: "desescalamiento_humano", ipr: Number(al.ipr), level: al.priority_level as PriorityLevel, model_ipr: al.model_ipr,
      analysis_id: null, model_version: null, fingerprint: null, actor, evidence: [], reason: `Fin del escalamiento humano: ${j}`,
    });
    await run("UPDATE alerts SET escalated=0, priority_version=?, priority_source=?, updated_at=? WHERE case_id=?", pv.version, pv.source, pv.created_at, caseId);
    await appendCustodyInTx(caseId, al.user_hash, actor, "desescalamiento_humano", "Fin del escalamiento humano", { version: pv.version, justification: j });
    return { case_id: caseId, version: pv.version };
  });
}

/** Nivel operativo efectivo: el mayor entre el nivel por IPR y el escalamiento humano vigente. */
export function effectiveLevel(level: string, escalated: number | null | undefined, escalationLevel: string | null | undefined): PriorityLevel {
  const l = level as PriorityLevel;
  if (!escalated || !escalationLevel) return l;
  return LEVEL_ORDER.indexOf(escalationLevel as PriorityLevel) > LEVEL_ORDER.indexOf(l) ? (escalationLevel as PriorityLevel) : l;
}

/**
 * Backfill idempotente: los casos analizados antes del versionado reciben su historial desde los análisis guardados
 * (el primero como IPR original y los posteriores como reanálisis). No modifica ningún análisis.
 */
export async function backfillPriorityVersions(limit = 2000) {
  const cases = await all<{ case_id: string }>(
    `SELECT DISTINCT a.case_id FROM analyses a WHERE NOT EXISTS (SELECT 1 FROM priority_versions p WHERE p.case_id=a.case_id) LIMIT ?`, limit);
  for (const c of cases) {
    const as = await all<{ analysis_id: string; review_id: string; ipr: number; priority_level: PriorityLevel; model_version: string; created_at: string; review_version: number }>(
      "SELECT analysis_id, review_id, ipr, priority_level, model_version, created_at, review_version FROM analyses WHERE case_id=? ORDER BY created_at", c.case_id);
    await tx(async () => {
      for (const a of as) await recordModelPriority({ case_id: c.case_id, review_id: a.review_id, analysis_id: a.analysis_id, ipr: Number(a.ipr), priority_level: a.priority_level,
        model_version: a.model_version, created_at: a.created_at, review_version: Number(a.review_version) });
    });
  }
  return { cases: cases.length };
}

let backfilled = false;
/** Tarea del planificador: backfill una vez por proceso y luego barrido retrospectivo periódico. */
export async function priorityMaintenance() {
  if (!backfilled) { backfilled = true; await backfillPriorityVersions(); }
  return retrospectiveSweepIfDue();
}
