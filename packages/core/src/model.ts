/**
 * Fase 5: modelo logístico interpretable, versionado y reproducible.
 *   zᵢ = β₀ + Σ βⱼ·x̃ᵢⱼ            (1)   x̃ = (x − μ)/σ  según preprocessing_version
 *   pᵢ = 1 / (1 + e^(−zᵢ))         (3)
 *   IPRᵢ = 100·pᵢ                  (4)
 */
import { canonicalJson, sha256 } from "./crypto.ts";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { all, get, parseJson, repoRoot, run, tx } from "./db.ts";

export const FEATURES = [
  { key: "x1_text_similarity", label: "Similitud textual elevada", dim: "textual" },
  { key: "x2_extreme_polarity", label: "Polaridad/lenguaje extremo", dim: "textual" },
  { key: "x3_text_rating_inconsistency", label: "Incoherencia texto–calificación", dim: "textual" },
  { key: "x4_recent_account_risk", label: "Cuenta reciente", dim: "conductual" },
  { key: "x5_abnormal_review_frequency", label: "Frecuencia de publicación anómala", dim: "conductual" },
  { key: "x6_session_behavior_risk", label: "Sesión incompatible con uso habitual", dim: "conductual" },
  { key: "x7_business_activity_concentration", label: "Concentración temporal sobre el negocio", dim: "relacional" },
  { key: "x8_account_relationship_signal", label: "Relación/coincidencia entre cuentas", dim: "relacional" },
  { key: "x9_generated_text_likelihood", label: "Texto generado o de plantilla", dim: "textual" },
] as const;

export type FeatureKey = (typeof FEATURES)[number]["key"];
/** Vector de señales; null = valor faltante (no se asume cero). */
export type FeatureVector = Record<FeatureKey, number | null>;
export const FEATURE_KEYS = FEATURES.map((f) => f.key) as FeatureKey[];

export type PriorityLevel = "none" | "low" | "medium" | "high" | "critical";
export const LEVEL_ORDER: PriorityLevel[] = ["none", "low", "medium", "high", "critical"];
export const LEVEL_LABEL: Record<PriorityLevel, string> = {
  none: "Sin prioridad", low: "Baja", medium: "Media", high: "Alta", critical: "Crítica",
};

export interface ThresholdSet { threshold_version: string; bands: { level: PriorityLevel; min: number }[] }

/** Umbrales iniciales del apartado 6.1 (provisionales, recalibrables sin tocar coeficientes). */
export const DEFAULT_THRESHOLDS: ThresholdSet = {
  threshold_version: "thr-v1",
  bands: [
    { level: "critical", min: 85 },
    { level: "high", min: 60 },
    { level: "medium", min: 40 },
    { level: "low", min: 20 },
    { level: "none", min: 0 },
  ],
};

export interface LogisticModel {
  model_version: string;
  preprocessing_version: string;
  feature_names: FeatureKey[];
  intercept: number;
  coefficients: number[];
  means: number[];
  stds: number[];
  metrics: EvaluationMetrics | null;
  training_config: Record<string, unknown>;
  dataset_hash: string;
  created_at: string;
}

/** Modelo base ilustrativo (coeficientes didácticos del apartado 6.1, ampliados a x₁…x₉). */
export const BASELINE_MODEL: LogisticModel = {
  model_version: "lr-v0-ilustrativo",
  preprocessing_version: "prep-identity",
  feature_names: FEATURE_KEYS,
  intercept: -3.2,
  coefficients: [1.1, 0.5, 0.8, 0.7, 0.8, 0.9, 1.0, 1.0, 0.9],
  means: FEATURE_KEYS.map(() => 0),
  stds: FEATURE_KEYS.map(() => 1),
  metrics: null,
  training_config: { note: "Coeficientes hipotéticos; no autorizan decisiones automáticas" },
  dataset_hash: "n/a",
  created_at: "2026-01-01T00:00:00.000Z",
};

export const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function toArray(x: FeatureVector): (number | null)[] {
  return FEATURE_KEYS.map((k) => (typeof x[k] === "number" && Number.isFinite(x[k]) ? (x[k] as number) : null));
}

export interface Prediction {
  z: number;
  probability: number;
  ipr: number;
  level: PriorityLevel;
  contributions: { key: FeatureKey; label: string; value: number | null; missing: boolean; standardized: number; beta: number; contribution: number; effect: "increases_priority" | "decreases_priority" | "neutral" }[];
}

export function levelFor(ipr: number, thr: ThresholdSet = DEFAULT_THRESHOLDS): PriorityLevel {
  for (const b of thr.bands) if (ipr >= b.min) return b.level;
  return "none";
}

export function predict(model: LogisticModel, x: FeatureVector, thr: ThresholdSet = DEFAULT_THRESHOLDS): Prediction {
  const arr = toArray(x);
  let z = model.intercept;
  const contributions = arr.map((v, j) => {
    // Ec. (25): x̃ = (x − μ)/σ ; faltante ⇒ imputación con la media de entrenamiento (x̃ = 0)
    const s = v === null ? 0 : (v - model.means[j]) / (model.stds[j] || 1);
    const c = model.coefficients[j] * s;
    z += c;
    const f = FEATURES[j];
    return {
      key: f.key, label: f.label, value: v === null ? null : round(v, 4), missing: v === null, standardized: round(s, 4), beta: round(model.coefficients[j], 4),
      contribution: round(c, 4), effect: (c > 0.05 ? "increases_priority" : c < -0.05 ? "decreases_priority" : "neutral") as Prediction["contributions"][number]["effect"],
    };
  });
  const probability = sigmoid(z);
  const ipr = round(100 * probability, 1);
  return { z: round(z, 4), probability: round(probability, 4), ipr, level: levelFor(ipr, thr), contributions };
}

// ---------------- Entrenamiento ----------------

export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Sample { id: string; group: string; x: FeatureVector; y: 0 | 1 }

export interface TrainingConfig {
  seed: number; learning_rate: number; epochs: number; l2: number; class_weight: "balanced" | "none"; split: [number, number, number];
  /** Restricción de monotonicidad: βⱼ ≥ 0 para las señales definidas como de riesgo (gradiente proyectado). */
  nonnegative?: boolean;
}
/** Configuración del documento: semilla 20260, η = 0,1, 3000 épocas, λ = 0,01, pérdida no ponderada (Ec. 28), partición ≈ 65/18/17 por grupos. */
export const DEFAULT_TRAINING: TrainingConfig = { seed: 20260, learning_rate: 0.1, epochs: 3000, l2: 0.01, class_weight: "none", split: [0.65, 0.18, 0.17] };

/** División por grupos (usuario) para evitar fuga de información entre subconjuntos. */
export function groupSplit(samples: Sample[], cfg: TrainingConfig) {
  const groups = [...new Set(samples.map((s) => s.group))].sort();
  const rnd = mulberry32(cfg.seed);
  for (let i = groups.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [groups[i], groups[j]] = [groups[j], groups[i]]; }
  const nTrain = Math.round(groups.length * cfg.split[0]);
  const nVal = Math.round(groups.length * cfg.split[1]);
  const gTrain = new Set(groups.slice(0, nTrain));
  const gVal = new Set(groups.slice(nTrain, nTrain + nVal));
  return {
    train: samples.filter((s) => gTrain.has(s.group)),
    validation: samples.filter((s) => gVal.has(s.group)),
    test: samples.filter((s) => !gTrain.has(s.group) && !gVal.has(s.group)),
  };
}

export function trainLogistic(train: Sample[], cfg: TrainingConfig, version: { model_version: string; preprocessing_version: string }): LogisticModel {
  const Xraw = train.map((s) => toArray(s.x));
  const y = train.map((s) => s.y);
  const k = FEATURE_KEYS.length;
  // Ec. (24): μⱼ sobre valores observados del entrenamiento; los faltantes se imputan con μⱼ (solo entrenamiento)
  const means = Array.from({ length: k }, (_, j) => {
    const obs = Xraw.map((r) => r[j]).filter((v): v is number => v !== null);
    return obs.length ? obs.reduce((a, b) => a + b, 0) / obs.length : 0;
  });
  const X = Xraw.map((r) => r.map((v, j) => (v === null ? means[j] : v)));
  // σⱼ poblacional (divisor N); columna constante (σ = 0) ⇒ σ := 1 (regla versionada)
  const stds = Array.from({ length: k }, (_, j) => Math.sqrt(X.reduce((a, r) => a + (r[j] - means[j]) ** 2, 0) / X.length) || 1);
  const Z = X.map((r) => r.map((v, j) => (v - means[j]) / stds[j]));
  const pos = y.filter((v) => v === 1).length;
  const neg = y.length - pos;
  const w = y.map((v) => (cfg.class_weight === "balanced" ? (v === 1 ? y.length / (2 * pos) : y.length / (2 * neg)) : 1));

  let b0 = 0;
  const beta = new Array(k).fill(0);
  for (let epoch = 0; epoch < cfg.epochs; epoch++) {
    let g0 = 0;
    const g = new Array(k).fill(0);
    for (let i = 0; i < Z.length; i++) {
      let z = b0;
      for (let j = 0; j < k; j++) z += beta[j] * Z[i][j];
      const err = (sigmoid(z) - y[i]) * w[i];
      g0 += err;
      for (let j = 0; j < k; j++) g[j] += err * Z[i][j];
    }
    // Ec. (29)–(31): g₀ = (1/N)Σ(p̂−y) ; gⱼ = (1/N)Σ(p̂−y)x̃ⱼ + λβⱼ ; β ← β − η·g  (intercepto sin penalizar)
    b0 -= cfg.learning_rate * (g0 / Z.length);
    for (let j = 0; j < k; j++) {
      beta[j] -= cfg.learning_rate * (g[j] / Z.length + cfg.l2 * beta[j]);
      if (cfg.nonnegative && beta[j] < 0) beta[j] = 0; // proyección sobre βⱼ ≥ 0
    }
  }

  return {
    ...version,
    feature_names: FEATURE_KEYS,
    intercept: round(b0, 6),
    coefficients: beta.map((b) => round(b, 6)),
    means: means.map((m) => round(m, 6)),
    stds: stds.map((s) => round(s, 6)),
    metrics: null,
    training_config: { ...cfg, solver: "batch-gradient-descent", library: "huequitas-core", n_train: train.length, loss: "J(β) = −(1/N)Σ[y ln p̂ + (1−y) ln(1−p̂)] + (λ/2)Σβⱼ² (Ec. 28)", final_loss: round(logLoss(Z, y, b0, beta, cfg.l2), 6), init: "β = 0", stopping: "épocas fijas" },
    dataset_hash: sha256(canonicalJson(train.map((s) => [s.id, s.y, toArray(s.x)]))),
    created_at: new Date().toISOString(),
  };
}

/** Ec. (28): pérdida logística media con penalización L2 (sin intercepto). */
export function logLoss(Z: number[][], y: number[], b0: number, beta: number[], l2: number): number {
  let J = 0;
  for (let i = 0; i < Z.length; i++) {
    let z = b0;
    for (let j = 0; j < beta.length; j++) z += beta[j] * Z[i][j];
    const p = Math.min(1 - 1e-12, Math.max(1e-12, sigmoid(z)));
    J += y[i] * Math.log(p) + (1 - y[i]) * Math.log(1 - p);
  }
  return -J / Math.max(1, Z.length) + (l2 / 2) * beta.reduce((a, b) => a + b * b, 0);
}

export interface EvaluationMetrics {
  n: number; positives: number; threshold_ipr: number;
  tp: number; fp: number; tn: number; fn: number;
  accuracy: number; precision: number; recall: number; f1: number; auc: number; brier: number;
  calibration: { bin: string; mean_predicted: number; observed_rate: number; n: number }[];
  per_level: { level: PriorityLevel; n: number; positive_rate: number }[];
}

export function evaluate(model: LogisticModel, samples: Sample[], thresholdIpr = 60): EvaluationMetrics {
  return evaluatePredictions(samples.map((s) => ({ y: s.y, p: predict(model, s.x).probability })), thresholdIpr);
}

/** Métricas a partir de probabilidades ya calculadas (p. ej. predicciones fuera de pliegue de la validación cruzada). */
export function evaluatePredictions(preds: { y: number; p: number }[], thresholdIpr = 60): EvaluationMetrics {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (const { y, p } of preds) {
    const yhat = p * 100 >= thresholdIpr ? 1 : 0;
    if (yhat && y) tp++; else if (yhat && !y) fp++; else if (!yhat && !y) tn++; else fn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  // AUC (Mann–Whitney)
  const P = preds.filter((d) => d.y === 1).map((d) => d.p);
  const N = preds.filter((d) => d.y === 0).map((d) => d.p);
  let wins = 0;
  for (const a of P) for (const b of N) wins += a > b ? 1 : a === b ? 0.5 : 0;
  const auc = P.length && N.length ? wins / (P.length * N.length) : 0;
  const brier = preds.reduce((a, d) => a + (d.p - d.y) ** 2, 0) / Math.max(1, preds.length);
  const calibration = [0, 0.2, 0.4, 0.6, 0.8].map((lo) => {
    const hi = lo + 0.2;
    const inBin = preds.filter((d) => d.p >= lo && (d.p < hi || (hi >= 1 && d.p <= 1)));
    return {
      bin: `${lo.toFixed(1)}–${hi.toFixed(1)}`,
      mean_predicted: round(inBin.reduce((a, d) => a + d.p, 0) / Math.max(1, inBin.length), 3),
      observed_rate: round(inBin.reduce((a, d) => a + d.y, 0) / Math.max(1, inBin.length), 3),
      n: inBin.length,
    };
  });
  const per_level = LEVEL_ORDER.map((level) => {
    const inL = preds.filter((d) => levelFor(d.p * 100) === level);
    return { level, n: inL.length, positive_rate: round(inL.reduce((a, d) => a + d.y, 0) / Math.max(1, inL.length), 3) };
  });
  return {
    n: preds.length, positives: P.length, threshold_ipr: thresholdIpr, tp, fp, tn, fn,
    accuracy: round((tp + tn) / Math.max(1, preds.length), 4), precision: round(precision, 4), recall: round(recall, 4),
    f1: round(f1, 4), auc: round(auc, 4), brier: round(brier, 4), calibration, per_level,
  };
}

// ---------------- Persistencia / versionado ----------------

export async function saveModel(m: LogisticModel, activate = true): Promise<void> {
  await tx(async () => {
    if (activate) await run("UPDATE models SET active=0");
    await run(`INSERT INTO models(model_version,preprocessing_version,created_at,feature_names,intercept,coefficients,means,stds,metrics,training_config,dataset_hash,active)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(model_version) DO UPDATE SET preprocessing_version=excluded.preprocessing_version, created_at=excluded.created_at,
           feature_names=excluded.feature_names, intercept=excluded.intercept, coefficients=excluded.coefficients, means=excluded.means,
           stds=excluded.stds, metrics=excluded.metrics, training_config=excluded.training_config, dataset_hash=excluded.dataset_hash, active=excluded.active`,
      m.model_version, m.preprocessing_version, m.created_at, JSON.stringify(m.feature_names), m.intercept, JSON.stringify(m.coefficients),
      JSON.stringify(m.means), JSON.stringify(m.stds), JSON.stringify(m.metrics), JSON.stringify(m.training_config), m.dataset_hash, activate ? 1 : 0);
  });
}

function rowToModel(r: Record<string, unknown>): LogisticModel {
  return {
    model_version: String(r.model_version), preprocessing_version: String(r.preprocessing_version), created_at: String(r.created_at),
    feature_names: parseJson(r.feature_names, FEATURE_KEYS), intercept: Number(r.intercept), coefficients: parseJson(r.coefficients, []),
    means: parseJson(r.means, []), stds: parseJson(r.stds, []), metrics: parseJson(r.metrics, null),
    training_config: parseJson(r.training_config, {}), dataset_hash: String(r.dataset_hash),
  };
}

let artifactChecked = false;
export async function activeModel(): Promise<LogisticModel> {
  // Despliegue: el artefacto versionado del repositorio (models/active.json) se registra y activa una sola vez por versión.
  // Si la BD no tiene esa versión (primer arranque o despliegue de un modelo nuevo), se incorpora y pasa a ser el activo;
  // una activación manual posterior de otra versión se respeta porque el artefacto ya consta en la BD.
  if (!artifactChecked) {
    artifactChecked = true;
    const artifact = join(repoRoot(), "models", "active.json");
    if (process.env.LOAD_MODEL_ARTIFACT !== "0" && existsSync(artifact)) {
      try {
        const m = JSON.parse(readFileSync(artifact, "utf8")) as LogisticModel;
        const known = await get("SELECT 1 AS x FROM models WHERE model_version=?", m.model_version);
        if (!known && m.preprocessing_version === PREP_VERSION_EXPECTED && m.coefficients?.length === FEATURE_KEYS.length) {
          await saveModel({ ...m, training_config: { ...m.training_config, deployed_from: "models/active.json" } }, true);
        }
      } catch (e) {
        // Otro proceso pudo registrarlo a la vez, o la BD rechazó el artefacto: se sigue con el modelo activo registrado.
        console.error("[modelo] no se pudo registrar models/active.json:", (e as Error).message);
      }
    }
  }
  const r = await get("SELECT * FROM models WHERE active=1 LIMIT 1");
  return r ? rowToModel(r) : BASELINE_MODEL;
}

const PREP_VERSION_EXPECTED = "prep-v2";

export async function getModel(version: string): Promise<LogisticModel | null> {
  const r = await get("SELECT * FROM models WHERE model_version=?", version);
  return r ? rowToModel(r) : version === BASELINE_MODEL.model_version ? BASELINE_MODEL : null;
}

export async function listModels(): Promise<(LogisticModel & { active: boolean })[]> {
  return (await all("SELECT * FROM models ORDER BY created_at DESC")).map((r) => ({ ...rowToModel(r), active: Number(r.active) === 1 }));
}

export async function activeThresholds(): Promise<ThresholdSet> {
  const r = await get<{ threshold_version: string; bands: string }>("SELECT * FROM thresholds WHERE active=1 LIMIT 1");
  return r ? { threshold_version: r.threshold_version, bands: JSON.parse(r.bands) } : DEFAULT_THRESHOLDS;
}

export async function saveThresholds(t: ThresholdSet): Promise<void> {
  await tx(async () => {
    await run("UPDATE thresholds SET active=0");
    await run(`INSERT INTO thresholds(threshold_version,created_at,bands,active) VALUES (?,?,?,1)
               ON CONFLICT(threshold_version) DO UPDATE SET created_at=excluded.created_at, bands=excluded.bands, active=1`,
      t.threshold_version, new Date().toISOString(), JSON.stringify(t.bands));
  });
}

export function round(x: number, d = 3): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}
