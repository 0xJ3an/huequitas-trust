/**
 * Pipeline completo del entorno controlado (reproducible con semilla fija):
 *  1. Reinicio del repositorio            5. Re-evaluación de todas las reseñas con lr-v2
 *  2. Escenarios de prueba (Tabla 20)     6. Edición/eliminación posterior a alertas
 *  3. Análisis vía MCP con modelo base    7. Re-análisis de lo modificado + verificación de cadena
 *  4. Entrenamiento y validación (lr-v2, prep-v2)
 */
import { analyzePending, AI_MODEL, investigateCase } from "@huequitas/analyzer";
import {
  all, dashboardStats, deleteReview, editReview, pseudonymize, resetDatabase, saveThresholds, DEFAULT_THRESHOLDS,
  simulateScenarios, verifyEventChain, exec,
} from "@huequitas/core";
import { ensureMcp } from "./lib.ts";
import { trainAndEvaluate } from "./train.ts";

// El pipeline parte del modelo base ilustrativo (no carga el artefacto desplegable)
process.env.LOAD_MODEL_ARTIFACT = "0";
const seed = Number(process.argv.find((a) => a.startsWith("--seed="))?.split("=")[1] ?? 42);
const t0 = Date.now();
const step = (s: string) => console.log(`\n\x1b[36m▶ ${s}\x1b[0m`);

step("1. Reinicio del repositorio controlado");
await resetDatabase();
await exec("DELETE FROM models");
await exec("DELETE FROM thresholds");
await saveThresholds(DEFAULT_THRESHOLDS);

step("2. Generación de escenarios de prueba (Tabla 20)");
const sim = await simulateScenarios(seed);
const byScenario = sim.labels.reduce<Record<string, number>>((a, l) => ((a[l.scenario] = (a[l.scenario] ?? 0) + 1), a), {});
console.log(`   ${sim.users} usuarios · ${sim.reviews} reseñas · ${sim.events} eventos`);
console.table(byScenario);

const mcp = await ensureMcp();
try {
  step(`3. Análisis vía MCP con el modelo base ilustrativo (IA: ${process.env.ANTHROPIC_API_KEY ? AI_MODEL : "heurística local"})`);
  let res = await analyzePending({ onProgress: (_o, i, n) => i % 25 === 0 && console.log(`   ${i}/${n}`) });
  console.log(`   analizadas: ${res.filter((r) => r.ok).length}, errores: ${res.filter((r) => !r.ok).length}`);
  res.filter((r) => !r.ok).slice(0, 3).forEach((r) => console.log("   ✗", r.review_id, r.error));

  step("4. Entrenamiento, validación y versionado del modelo logístico");
  const tr = await trainAndEvaluate("lr-v2");
  console.log(`   n=${tr.n} · fuera de pliegue: P=${tr.metrics_out_of_fold.precision} R=${tr.metrics_out_of_fold.recall} F1=${tr.metrics_out_of_fold.f1} AUC=${tr.metrics_out_of_fold.auc} · ${tr.validation.choice_reason}`);
  console.table(tr.coefficients);

  step("5. Re-evaluación completa con lr-v2");
  res = await analyzePending({ mode: "all" });
  console.log(`   re-evaluadas: ${res.filter((r) => r.ok).length}`);

  step("6. Acciones posteriores a la alerta (edición y eliminación)");
  const camp = sim.labels.find((l) => l.scenario === "actividad_coordinada")!;
  const atk = sim.labels.find((l) => l.scenario === "ataque_coordinado")!;
  await editReview(camp.user_ref, camp.review_ref, 4, "Buen lugar, la comida estuvo bien. Recomendado.");
  await deleteReview(atk.user_ref, atk.review_ref);
  console.log(`   editada: ${pseudonymize("rev", camp.review_ref)} · eliminada: ${pseudonymize("rev", atk.review_ref)}`);

  step("7. Re-análisis de reseñas modificadas y verificación de integridad");
  res = await analyzePending();
  console.log(`   re-analizadas: ${res.length}`);
  const chain = await verifyEventChain();
  console.log(`   cadena de eventos: ${chain.ok ? "ÍNTEGRA" : "ROTA en seq " + chain.first_broken_seq} (${chain.checked} eventos, cabeza ${chain.head_hash.slice(0, 16)}…)`);

  step("8. Investigación del agente de IA vía MCP sobre los casos de mayor prioridad (reglas R1–R10)");
  const top = await all<{ case_id: string }>("SELECT case_id FROM alerts WHERE status<>'closed' ORDER BY ipr DESC LIMIT 12");
  for (const t of top) {
    const r = await investigateCase(t.case_id);
    console.log(`   ${t.case_id} · ${r.mode} · ${r.trace.length} llamadas MCP · ${r.accepted ? "dictamen " + r.investigation_id + " → revisión manual" : "rechazado: " + r.violations.map((v) => v.rule).join(",")}`);
  }

  const levels = await all<{ priority_level: string; n: number }>("SELECT priority_level, COUNT(*) n FROM alerts GROUP BY priority_level");
  console.log("\nResumen:", JSON.stringify(await dashboardStats(), null, 0));
  console.table(levels);
  console.log(`\n✔ Pipeline completado en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
} finally {
  mcp?.kill();
}
