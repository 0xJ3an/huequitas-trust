/**
 * Fase 6–7: persistencia del resultado analítico versionado, generación de alertas,
 * preservación de evidencia (raíz de Merkle) y registro de la revisión humana.
 */
import { canonicalJson, hashObject, merkleRoot, newId, sha256 } from "./crypto.ts";
import { all, get, parseJson, run, tx } from "./db.ts";
import { appendSystemEvent, recordCustody, rowToEvent, type StoredEvent } from "./events.ts";
import type { FeatureDetail, TextSignals } from "./features.ts";
import { LEVEL_ORDER, type PriorityLevel, type Prediction } from "./model.ts";
import { recordModelPriority, reevaluateCase } from "./priority.ts";

export const DECISION_NOTICE = "El IPR prioriza revisión; no confirma automáticamente fraude.";

export interface AiAssessment {
  provider: string;
  model: string | null;
  polarity: number | null;
  extremity: number | null;
  inconsistency: number | null;
  generated_likelihood: number | null;
  rationale: string | null;
  injection_suspected: boolean;
  injection_patterns: string[];
  pii_redactions: number;
  latency_ms: number | null;
  error: string | null;
}

export interface AnalysisRecord {
  analysis_id: string;
  case_id: string;
  review_id: string;
  review_version: number;
  user_hash: string;
  business_hash: string;
  created_at: string;
  features: FeatureDetail & { evidence_seqs: number[] };
  probability_suspicious: number;
  ipr: number;
  model_level: PriorityLevel;
  priority_level: PriorityLevel;
  level_adjustment: string | null;
  model_version: string;
  preprocessing_version: string;
  threshold_version: string;
  main_signals: string[];
  feature_contributions: Prediction["contributions"];
  ai: AiAssessment;
  dimensions: number;
  mcp_requests: string[];
  evidence_root: string;
  output_hash: string;
  recommended_action: string;
  decision_notice: string;
}

export const caseIdFor = (reviewId: string) => `CASE-${reviewId.slice(4, 14).toUpperCase()}`;

/**
 * Validación de evidencia por nivel (Tabla 22): el nivel final no puede superar lo que la
 * evidencia correlacionada respalda. Crítica ⇒ ≥3 dimensiones o campaña coordinada; Alta ⇒ ≥2.
 * Una alerta sin evidencia suficiente queda en prioridad media con revisión humana.
 */
export function evidenceCap(level: PriorityLevel, dims: number, coordinated: boolean): { level: PriorityLevel; reason: string | null } {
  const cap: PriorityLevel = dims >= 3 || coordinated ? "critical" : dims === 2 ? "high" : "medium";
  if (LEVEL_ORDER.indexOf(level) > LEVEL_ORDER.indexOf(cap)) {
    return { level: cap, reason: `Nivel del modelo "${level}" limitado a "${cap}": ${dims} dimensión(es) correlacionada(s) respaldan la alerta (Tabla 22).` };
  }
  return { level, reason: null };
}

function recommendedAction(level: PriorityLevel): string {
  switch (level) {
    case "critical": return "Escalar con paquete forense completo y revisión humana prioritaria.";
    case "high": return "Priorizar revisión humana y preservar línea de tiempo asociada.";
    case "medium": return "Revisión humana; verificar si la señal se repite.";
    case "low": return "Mantener observación; sin acción.";
    default: return "Sin acción requerida.";
  }
}

/** Selecciona los eventos que respaldan el caso (sesión + actividad del usuario ±24 h + ventana del negocio). */
export async function collectEvidenceEvents(reviewId: string, userHash: string, businessHash: string, sessionId: string | null, centerIso: string): Promise<StoredEvent[]> {
  const c = Date.parse(centerIso);
  const lo = new Date(c - 24 * 3600_000).toISOString();
  const hi = new Date(c + 24 * 3600_000).toISOString();
  const rows = await all<Record<string, unknown>>(
    `SELECT * FROM events WHERE
        (session_id = ?)
     OR (user_hash = ? AND ts BETWEEN ? AND ?)
     OR (review_id = ?)
     OR (business_hash = ? AND type IN ('review.create','review.edit','review.delete') AND ts BETWEEN ? AND ?)
     ORDER BY ts, seq LIMIT 1000`,
    sessionId ?? "__none__", userHash, lo, hi, reviewId, businessHash, lo, hi);
  return rows.map(rowToEvent);
}

export interface PersistInput {
  review_id: string;
  review_version: number;
  user_hash: string;
  business_hash: string;
  session_id: string | null;
  review_created_at: string;
  features: FeatureDetail;
  text: TextSignals;
  ai: AiAssessment;
  prediction: Prediction;
  model_version: string;
  preprocessing_version: string;
  threshold_version: string;
  mcp_requests: string[];
  requesting_component: string;
}

export async function persistAnalysis(inp: PersistInput): Promise<AnalysisRecord> {
  const case_id = caseIdFor(inp.review_id);
  const coordinated = (inp.features.vector.x7_business_activity_concentration ?? 0) >= 0.6 && (inp.features.vector.x8_account_relationship_signal ?? 0) >= 0.5;
  const capped = evidenceCap(inp.prediction.level, inp.features.dimensions.count, coordinated);
  const evidence = await collectEvidenceEvents(inp.review_id, inp.user_hash, inp.business_hash, inp.session_id, inp.review_created_at);
  const evidence_root = merkleRoot(evidence.map((e) => e.hash));
  const main_signals = inp.prediction.contributions
    .filter((c) => c.contribution > 0.25 && (c.value ?? 0) >= 0.5)
    .sort((a, b) => b.contribution - a.contribution)
    .slice(0, 4)
    .map((c) => c.label.toLowerCase());
  if (inp.ai.injection_suspected) main_signals.push("intento de inyección de instrucciones en el texto");

  const body = {
    case_id, review_id: inp.review_id, review_version: inp.review_version,
    model_version: inp.model_version, preprocessing_version: inp.preprocessing_version, threshold_version: inp.threshold_version,
    features: inp.features.vector, probability_suspicious: inp.prediction.probability, ipr: inp.prediction.ipr,
    priority_level: capped.level, evidence_root,
  };
  const output_hash = hashObject(body);
  const rec: AnalysisRecord = {
    analysis_id: newId("ana"), case_id, review_id: inp.review_id, review_version: inp.review_version, user_hash: inp.user_hash,
    business_hash: inp.business_hash, created_at: new Date().toISOString(),
    features: { ...inp.features, evidence_seqs: evidence.map((e) => e.seq) },
    probability_suspicious: inp.prediction.probability, ipr: inp.prediction.ipr, model_level: inp.prediction.level,
    priority_level: capped.level, level_adjustment: capped.reason,
    model_version: inp.model_version, preprocessing_version: inp.preprocessing_version, threshold_version: inp.threshold_version,
    main_signals, feature_contributions: inp.prediction.contributions, ai: inp.ai, dimensions: inp.features.dimensions.count,
    mcp_requests: inp.mcp_requests, evidence_root, output_hash,
    recommended_action: recommendedAction(capped.level), decision_notice: DECISION_NOTICE,
  };

  await tx(async () => {
    await run(`INSERT INTO analyses(analysis_id,case_id,review_id,review_version,user_hash,business_hash,created_at,features,probability,ipr,priority_level,model_version,preprocessing_version,threshold_version,main_signals,contributions,ai,dimensions,mcp_requests,evidence_root,output_hash)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      rec.analysis_id, case_id, rec.review_id, rec.review_version, rec.user_hash, rec.business_hash, rec.created_at,
      JSON.stringify({ ...rec.features, model_level: rec.model_level, level_adjustment: rec.level_adjustment }),
      rec.probability_suspicious, rec.ipr, rec.priority_level, rec.model_version, rec.preprocessing_version, rec.threshold_version,
      JSON.stringify(main_signals), JSON.stringify(rec.feature_contributions), JSON.stringify(rec.ai), rec.dimensions,
      JSON.stringify(rec.mcp_requests), evidence_root, output_hash);

    const humanRequired = rec.priority_level === "high" || rec.priority_level === "critical" ? 1 : rec.priority_level === "medium" ? 1 : 0;
    if (LEVEL_ORDER.indexOf(rec.priority_level) >= LEVEL_ORDER.indexOf("medium")) {
      const existing = await get<{ status: string }>("SELECT status FROM alerts WHERE case_id=?", case_id);
      if (existing) {
        await run("UPDATE alerts SET analysis_id=?, priority_level=?, ipr=?, human_review_required=?, updated_at=?, status=CASE WHEN status='closed' THEN 'reopened' ELSE status END WHERE case_id=?",
          rec.analysis_id, rec.priority_level, rec.ipr, humanRequired, rec.created_at, case_id);
      } else {
        await run(`INSERT INTO alerts(case_id,review_id,user_hash,business_hash,analysis_id,priority_level,ipr,status,human_review_required,created_at,updated_at)
             VALUES (?,?,?,?,?,?,?, 'open', ?, ?, ?)`,
          case_id, rec.review_id, rec.user_hash, rec.business_hash, rec.analysis_id, rec.priority_level, rec.ipr, humanRequired, rec.created_at, rec.created_at);
      }
      await appendSystemEvent("ai.alert", { user_hash: rec.user_hash, business_hash: rec.business_hash, review_id: rec.review_id, session_id: inp.session_id },
        { case_id, ipr: rec.ipr, priority_level: rec.priority_level, model_version: rec.model_version, threshold_version: rec.threshold_version, output_hash, evidence_root, main_signals });
      if ((inp.features.vector.x7_business_activity_concentration ?? 0) >= 0.6) {
        await appendSystemEvent("correlation.concentrated", { business_hash: rec.business_hash, review_id: rec.review_id },
          { case_id, window: inp.features.evidence.business_window as Record<string, unknown> });
      }
    } else {
      // Re-evaluación por debajo de "media": el expediente existente refleja el nuevo resultado (no se cierra automáticamente)
      await run("UPDATE alerts SET analysis_id=?, priority_level=?, ipr=?, human_review_required=0, updated_at=? WHERE case_id=?",
        rec.analysis_id, rec.priority_level, rec.ipr, rec.created_at, case_id);
    }
    // Versionado de prioridades: la primera versión es el IPR original y nunca se sobrescribe
    await recordModelPriority({ case_id, review_id: rec.review_id, analysis_id: rec.analysis_id, ipr: rec.ipr, priority_level: rec.priority_level,
      model_version: rec.model_version, created_at: rec.created_at, review_version: rec.review_version });
    // Completa el registro de auditoría MCP (Tabla 17) con el resultado del cálculo
    for (const id of rec.mcp_requests) {
      await run(`UPDATE mcp_audit SET case_id=?, preprocessing_version=?, model_version=?, threshold_version=?, probability_suspicious=?, ipr=?, human_review_required=?
           WHERE mcp_request_id=?`, case_id, rec.preprocessing_version, rec.model_version, rec.threshold_version, rec.probability_suspicious, rec.ipr, humanRequired, id);
    }
  });
  // Reevaluación retrospectiva inmediata: si ya existe evidencia posterior a tᵢ, se versiona sobre el nuevo IPR del modelo
  await reevaluateCase(rec.review_id).catch((e) => console.error("[reevaluacion]", (e as Error).message));
  return rec;
}

function rowToAnalysis(r: Record<string, unknown>): AnalysisRecord {
  const f = parseJson<AnalysisRecord["features"] & { model_level: PriorityLevel; level_adjustment: string | null }>(r.features, {} as never);
  return {
    analysis_id: String(r.analysis_id), case_id: String(r.case_id), review_id: String(r.review_id), review_version: Number(r.review_version),
    user_hash: String(r.user_hash), business_hash: String(r.business_hash), created_at: String(r.created_at), features: f,
    probability_suspicious: Number(r.probability), ipr: Number(r.ipr), model_level: f.model_level ?? (r.priority_level as PriorityLevel),
    priority_level: r.priority_level as PriorityLevel, level_adjustment: f.level_adjustment ?? null,
    model_version: String(r.model_version), preprocessing_version: String(r.preprocessing_version), threshold_version: String(r.threshold_version),
    main_signals: parseJson(r.main_signals, []), feature_contributions: parseJson(r.contributions, []), ai: parseJson(r.ai, {} as AiAssessment),
    dimensions: Number(r.dimensions), mcp_requests: parseJson(r.mcp_requests, []), evidence_root: String(r.evidence_root),
    output_hash: String(r.output_hash), recommended_action: recommendedAction(r.priority_level as PriorityLevel), decision_notice: DECISION_NOTICE,
  };
}

export async function latestAnalysisForCase(caseId: string): Promise<AnalysisRecord | null> {
  const r = await get<Record<string, unknown>>("SELECT * FROM analyses WHERE case_id=? ORDER BY created_at DESC LIMIT 1", caseId);
  return r ? rowToAnalysis(r) : null;
}

export async function analysesForUser(userHash: string): Promise<AnalysisRecord[]> {
  return (await all<Record<string, unknown>>(
    `SELECT a.* FROM analyses a JOIN (SELECT review_id, MAX(created_at) m FROM analyses WHERE user_hash=? GROUP BY review_id) l
       ON l.review_id=a.review_id AND l.m=a.created_at ORDER BY a.created_at DESC`, userHash)).map(rowToAnalysis);
}

/** Recurso MCP analysis_result: resultado versionado y explicable (Código 2 de la tesis). */
export async function analysisResult(caseId: string) {
  const a = await latestAnalysisForCase(caseId);
  if (!a) return null;
  return {
    case_id: a.case_id, review_id: a.review_id, user_hash: a.user_hash, business_hash: a.business_hash, dimensions: a.dimensions,
    model_version: a.model_version, preprocessing_version: a.preprocessing_version, threshold_version: a.threshold_version,
    probability_suspicious: a.probability_suspicious, ipr: a.ipr, priority_level: a.priority_level, model_level: a.model_level,
    level_adjustment: a.level_adjustment, main_signals: a.main_signals,
    feature_contributions: Object.fromEntries(a.feature_contributions.map((c) => [c.key, c.effect])),
    forensic_value: a.features.correlated_events >= 3
      ? "La línea de tiempo contiene eventos suficientes para reconstruir el caso."
      : "Evidencia correlacionada limitada; requiere verificación manual.",
    recommended_action: a.recommended_action, decision_notice: a.decision_notice, output_hash: a.output_hash, analyzed_at: a.created_at,
    evidence_quality: await (await import("./evidence.ts")).evidenceQuality(a),
    priority: await priorityView(a.case_id),
    telemetry_coverage: await (await import("./telemetry.ts")).telemetryCoverage(a.review_id),
    consistency: await (await import("./consistency.ts")).reviewConsistency(a.review_id, a.user_hash),
    language: await languageView(a.review_id),
  };
}

/** Prioridad versionada para el resultado MCP: IPR original, vigente y versiones (sin evidencias completas). */
async function priorityView(caseId: string) {
  const { priorityHistory, SOURCE_TEXT } = await import("./priority.ts");
  const al = await get<{ ipr: number; priority_level: string; original_ipr: number | null; original_level: string | null; escalated: number | null; escalation_level: string | null }>(
    "SELECT ipr, priority_level, original_ipr, original_level, escalated, escalation_level FROM alerts WHERE case_id=?", caseId);
  const vs = await priorityHistory(caseId);
  return {
    original: vs[0] ? { ipr: vs[0].ipr, level: vs[0].level } : al?.original_ipr != null ? { ipr: Number(al.original_ipr), level: al.original_level } : null,
    current: al ? { ipr: Number(al.ipr), level: al.priority_level } : vs.at(-1) ? { ipr: vs.at(-1)!.ipr, level: vs.at(-1)!.level } : null,
    human_escalation: al?.escalated ? { level: al.escalation_level } : null,
    versions: vs.map((v) => ({ version: v.version, at: v.created_at, source: v.source, source_text: SOURCE_TEXT[v.source], ipr: v.ipr, level: v.level, reason: v.reason, hash: v.hash })),
  };
}

async function languageView(reviewId: string) {
  const r = await get<{ text: string }>("SELECT text FROM reviews WHERE review_id=?", reviewId);
  if (!r) return null;
  const { analyzeEcuadorian } = await import("./ecuador.ts");
  const e = analyzeEcuadorian(r.text);
  return { lexicon_version: e.lexicon_version, expressions: e.expressions, dishes: e.dishes, dialect_density: e.dialect_density };
}

/** Recurso MCP forensic_case_package (acceso restringido). */
export async function forensicCasePackage(caseId: string) {
  const alert = await get<Record<string, unknown>>("SELECT * FROM alerts WHERE case_id=?", caseId);
  const a = await latestAnalysisForCase(caseId);
  if (!a) return null;
  const seqs = a.features.evidence_seqs ?? [];
  const events = seqs.length
    ? (await all<Record<string, unknown>>(`SELECT * FROM events WHERE seq IN (${seqs.map(() => "?").join(",")}) ORDER BY ts, seq`, ...seqs)).map(rowToEvent)
    : [];
  const recomputedRoot = merkleRoot(events.map((e) => e.hash));
  const versions = (await all("SELECT version,rating,text,recorded_at FROM review_versions WHERE review_id=? ORDER BY version", a.review_id))
    .map((v) => ({ ...v, text_sha256: sha256(String(v.text)) }));
  const humanReviews = await all("SELECT * FROM human_reviews WHERE case_id=? ORDER BY recorded_at", caseId);
  const pkg = {
    package_version: "fcp-v1",
    case_id: caseId,
    generated_at: new Date().toISOString(),
    alert: alert ?? null,
    analysis: a,
    review_versions: versions,
    timeline: events.map((e) => ({ seq: e.seq, ts: e.ts, type: e.type, user_hash: e.user_hash, session_id: e.session_id, business_hash: e.business_hash, review_id: e.review_id, payload: e.payload, hash: e.hash, prev_hash: e.prev_hash })),
    integrity: {
      evidence_root_recorded: a.evidence_root,
      evidence_root_recomputed: recomputedRoot,
      evidence_intact: recomputedRoot === a.evidence_root,
      events: events.length,
    },
    human_reviews: humanReviews,
    decision_notice: DECISION_NOTICE,
  };
  return { ...pkg, package_hash: sha256(canonicalJson(pkg)) };
}

export const DECISIONS = {
  legitimate: "Legítima — sin acción",
  suspicious_monitor: "Sospechosa — mantener observación",
  manipulation_confirmed: "Manipulación confirmada por revisión humana",
  inconclusive: "Inconclusa — evidencia insuficiente",
} as const;
export type Decision = keyof typeof DECISIONS;

export async function recordHumanReview(caseId: string, reviewer: string, decision: Decision, justification: string, includeInTraining: boolean) {
  const alert = await get<{ review_id: string; user_hash: string; business_hash: string }>("SELECT review_id,user_hash,business_hash FROM alerts WHERE case_id=?", caseId);
  if (!alert) throw new Error("Caso inexistente");
  const recorded_at = new Date().toISOString();
  const body = { case_id: caseId, reviewer, decision, justification, include_in_training: includeInTraining, recorded_at };
  const hash = hashObject(body);
  await tx(async () => {
    await run("INSERT INTO human_reviews(id,case_id,reviewer,decision,justification,include_in_training,recorded_at,hash) VALUES (?,?,?,?,?,?,?,?)",
      newId("hr"), caseId, reviewer, decision, justification, includeInTraining ? 1 : 0, recorded_at, hash);
    await run("UPDATE alerts SET status='closed', updated_at=? WHERE case_id=?", recorded_at, caseId);
    await appendSystemEvent("human.review", { review_id: alert.review_id, user_hash: alert.user_hash, business_hash: alert.business_hash },
      { case_id: caseId, reviewer, decision, justification_sha256: sha256(justification), include_in_training: includeInTraining, record_hash: hash });
    // Retroalimentación controlada: va a un conjunto de revisión, NO modifica coeficientes en producción.
    if (includeInTraining && (decision === "legitimate" || decision === "manipulation_confirmed")) {
      await run("INSERT INTO labels(review_id,label,scenario,source,recorded_at) VALUES (?,?,?,?,?) ON CONFLICT(review_id) DO UPDATE SET label=excluded.label, scenario=excluded.scenario, source=excluded.source, recorded_at=excluded.recorded_at",
        alert.review_id, decision === "manipulation_confirmed" ? 1 : 0, null, `human:${reviewer}`, recorded_at);
    }
  });
  await recordCustody(caseId, alert.user_hash, reviewer, "decision_registrada", "Cierre del caso por revisión humana", { decision, hash });
  return { hash, recorded_at };
}
