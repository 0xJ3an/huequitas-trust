/**
 * Pruebas de los controles recomendados: español ecuatoriano, coherencia entre reseñas, cobertura de telemetría,
 * prioridad versionada, reevaluación retrospectiva y escalamiento independiente del IPR. BD aislada.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "huequitas-ctrl-"));
process.env.LOAD_MODEL_ARTIFACT = "0";
const core = await import("../src/index.ts");

test("español ecuatoriano: modismos, muletillas y diminutivos", () => {
  assert.ok(core.polarity("El encebollado de ley, bacán") > 0.4);
  assert.ok(core.polarity("Chimbo, un robo, nunca más") < -0.6);
  // «nomás» y «no ve» no niegan
  assert.ok(core.polarity("Pase nomás, buena atención") > 0);
  assert.ok(core.polarity("Rico, ¿no ve?") > 0);
  // «simple» en comida = insípido
  assert.ok(core.polarity("La sopa estaba simple") < 0);
  assert.equal(core.stripDiminutive("baratito"), "barato");
  const a = core.analyzeEcuadorian("full rico el bolón, de ley");
  assert.ok(a.expressions.some((e) => e.effect === "intensificador"));
  assert.ok(a.dishes.includes("bolon"));
  assert.deepEqual(core.declaredCities("Soy de Quito y vine de paseo"), ["quito"]);
});

test("validación de varias reseñas del mismo usuario sobre un negocio", () => {
  const t = (h: number) => new Date(Date.UTC(2026, 10, 1) + h * 3600_000).toISOString();
  const base = { status: "active", session_id: "s1" };
  const txt = "Muy buen almuerzo, el seco de pollo estaba bueno y la atención amable";
  assert.equal(core.classifyPair({ ...base, text: txt, rating: 5, created_at: t(0) }, { ...base, text: txt, rating: 5, created_at: t(0.01) }).class, "doble_envio");
  assert.equal(core.classifyPair({ ...base, text: txt, rating: 5, created_at: t(0) }, { ...base, text: txt + "!", rating: 5, created_at: t(5) }).class, "duplicado");
  assert.equal(core.classifyPair({ ...base, text: txt, rating: 5, created_at: t(0) }, { ...base, text: "Pésimo, frío y caro", rating: 1, created_at: t(2) }).class, "contradictorio");
  assert.equal(core.classifyPair({ ...base, text: txt, rating: 5, created_at: t(0) },
    { ...base, session_id: "s2", text: "Volví con mi familia, esta vez probamos el encebollado y los patacones", rating: 4, created_at: t(24 * 9) }).class, "experiencias_diferentes");
});

test("contradicciones, cobertura de telemetría, prioridad versionada y escalamiento", async () => {
  const now = Date.now();
  const iso = (m: number) => new Date(now - m * 60_000).toISOString();
  const ing = (ev: Record<string, unknown>) => core.ingestEvent(ev as never, { source: "tracker" });
  // Cuenta con dos reseñas opuestas sobre el mismo negocio y una afirmación de «primera vez»
  await ing({ type: "auth.register", ts: iso(300), user_ref: "u1", session_token: "sess-test-1", data: {} });
  await ing({ type: "business.view", ts: iso(290), user_ref: "u1", session_token: "sess-test-1", business_ref: "b1", data: { duration_ms: 30000 } });
  await ing({ type: "review.create", ts: iso(280), user_ref: "u1", session_token: "sess-test-1", business_ref: "b1", review_ref: "r1", data: { rating: 5, text: "Excelente almuerzo, todo riquísimo, de ley", compose_ms: 40000, keystrokes: 45, pasted: false } });
  await ing({ type: "review.create", ts: iso(250), user_ref: "u1", session_token: "sess-test-1", business_ref: "b1", review_ref: "r2", data: { rating: 1, text: "Primera vez que vengo y pésimo, un robo", compose_ms: 30000, keystrokes: 40, pasted: false } });
  const [u] = await core.all<{ user_hash: string }>("SELECT user_hash FROM users LIMIT 1");
  const rep = await core.userConsistency(u.user_hash);
  assert.ok(rep.contradictions.some((c) => c.type === "calificacion_opuesta"), JSON.stringify(rep.contradictions));
  assert.ok(rep.contradictions.some((c) => c.type === "primera_visita_repetida"));
  assert.equal(rep.same_business[0].verdict, "contradictorio");

  const revs = await core.all<{ review_id: string }>("SELECT review_id FROM reviews ORDER BY created_at");
  const cov = await core.telemetryCoverage(revs[0].review_id);
  assert.ok(cov && cov.instrumented && cov.readings.find((r) => r.signal.startsWith("Visita"))!.status === "normal");
  // Una reseña del conector (sin rastreador) no se marca como «publicó sin visitar»: queda «sin datos»
  await core.ingestEvent({ type: "review.create", ts: iso(100), user_ref: "u2", session_token: "conn-review-r3", business_ref: "b1", review_ref: "r3", data: { rating: 4, text: "Buena sazón, volveré" } } as never, { source: "huequitas-db" });
  const r3 = (await core.all<{ review_id: string }>("SELECT review_id FROM reviews ORDER BY created_at DESC LIMIT 1"))[0];
  const cov3 = await core.telemetryCoverage(r3.review_id);
  assert.equal(cov3!.instrumented, false);
  assert.equal(cov3!.readings.find((r) => r.signal.startsWith("Visita"))!.status, "sin_datos");

  // Escalamiento independiente del IPR (sin análisis previo): exige justificación y evidencia verificable
  await assert.rejects(core.escalateCase({ review_id: r3.review_id, level: "high", justification: "corta", evidence: [], actor: "test" }));
  await assert.rejects(core.escalateCase({ review_id: r3.review_id, level: "high", justification: "Evidencia adicional aportada por el negocio afectado", evidence: [{ kind: "evento", ref: "999999", note: "" }], actor: "test" }));
  const esc = await core.escalateCase({ review_id: r3.review_id, level: "high", justification: "Evidencia adicional aportada por el negocio afectado", evidence: [{ kind: "externa", ref: "", note: "Reporte del negocio con capturas" }], actor: "test" });
  const al = await core.get<{ escalated: number; escalation_level: string; ipr: number }>("SELECT escalated, escalation_level, ipr FROM alerts WHERE case_id=?", esc.case_id);
  assert.equal(Number(al!.escalated), 1);
  assert.equal(al!.escalation_level, "high");
  assert.equal(core.effectiveLevel("none", 1, "high"), "high");
  // Versiones encadenadas e inmutables
  await core.deescalateCase(esc.case_id, "test", "Revisado: el reporte no se sostiene");
  const h = await core.priorityHistory(esc.case_id);
  assert.deepEqual(h.map((v) => v.source), ["escalamiento_humano", "desescalamiento_humano"]);
  assert.equal((await core.verifyPriorityChain(esc.case_id)).ok, true);
  await assert.rejects(core.run("UPDATE priority_versions SET ipr=99 WHERE case_id=?", esc.case_id));
});
