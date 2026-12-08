/**
 * Validación del modelo logístico (Fase 5, mejora continua):
 *  - Validación cruzada agrupada por usuario/campaña (sin fuga entre cuentas coordinadas) y validación temporal
 *    con ventana creciente (forward chaining: se entrena con periodos anteriores y se evalúa en el siguiente).
 *  - Diagnóstico de coeficientes negativos: signo univariado vs. multivariado, colinealidad y estabilidad entre pliegues.
 *  - Recalibración de Platt sobre predicciones fuera de pliegue: p' = σ(a·z + b). Se incorpora en los coeficientes
 *    (β₀' = a·β₀ + b, βⱼ' = a·βⱼ), de modo que IPR = 100·σ(β₀' + Σβⱼ'·x̃ⱼ) sigue siendo exactamente la Ec. 26.
 *  - Distribución de referencia (histogramas por señal e IPR) para el seguimiento de deriva.
 */
import { FEATURES, FEATURE_KEYS, mulberry32, predict, round, sigmoid, toArray, trainLogistic, type LogisticModel, type Sample, type TrainingConfig } from "./model.ts";

export interface TimedSample extends Sample { ts: string }

export interface FoldMetrics {
  fold: string; n_train: number; n_test: number; positives_test: number;
  auc: number | null; f1: number; precision: number; recall: number; brier: number; log_loss: number; ece: number;
}
export interface CvSummary {
  scheme: string; folds: FoldMetrics[];
  mean: { auc: number | null; f1: number; precision: number; recall: number; brier: number; ece: number };
  sd: { auc: number | null; f1: number };
}

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const sd = (a: number[]) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) : 0; };

function auc(y: number[], p: number[]): number | null {
  const P = p.filter((_, i) => y[i] === 1), N = p.filter((_, i) => y[i] === 0);
  if (!P.length || !N.length) return null;
  let w = 0;
  for (const a of P) for (const b of N) w += a > b ? 1 : a === b ? 0.5 : 0;
  return w / (P.length * N.length);
}

/** Error de calibración esperado (10 intervalos de igual ancho). */
export function ece(y: number[], p: number[], bins = 10): number {
  let e = 0;
  for (let b = 0; b < bins; b++) {
    const lo = b / bins, hi = (b + 1) / bins;
    const idx = p.map((v, i) => (v >= lo && (v < hi || (b === bins - 1 && v <= 1)) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) continue;
    e += (idx.length / p.length) * Math.abs(mean(idx.map((i) => p[i])) - mean(idx.map((i) => y[i])));
  }
  return e;
}

export function metricsFor(y: number[], p: number[], thresholdIpr = 60) {
  let tp = 0, fp = 0, fn = 0;
  p.forEach((v, i) => { const yh = v * 100 >= thresholdIpr ? 1 : 0; if (yh && y[i]) tp++; else if (yh && !y[i]) fp++; else if (!yh && y[i]) fn++; });
  const precision = tp + fp ? tp / (tp + fp) : 0, recall = tp + fn ? tp / (tp + fn) : 0;
  const ll = -mean(p.map((v, i) => { const q = Math.min(1 - 1e-12, Math.max(1e-12, v)); return y[i] * Math.log(q) + (1 - y[i]) * Math.log(1 - q); }));
  return {
    auc: auc(y, p), precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
    brier: mean(p.map((v, i) => (v - y[i]) ** 2)), log_loss: ll, ece: ece(y, p),
  };
}

/** k pliegues por grupo (usuario o campaña), estratificados por la presencia de positivos en el grupo. */
export function groupKFold(samples: Sample[], k: number, seed: number): { train: Sample[]; test: Sample[]; name: string }[] {
  const groups = [...new Set(samples.map((s) => s.group))].sort();
  const posGroup = new Set(samples.filter((s) => s.y === 1).map((s) => s.group));
  const rnd = mulberry32(seed);
  const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const ordered = [...shuffle(groups.filter((g) => posGroup.has(g))), ...shuffle(groups.filter((g) => !posGroup.has(g)))];
  const foldOf = new Map(ordered.map((g, i) => [g, i % k]));
  return Array.from({ length: k }, (_, f) => ({
    name: `usuario/campaña ${f + 1}/${k}`,
    train: samples.filter((s) => foldOf.get(s.group) !== f),
    test: samples.filter((s) => foldOf.get(s.group) === f),
  }));
}

/** Validación temporal con ventana creciente: P₁ → P₂, P₁₋₂ → P₃, … Los grupos que cruzan periodos se excluyen del entrenamiento. */
export function temporalFolds(samples: TimedSample[], periods: number): { train: Sample[]; test: Sample[]; name: string }[] {
  const sorted = [...samples].sort((a, b) => a.ts.localeCompare(b.ts));
  const cut = (i: number) => sorted[Math.min(sorted.length - 1, Math.floor((i * sorted.length) / periods))].ts;
  const bounds = Array.from({ length: periods + 1 }, (_, i) => (i === periods ? "￿" : cut(i)));
  const out: { train: Sample[]; test: Sample[]; name: string }[] = [];
  for (let p = 1; p < periods; p++) {
    const test = sorted.filter((s) => s.ts >= bounds[p] && s.ts < bounds[p + 1]);
    const testGroups = new Set(test.map((s) => s.group));
    const train = sorted.filter((s) => s.ts < bounds[p] && !testGroups.has(s.group));
    out.push({ name: `P1–P${p} → P${p + 1} (${test[0]?.ts.slice(0, 16).replace("T", " ") ?? "—"})`, train, test });
  }
  return out;
}

function runFolds(folds: { train: Sample[]; test: Sample[]; name: string }[], cfg: TrainingConfig, scheme: string) {
  const res: FoldMetrics[] = [];
  const oof: { y: number; z: number; id: string }[] = [];
  const coefs: number[][] = [];
  for (const f of folds) {
    if (!f.test.length || !f.train.some((s) => s.y === 1) || !f.train.some((s) => s.y === 0)) continue;
    const m = trainLogistic(f.train, cfg, { model_version: "cv", preprocessing_version: "cv" });
    coefs.push(m.coefficients);
    const preds = f.test.map((s) => predict(m, s.x));
    preds.forEach((pr, i) => oof.push({ y: f.test[i].y, z: pr.z, id: f.test[i].id }));
    const mt = metricsFor(f.test.map((s) => s.y), preds.map((p) => p.probability));
    res.push({ fold: f.name, n_train: f.train.length, n_test: f.test.length, positives_test: f.test.filter((s) => s.y === 1).length,
      auc: mt.auc === null ? null : round(mt.auc, 4), f1: round(mt.f1, 4), precision: round(mt.precision, 4), recall: round(mt.recall, 4),
      brier: round(mt.brier, 4), log_loss: round(mt.log_loss, 4), ece: round(mt.ece, 4) });
  }
  const aucs = res.map((r) => r.auc).filter((a): a is number => a !== null);
  const summary: CvSummary = {
    scheme, folds: res,
    mean: { auc: aucs.length ? round(mean(aucs), 4) : null, f1: round(mean(res.map((r) => r.f1)), 4), precision: round(mean(res.map((r) => r.precision)), 4),
      recall: round(mean(res.map((r) => r.recall)), 4), brier: round(mean(res.map((r) => r.brier)), 4), ece: round(mean(res.map((r) => r.ece)), 4) },
    sd: { auc: aucs.length ? round(sd(aucs), 4) : null, f1: round(sd(res.map((r) => r.f1)), 4) },
  };
  return { summary, oof, coefs };
}

/** Ajuste de Platt (regresión logística 1-D sobre z fuera de pliegue) con objetivos suavizados de Platt (1999). */
export function plattFit(oof: { y: number; z: number }[]): { a: number; b: number } {
  const nPos = oof.filter((o) => o.y === 1).length, nNeg = oof.length - nPos;
  const tPos = (nPos + 1) / (nPos + 2), tNeg = 1 / (nNeg + 2);
  let a = 1, b = 0;
  for (let it = 0; it < 5000; it++) {
    let ga = 0, gb = 0;
    for (const o of oof) { const t = o.y ? tPos : tNeg; const e = sigmoid(a * o.z + b) - t; ga += e * o.z; gb += e; }
    a -= 0.05 * (ga / oof.length + 1e-4 * (a - 1)); b -= 0.05 * (gb / oof.length);
  }
  return { a: round(a, 6), b: round(b, 6) };
}

/** Aplica la calibración a los coeficientes (la Ec. 26 se conserva). */
export function foldCalibration(m: LogisticModel, cal: { a: number; b: number }): LogisticModel {
  return { ...m, intercept: round(cal.a * m.intercept + cal.b, 6), coefficients: m.coefficients.map((c) => round(cal.a * c, 6)) };
}

const pearson = (a: number[], b: number[]) => {
  const ma = mean(a), mb = mean(b);
  const num = a.reduce((x, v, i) => x + (v - ma) * (b[i] - mb), 0);
  const den = Math.sqrt(a.reduce((x, v) => x + (v - ma) ** 2, 0) * b.reduce((x, v) => x + (v - mb) ** 2, 0));
  return den ? num / den : 0;
};

export interface CoefficientDiagnosis {
  key: string; label: string; beta: number; univariate_r: number; univariate_auc: number | null; max_collinearity: { with: string; r: number };
  fold_positive_share: number; fold_mean: number; fold_sd: number; missing_rate: number; diagnosis: string;
}

/** Diagnóstico de signos: explica por qué un βⱼ resulta negativo para una señal definida como de riesgo. */
export function diagnoseCoefficients(model: LogisticModel, samples: Sample[], foldCoefs: number[][]): CoefficientDiagnosis[] {
  const X = samples.map((s) => toArray(s.x));
  const y = samples.map((s) => s.y);
  const filled = X.map((r) => r.map((v, j) => (v === null ? model.means[j] : v)));
  return FEATURES.map((f, j) => {
    const col = filled.map((r) => r[j]);
    const r = pearson(col, y);
    const uAuc = auc(y, col);
    let best = { with: "", r: 0 };
    FEATURES.forEach((g, k) => { if (k !== j) { const c = pearson(col, filled.map((row) => row[k])); if (Math.abs(c) > Math.abs(best.r)) best = { with: g.key, r: round(c, 3) }; } });
    const fc = foldCoefs.map((c) => c[j]);
    const posShare = fc.length ? fc.filter((v) => v > 0).length / fc.length : 0;
    const beta = model.coefficients[j];
    const missing = X.filter((row) => row[j] === null).length / Math.max(1, X.length);
    let diagnosis = "Signo coherente con la definición de la señal (aumenta la prioridad).";
    if (beta < 0) {
      if (Math.abs(beta) < 0.1 && fc.length && posShare > 0 && posShare < 1) diagnosis = "Negativo pequeño e inestable entre pliegues: efecto indistinguible de cero (ruido muestral).";
      else if (r > 0 && Math.abs(best.r) >= 0.5) diagnosis = `Supresión por colinealidad con ${best.with} (r = ${best.r}): univariadamente es de riesgo, pero su efecto lo absorbe la otra señal.`;
      else if (r > 0) diagnosis = "Univariadamente de riesgo pero negativo en el modelo conjunto: efecto condicional; no se interpreta como protector.";
      else if (missing > 0.4) diagnosis = `Alta tasa de faltantes (${Math.round(missing * 100)} %): la imputación por la media sesga el coeficiente.`;
      else diagnosis = "Sin asociación positiva con la etiqueta en los datos actuales; requiere más casos etiquetados.";
    }
    return { key: f.key, label: f.label, beta: round(beta, 4), univariate_r: round(r, 3), univariate_auc: uAuc === null ? null : round(uAuc, 3), max_collinearity: best,
      fold_positive_share: round(posShare, 2), fold_mean: round(mean(fc), 4), fold_sd: round(sd(fc), 4), missing_rate: round(missing, 3), diagnosis };
  });
}

/** Histogramas de referencia (10 intervalos en [0,1]) por señal, tasa de faltantes y distribución del IPR. */
export function referenceDistribution(model: LogisticModel, samples: Sample[]) {
  const hist = (vals: number[]) => { const h = new Array(10).fill(0); for (const v of vals) h[Math.min(9, Math.max(0, Math.floor(v * 10)))]++; return h.map((c) => round(c / Math.max(1, vals.length), 4)); };
  const X = samples.map((s) => toArray(s.x));
  return {
    n: samples.length, created_at: new Date().toISOString(),
    features: Object.fromEntries(FEATURE_KEYS.map((k, j) => {
      const obs = X.map((r) => r[j]).filter((v): v is number => v !== null);
      return [k, { hist: hist(obs), missing_rate: round(1 - obs.length / Math.max(1, X.length), 4) }];
    })),
    ipr: hist(samples.map((s) => predict(model, s.x).probability)),
  };
}

export interface ValidationReport {
  created_at: string; n: number; positives: number; groups: number;
  unconstrained: { user: CvSummary; temporal: CvSummary };
  constrained: { user: CvSummary; temporal: CvSummary };
  chosen: "constrained" | "unconstrained"; choice_reason: string;
  coefficients: CoefficientDiagnosis[];
  calibration: { a: number; b: number; ece_before: number; ece_after: number; brier_before: number; brier_after: number; reliability_before: { bin: string; predicted: number; observed: number; n: number }[]; reliability_after: { bin: string; predicted: number; observed: number; n: number }[] };
}

function reliability(y: number[], p: number[]) {
  return [0, 0.2, 0.4, 0.6, 0.8].map((lo) => {
    const idx = p.map((v, i) => (v >= lo && (v < lo + 0.2 || (lo === 0.8 && v <= 1)) ? i : -1)).filter((i) => i >= 0);
    return { bin: `${lo.toFixed(1)}–${(lo + 0.2).toFixed(1)}`, predicted: round(mean(idx.map((i) => p[i])), 3), observed: round(mean(idx.map((i) => y[i])), 3), n: idx.length };
  });
}

/**
 * Validación completa + entrenamiento final. Devuelve el modelo calibrado elegido y el informe.
 * Elección: se prefiere la variante monótona (βⱼ ≥ 0) si su AUC medio por usuario no empeora más de 0,02.
 */
export function validateAndTrain(samples: TimedSample[], cfg: TrainingConfig, version: { model_version: string; preprocessing_version: string }, k = 5, periods = 4) {
  const run = (c: TrainingConfig) => {
    const u = runFolds(groupKFold(samples, k, c.seed), c, `${k} pliegues por usuario/campaña`);
    const t = runFolds(temporalFolds(samples, periods), c, `temporal, ventana creciente (${periods} periodos)`);
    return { u, t };
  };
  const free = run({ ...cfg, nonnegative: false });
  const mono = run({ ...cfg, nonnegative: true });
  const aFree = free.u.summary.mean.auc ?? 0, aMono = mono.u.summary.mean.auc ?? 0;
  const chosenKey = aMono >= aFree - 0.02 ? "constrained" : "unconstrained";
  const chosen = chosenKey === "constrained" ? mono : free;
  const finalCfg = { ...cfg, nonnegative: chosenKey === "constrained" };

  const raw = trainLogistic(samples, finalCfg, version);
  const unconstrainedFull = trainLogistic(samples, { ...cfg, nonnegative: false }, version);
  const cal = plattFit(chosen.u.oof);
  const model = foldCalibration(raw, cal);

  const yO = chosen.u.oof.map((o) => o.y);
  const pBefore = chosen.u.oof.map((o) => sigmoid(o.z));
  const pAfter = chosen.u.oof.map((o) => sigmoid(cal.a * o.z + cal.b));
  const report: ValidationReport = {
    created_at: new Date().toISOString(), n: samples.length, positives: samples.filter((s) => s.y === 1).length, groups: new Set(samples.map((s) => s.group)).size,
    unconstrained: { user: free.u.summary, temporal: free.t.summary },
    constrained: { user: mono.u.summary, temporal: mono.t.summary },
    chosen: chosenKey,
    choice_reason: chosenKey === "constrained"
      ? `Monótono (βⱼ ≥ 0): AUC por usuario ${aMono.toFixed(3)} vs ${aFree.toFixed(3)} sin restricción; se elige por interpretabilidad (cada xⱼ es una señal de riesgo).`
      : `Sin restricción: la variante monótona pierde ${(aFree - aMono).toFixed(3)} de AUC por usuario (> 0,02).`,
    coefficients: diagnoseCoefficients(unconstrainedFull, samples, free.u.coefs),
    calibration: {
      ...cal, ece_before: round(ece(yO, pBefore), 4), ece_after: round(ece(yO, pAfter), 4),
      brier_before: round(mean(pBefore.map((p, i) => (p - yO[i]) ** 2)), 4), brier_after: round(mean(pAfter.map((p, i) => (p - yO[i]) ** 2)), 4),
      reliability_before: reliability(yO, pBefore), reliability_after: reliability(yO, pAfter),
    },
  };
  model.training_config = {
    ...model.training_config, nonnegative: finalCfg.nonnegative, calibration: { method: "Platt (fuera de pliegue, por usuario)", ...cal, folded_into_coefficients: true },
    uncalibrated: { intercept: raw.intercept, coefficients: raw.coefficients }, validation_report: report, reference: referenceDistribution(model, samples),
  };
  return { model, report, oof: pAfter.map((p, i) => ({ y: yO[i], p })) };
}
