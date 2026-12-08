/**
 * Mejora continua: seguimiento de deriva del modelo y distribución de falsos positivos.
 *
 * Deriva (PSI, Population Stability Index) entre la distribución de referencia guardada al entrenar (histogramas de 10
 * intervalos por señal y del IPR) y la de los análisis recientes:  PSI = Σ (aᵢ − eᵢ)·ln(aᵢ/eᵢ).
 *   PSI < 0,10 estable · 0,10–0,25 deriva moderada (vigilar) · ≥ 0,25 deriva significativa (reentrenar / recalibrar).
 * Además se compara la tasa de faltantes por señal (un cambio en la instrumentación altera el IPR sin que cambie el fraude).
 *
 * Falsos positivos: casos alertados que la revisión humana declaró «legítima», distribuidos por nivel, señal dominante,
 * versión del modelo, fuente de datos, negocio y semana; y, como referencia controlada, los negativos etiquetados con IPR ≥ 60.
 */
import { newId } from "./crypto.ts";
import { all, get, parseJson, run } from "./db.ts";
import { activeModel, FEATURES, FEATURE_KEYS, predict, round, type FeatureVector } from "./model.ts";

const EPS = 1e-4;
export const psi = (expected: number[], actual: number[]) =>
  expected.reduce((s, e, i) => { const a = Math.max(EPS, actual[i] ?? 0), x = Math.max(EPS, e); return s + (a - x) * Math.log(a / x); }, 0);
export const driftStatus = (v: number | null) => (v === null ? "sin datos" : v >= 0.25 ? "significativa" : v >= 0.1 ? "moderada" : "estable");
const hist = (vals: number[]) => { const h = new Array(10).fill(0); for (const v of vals) h[Math.min(9, Math.max(0, Math.floor(v * 10)))]++; return h.map((c) => c / Math.max(1, vals.length)); };

interface Reference { n: number; features: Record<string, { hist: number[]; missing_rate: number }>; ipr: number[] }

export async function driftReport(windowDays = 30) {
  const model = await activeModel();
  const ref = (model.training_config as { reference?: Reference }).reference;
  const since = new Date(Date.now() - windowDays * 86400e3).toISOString();
  const rows = await all<{ features: string; created_at: string }>(
    `SELECT a.features, a.created_at FROM analyses a
       JOIN (SELECT review_id, MAX(created_at) m FROM analyses GROUP BY review_id) l ON l.review_id=a.review_id AND l.m=a.created_at
      WHERE a.created_at >= ? AND a.preprocessing_version = ?`, since, model.preprocessing_version);
  const base = { model_version: model.model_version, window_days: windowDays, since, n: rows.length, reference_n: ref?.n ?? 0, created_at: new Date().toISOString() };
  if (!ref) return { ...base, status: "sin referencia", max_psi: null, features: [], ipr: null, warnings: ["El modelo activo no guarda distribución de referencia (entrenado antes de lr-v3): reentrene para habilitar la deriva."] };
  if (!rows.length) return { ...base, status: "sin datos", max_psi: null, features: [], ipr: null, warnings: [`Sin análisis en los últimos ${windowDays} días.`] };
  const vecs = rows.map((r) => parseJson<{ vector: FeatureVector }>(r.features, { vector: {} as FeatureVector }).vector);
  const features = FEATURES.map((f) => {
    const obs = vecs.map((v) => v[f.key]).filter((x): x is number => typeof x === "number");
    const cur = hist(obs);
    const r = ref.features[f.key];
    const value = obs.length ? round(psi(r.hist, cur), 4) : null;
    const missing = round(1 - obs.length / vecs.length, 3);
    return { key: f.key, label: f.label, psi: value, status: driftStatus(value), missing_rate: missing, missing_rate_ref: r.missing_rate, missing_delta: round(missing - r.missing_rate, 3), current: cur.map((x) => round(x, 3)), reference: r.hist };
  });
  // Deriva de la predicción del modelo ACTIVO sobre las señales recientes (independiente del modelo que hizo cada análisis)
  const iprCur = hist(vecs.map((v) => predict(model, v).probability));
  const iprPsi = round(psi(ref.ipr, iprCur), 4);
  const all_ = [...features.map((f) => f.psi).filter((x): x is number => x !== null), iprPsi];
  const max = Math.max(...all_);
  const warnings: string[] = [];
  if (rows.length < 30) warnings.push(`Muestra pequeña (${rows.length} análisis): el PSI es inestable con menos de 30 casos.`);
  for (const f of features) if (Math.abs(f.missing_delta) >= 0.2) warnings.push(`${f.label}: la tasa de faltantes cambió ${Math.round(f.missing_delta * 100)} puntos (posible cambio de instrumentación).`);
  return { ...base, status: driftStatus(max), max_psi: round(max, 4), features, ipr: { psi: iprPsi, status: driftStatus(iprPsi), current: iprCur.map((x) => round(x, 3)), reference: ref.ipr }, warnings };
}

export async function falsePositiveReport() {
  const decided = await all<{ case_id: string; decision: string; recorded_at: string; priority_level: string; ipr: number; model_version: string; contributions: string; business: string; source: string | null }>(
    `SELECT h.case_id, h.decision, h.recorded_at, al.priority_level, al.ipr, an.model_version, an.contributions, b.name AS business,
            (SELECT e.source FROM events e WHERE e.review_id = al.review_id AND e.type='review.create' LIMIT 1) AS source
       FROM human_reviews h
       JOIN (SELECT case_id, MAX(recorded_at) m FROM human_reviews GROUP BY case_id) last ON last.case_id=h.case_id AND last.m=h.recorded_at
       JOIN alerts al ON al.case_id=h.case_id JOIN analyses an ON an.analysis_id=al.analysis_id JOIN businesses b ON b.business_hash=al.business_hash`);
  const dominant = (c: string) => {
    const arr = parseJson<{ key: string; label: string; contribution: number }[]>(c, []);
    const top = [...arr].sort((a, b) => b.contribution - a.contribution)[0];
    return top ? top.label : "—";
  };
  const groupBy = (key: (d: (typeof decided)[number]) => string) => {
    const m = new Map<string, { decided: number; fp: number; inconclusive: number }>();
    for (const d of decided) {
      const k = key(d); const g = m.get(k) ?? { decided: 0, fp: 0, inconclusive: 0 };
      g.decided++; if (d.decision === "legitimate") g.fp++; if (d.decision === "inconclusive") g.inconclusive++;
      m.set(k, g);
    }
    return [...m.entries()].map(([k, g]) => ({ group: k, ...g, fp_rate: round(g.fp / Math.max(1, g.decided), 3) })).sort((a, b) => b.fp - a.fp || b.decided - a.decided);
  };
  const week = (iso: string) => { const d = new Date(iso); const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7))); return t.toISOString().slice(0, 10); };
  const fp = decided.filter((d) => d.decision === "legitimate").length;
  // Referencia controlada: negativos etiquetados cuyo último análisis supera el umbral operativo (IPR ≥ 60)
  const labeled = await all<{ scenario: string | null; source: string; ipr: number; label: number }>(
    `SELECT l.scenario, l.source, a.ipr, l.label FROM labels l
       JOIN analyses a ON a.review_id=l.review_id
       JOIN (SELECT review_id, MAX(created_at) m FROM analyses GROUP BY review_id) x ON x.review_id=a.review_id AND x.m=a.created_at`);
  const neg = labeled.filter((l) => Number(l.label) === 0);
  const fpLab = neg.filter((l) => Number(l.ipr) >= 60);
  const byScenario = new Map<string, number>();
  for (const l of fpLab) byScenario.set(l.scenario ?? l.source, (byScenario.get(l.scenario ?? l.source) ?? 0) + 1);
  const histIpr = new Array(5).fill(0);
  for (const l of neg) histIpr[Math.min(4, Math.floor(Number(l.ipr) / 20))]++;
  return {
    human: {
      decided: decided.length, false_positives: fp, fp_rate: decided.length ? round(fp / decided.length, 3) : null,
      inconclusive: decided.filter((d) => d.decision === "inconclusive").length,
      by_level: groupBy((d) => d.priority_level), by_signal: groupBy((d) => dominant(d.contributions)), by_model: groupBy((d) => d.model_version),
      by_source: groupBy((d) => d.source ?? "—"), by_business: groupBy((d) => d.business).slice(0, 10), by_week: groupBy((d) => week(d.recorded_at)).sort((a, b) => a.group.localeCompare(b.group)),
    },
    labeled: {
      negatives: neg.length, false_positives_at_60: fpLab.length, fp_rate_at_60: neg.length ? round(fpLab.length / neg.length, 3) : null,
      by_scenario: [...byScenario.entries()].map(([group, n]) => ({ group, n })).sort((a, b) => b.n - a.n),
      negatives_ipr_histogram: histIpr.map((n, i) => ({ bin: `${i * 20}–${i * 20 + 20}`, n })),
    },
  };
}

/** Guarda una instantánea diaria (deriva + falsos positivos) para ver la evolución en el tiempo. */
export async function monitoringSnapshot(windowDays = 30) {
  const drift = await driftReport(windowDays);
  const fp = await falsePositiveReport();
  const id = newId("mon");
  await run("INSERT INTO model_monitoring(snapshot_id,created_at,model_version,window_days,n,max_psi,status,report) VALUES (?,?,?,?,?,?,?,?)",
    id, drift.created_at, drift.model_version, windowDays, drift.n, drift.max_psi, drift.status, JSON.stringify({ drift, fp: { human: { decided: fp.human.decided, fp: fp.human.false_positives, rate: fp.human.fp_rate }, labeled: { fp_rate_at_60: fp.labeled.fp_rate_at_60 } } }));
  return { id, drift, fp };
}
export async function monitoringSnapshotIfDue() {
  const last = await get<{ created_at: string }>("SELECT created_at FROM model_monitoring ORDER BY created_at DESC LIMIT 1");
  if (last && Date.now() - Date.parse(last.created_at) < 24 * 3600e3) return null;
  return monitoringSnapshot();
}
export async function monitoringHistory(limit = 60) {
  return (await all<{ snapshot_id: string; created_at: string; model_version: string; n: number; max_psi: number | null; status: string; report: string }>(
    "SELECT * FROM model_monitoring ORDER BY created_at DESC LIMIT ?", limit)).map((r) => ({ ...r, max_psi: r.max_psi === null ? null : Number(r.max_psi), report: parseJson(r.report, {}) }));
}
export { FEATURE_KEYS as MONITORED_FEATURES };
