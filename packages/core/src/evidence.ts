/**
 * Cobertura y calidad de la evidencia que respalda un IPR (por reseña) y un IRU (por usuario).
 *
 * El IPR imputa las señales faltantes con la media de entrenamiento (x̃ = 0, Ec. 25), por lo que un IPR calculado con
 * pocas señales parece tan preciso como uno completo. Estas métricas lo hacen explícito:
 *  - Cobertura: fracción de señales x₁…x₉ observadas, y cobertura ponderada por |βⱼ| (cuánto del modelo se apoya en datos reales).
 *  - Intervalo del IPR por faltantes: rango que tomaría el IPR si cada señal faltante valiera 0 o 1 (peor y mejor caso).
 *  - Calidad: corroboración entre dimensiones, integridad de los eventos citados, disponibilidad de la sesión (replay)
 *    y fiabilidad del proveedor de IA. Se resume en una puntuación [0,1] y una calificación A–D.
 * Ninguna de estas métricas cambia el IPR ni el IRU: acompañan al resultado para que la revisión humana pondere su solidez.
 */
import { all, get } from "./db.ts";
import { FEATURES, FEATURE_KEYS, round, sigmoid, type LogisticModel } from "./model.ts";
import { getModel } from "./model.ts";
import type { AnalysisRecord } from "./analysis.ts";

export interface EvidenceQuality {
  coverage: number; weighted_coverage: number; observed: number; total: number; missing: { key: string; label: string }[];
  ipr: number; ipr_interval: [number, number]; interval_width: number;
  components: { cobertura: number; corroboracion: number; integridad: number; sesion: number; proveedor_ia: number; volumen: number };
  score: number; grade: "A" | "B" | "C" | "D"; notes: string[];
}

export const EVIDENCE_WEIGHTS = { cobertura: 0.35, corroboracion: 0.2, integridad: 0.2, sesion: 0.1, proveedor_ia: 0.1, volumen: 0.05 } as const;
export const gradeFor = (s: number): EvidenceQuality["grade"] => (s >= 0.8 ? "A" : s >= 0.6 ? "B" : s >= 0.4 ? "C" : "D");
export const GRADE_TEXT: Record<EvidenceQuality["grade"], string> = { A: "Sólida", B: "Adecuada", C: "Limitada", D: "Insuficiente" };

const modelCache = new Map<string, LogisticModel | null>();
async function modelFor(version: string) {
  if (!modelCache.has(version)) modelCache.set(version, await getModel(version));
  return modelCache.get(version) ?? null;
}

/** Intervalo del IPR si las señales faltantes tomaran su valor extremo (0 o 1). */
export function iprInterval(model: LogisticModel, a: Pick<AnalysisRecord, "probability_suspicious" | "feature_contributions">): [number, number] {
  const p = Math.min(1 - 1e-9, Math.max(1e-9, a.probability_suspicious));
  const z = Math.log(p / (1 - p));
  let lo = z, hi = z;
  FEATURE_KEYS.forEach((k, j) => {
    const c = a.feature_contributions.find((x) => x.key === k);
    if (!c?.missing) return;
    const at = (x: number) => model.coefficients[j] * ((x - model.means[j]) / (model.stds[j] || 1));
    lo += Math.min(at(0), at(1)); hi += Math.max(at(0), at(1));
  });
  return [round(100 * sigmoid(lo), 1), round(100 * sigmoid(hi), 1)];
}

export async function evidenceQuality(a: AnalysisRecord): Promise<EvidenceQuality> {
  const model = await modelFor(a.model_version);
  const betas = model?.coefficients.map(Math.abs) ?? FEATURE_KEYS.map(() => 1);
  const missingKeys = new Set(a.feature_contributions.filter((c) => c.missing).map((c) => c.key as string));
  const observed = FEATURE_KEYS.length - missingKeys.size;
  const totalB = betas.reduce((x, y) => x + y, 0) || 1;
  const weighted = FEATURE_KEYS.reduce((x, k, j) => x + (missingKeys.has(k) ? 0 : betas[j]), 0) / totalB;

  const seqs = (a.features.evidence_seqs ?? []).slice(0, 1000);
  const ev = seqs.length
    ? await get<{ n: number; valid: number; sessions: number }>(`SELECT COUNT(*) AS n, SUM(CASE WHEN quality='valid' THEN 1 ELSE 0 END) AS valid, COUNT(DISTINCT session_id) AS sessions FROM events WHERE seq IN (${seqs.map(() => "?").join(",")})`, ...seqs)
    : undefined;
  const n = Number(ev?.n ?? 0), valid = Number(ev?.valid ?? 0);
  const hasSession = !!(await get("SELECT 1 AS x FROM reviews WHERE review_id=? AND session_id IS NOT NULL", a.review_id)) && a.features.correlated_events > 0;

  const provider = a.ai?.provider ?? "local-heuristic";
  const aiScore = a.ai?.error ? 0.5 : provider === "local-heuristic" ? 0.7 : 1;
  const components = {
    cobertura: round(weighted, 3),
    corroboracion: round(a.dimensions / 3, 3),
    integridad: round(seqs.length ? (n ? valid / seqs.length : 0) : 0, 3),
    sesion: hasSession ? 1 : 0,
    proveedor_ia: aiScore,
    volumen: round(Math.min(1, n / 10), 3),
  };
  let score = Object.entries(EVIDENCE_WEIGHTS).reduce((x, [k, w]) => x + w * components[k as keyof typeof components], 0);
  const notes: string[] = [];
  if (a.ai?.injection_suspected) { score = Math.min(score, 0.59); notes.push("Texto con intento de inyección: las señales textuales de IA se toman con cautela (calidad limitada a C)."); }
  if (missingKeys.size) notes.push(`${missingKeys.size} señal(es) faltante(s) imputada(s) con la media de entrenamiento.`);
  if (!hasSession) notes.push("Sin sesión instrumentada: no hay replay ni señales conductuales de navegación.");
  if (seqs.length && valid < seqs.length) notes.push(`${seqs.length - valid} evento(s) citado(s) con calidad distinta de «valid».`);
  if (a.ai?.error) notes.push(`Proveedor de IA con error (${a.ai.error.slice(0, 60)}); se usó la heurística local.`);
  const interval = model ? iprInterval(model, a) : [a.ipr, a.ipr] as [number, number];
  return {
    coverage: round(observed / FEATURE_KEYS.length, 3), weighted_coverage: round(weighted, 3), observed, total: FEATURE_KEYS.length,
    missing: FEATURES.filter((f) => missingKeys.has(f.key)).map((f) => ({ key: f.key, label: f.label })),
    ipr: a.ipr, ipr_interval: interval, interval_width: round(interval[1] - interval[0], 1),
    components, score: round(score, 3), grade: gradeFor(score), notes,
  };
}

/** Evidencia agregada del IRU: calidad media de las reseñas analizadas e intervalo del IRU por faltantes. */
export async function userEvidence(analyses: AnalysisRecord[], anomaly: number) {
  if (!analyses.length) return { analyzed: 0, coverage: 0, score: 0, grade: "D" as const, iru_interval: [round(0.2 * anomaly, 1), round(0.2 * anomaly, 1)] as [number, number], notes: ["Sin reseñas analizadas: el IRU solo refleja la anomalía conductual."] };
  const q = await Promise.all(analyses.map((a) => evidenceQuality(a)));
  const lo = q.map((x) => x.ipr_interval[0]), hi = q.map((x) => x.ipr_interval[1]);
  const meanOf = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length;
  const iru = (v: number[]) => round(0.5 * Math.max(...v) + 0.3 * meanOf(v) + 0.2 * anomaly, 1);
  let score = meanOf(q.map((x) => x.score));
  const notes: string[] = [];
  if (analyses.length === 1) { score = Math.min(score, 0.79); notes.push("Una sola reseña analizada: el IRU no puede ser de calidad A."); }
  return {
    analyzed: analyses.length, coverage: round(meanOf(q.map((x) => x.weighted_coverage)), 3), score: round(score, 3), grade: gradeFor(score),
    iru_interval: [iru(lo), iru(hi)] as [number, number], notes,
  };
}

/** Distribución de calidad de evidencia de los análisis más recientes (para el panel del modelo). */
export async function evidenceOverview(limit = 500) {
  const rows = await all<{ case_id: string }>("SELECT DISTINCT case_id FROM analyses ORDER BY case_id LIMIT ?", limit);
  const { latestAnalysisForCase } = await import("./analysis.ts");
  const q = (await Promise.all(rows.map(async (r) => { const a = await latestAnalysisForCase(r.case_id); return a ? evidenceQuality(a) : null; }))).filter((x): x is EvidenceQuality => !!x);
  const by = { A: 0, B: 0, C: 0, D: 0 } as Record<string, number>;
  for (const x of q) by[x.grade]++;
  return { n: q.length, by_grade: by, mean_coverage: round(q.reduce((s, x) => s + x.coverage, 0) / Math.max(1, q.length), 3),
    mean_interval_width: round(q.reduce((s, x) => s + x.interval_width, 0) / Math.max(1, q.length), 1),
    missing_rate: Object.fromEntries(FEATURES.map((f) => [f.key, round(q.filter((x) => x.missing.some((m) => m.key === f.key)).length / Math.max(1, q.length), 3)])) };
}

/** Cobertura (señales observadas / 9) de los análisis más recientes de varios casos, en una sola consulta (listados). */
export async function coverageForCases(caseIds: string[]): Promise<Record<string, { observed: number; total: number }>> {
  const out: Record<string, { observed: number; total: number }> = {};
  if (!caseIds.length) return out;
  const rows = await all<{ case_id: string; contributions: string; created_at: string }>(
    `SELECT case_id, contributions, created_at FROM analyses WHERE case_id IN (${caseIds.map(() => "?").join(",")}) ORDER BY created_at`, ...caseIds);
  for (const r of rows) {
    let c: { missing?: boolean }[] = [];
    try { c = JSON.parse(r.contributions ?? "[]"); } catch { /* sin contribuciones */ }
    out[r.case_id] = { observed: FEATURE_KEYS.length - c.filter((x) => x.missing).length, total: FEATURE_KEYS.length };
  }
  return out;
}
