/**
 * Fase 5: entrenamiento, validación y versionado del modelo logístico.
 * Usa EXACTAMENTE el vector registrado por el servicio analítico (mismo preprocesamiento que en inferencia) y las
 * etiquetas de referencia (sintéticas controladas + decisiones humanas incorporadas con control de calidad).
 *
 * Validación: 5 pliegues agrupados por usuario/campaña + validación temporal con ventana creciente; diagnóstico de
 * coeficientes negativos; variante monótona (βⱼ ≥ 0); recalibración de Platt fuera de pliegue incorporada a los
 * coeficientes (la Ec. 26 se mantiene). Las métricas publicadas son fuera de pliegue (nunca sobre datos de entrenamiento).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  all, DEFAULT_TRAINING, evaluatePredictions, FEATURES, listModels, parseJson, PREPROCESSING_VERSION, repoRoot, saveModel, validateAndTrain,
  type FeatureVector, type TimedSample,
} from "@huequitas/core";

export async function trainAndEvaluate(version?: string) {
  const rows = await all<{ review_id: string; user_hash: string; features: string; label: number; scenario: string | null; source: string; created_at: string }>(
    `SELECT a.review_id, a.user_hash, a.features, l.label, l.scenario, l.source, r.created_at
       FROM analyses a
       JOIN (SELECT review_id, MAX(created_at) m FROM analyses GROUP BY review_id) last ON last.review_id=a.review_id AND last.m=a.created_at
       JOIN labels l ON l.review_id=a.review_id
       JOIN reviews r ON r.review_id=a.review_id`);
  if (rows.length < 20) throw new Error(`Muy pocos casos etiquetados con análisis (${rows.length}). Ejecute primero el análisis.`);

  // Agrupación por campaña/escenario para que cuentas coordinadas no se repartan entre entrenamiento y prueba
  const samples: TimedSample[] = rows.map((r) => ({
    id: r.review_id, ts: r.created_at,
    group: r.label === 1 && r.scenario && /coordinad|similares|masiva|ataque/.test(r.scenario) ? `${r.scenario}` : r.user_hash,
    x: parseJson<{ vector: FeatureVector }>(r.features, { vector: {} as FeatureVector }).vector,
    y: r.label === 1 ? 1 : 0,
  }));

  const n = (await listModels()).filter((m) => /^lr-v\d+$/.test(m.model_version)).length;
  const { model, report, oof } = validateAndTrain(samples, DEFAULT_TRAINING, { model_version: version ?? `lr-v${n + 1}`, preprocessing_version: PREPROCESSING_VERSION });
  model.metrics = evaluatePredictions(oof);
  model.training_config = { ...model.training_config, n_train: samples.length, evaluation: "fuera de pliegue (5 pliegues por usuario/campaña), probabilidades calibradas", label_sources: [...new Set(rows.map((r) => r.source))] };
  await saveModel(model, true);

  const out = {
    model_version: model.model_version, created_at: model.created_at, dataset_hash: model.dataset_hash, n: samples.length,
    coefficients: Object.fromEntries(FEATURES.map((f, j) => [f.key, model.coefficients[j]])), intercept: model.intercept,
    metrics_out_of_fold: model.metrics, validation: report,
  };
  const dir = join(repoRoot(), "docs", "resultados");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `modelo-${model.model_version}.json`), JSON.stringify(out, null, 2));
  mkdirSync(join(repoRoot(), "models"), { recursive: true });
  writeFileSync(join(repoRoot(), "models", "active.json"), JSON.stringify(model, null, 2));
  return out;
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("scripts/train.ts")) {
  const r = await trainAndEvaluate(process.argv.find((a) => a.startsWith("--version="))?.slice(10));
  const v = r.validation;
  const fmt = (s: typeof v.constrained.user) => `AUC ${s.mean.auc} ± ${s.sd.auc} · F1 ${s.mean.f1} · ECE ${s.mean.ece}`;
  console.log(JSON.stringify({
    model: r.model_version, n: r.n, positives: v.positives, groups: v.groups, chosen: v.chosen, reason: v.choice_reason,
    cv_user: { libre: fmt(v.unconstrained.user), monotono: fmt(v.constrained.user) },
    cv_temporal: { libre: fmt(v.unconstrained.temporal), monotono: fmt(v.constrained.temporal) },
    negativos: v.coefficients.filter((c) => c.beta < 0).map((c) => `${c.key} β=${c.beta}: ${c.diagnosis}`),
    calibracion: v.calibration && { a: v.calibration.a, b: v.calibration.b, ece: `${v.calibration.ece_before} → ${v.calibration.ece_after}`, brier: `${v.calibration.brier_before} → ${v.calibration.brier_after}` },
    coeficientes: r.coefficients, oof: { auc: r.metrics_out_of_fold.auc, f1: r.metrics_out_of_fold.f1, precision: r.metrics_out_of_fold.precision, recall: r.metrics_out_of_fold.recall },
  }, null, 2));
}
