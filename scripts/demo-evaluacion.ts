/**
 * Evaluación con datos demo de los controles recomendados (entorno controlado).
 *
 * Añade al repositorio de demostración diez escenarios sintéticos, cada uno con un resultado esperado:
 *  - reseña auténtica en español ecuatoriano
 *  - contradicciones de calificación y de «primera vez»
 *  - doble envío y visitas distintas al mismo negocio
 *  - texto reutilizado con el sentido opuesto
 *  - reseñas con y sin telemetría
 *  - copias posteriores del texto (reevaluación retrospectiva)
 *  - escalamiento humano
 * Los escenarios se analizan por la vía normal: rastreador → registro → MCP → servicio analítico.
 * Después se ejecuta la reevaluación retrospectiva y se compara lo obtenido con lo esperado.
 *
 * Uso: npx tsx --env-file=.env scripts/demo-evaluacion.ts
 * Es idempotente: un escenario ya cargado no se vuelve a crear.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { analyzePending } from "@huequitas/analyzer";
import {
  analyzeEcuadorian, escalateCase, get, ingestEvent, latestAnalysisForCase, polarity, priorityHistory, pseudonymize, repoRoot, retrospectiveSweep,
  reviewConsistency, sessionReplay, telemetryCoverage, verifyPriorityChain, type RawEvent,
} from "@huequitas/core";
import { ensureMcp } from "./lib.ts";

const H = 3600_000, M = 60_000;
const NOW = Date.now();
const DEV = (n: number) => ({ ua: `Mozilla/5.0 (Linux; Android 14; demo-${n}) Chrome/131`, screen: "412x915", tz: "America/Guayaquil", lang: "es-EC" });
const BIZ = {
  rosita: { ref: "hueca-dona-rosita", name: "Encebollados Doña Rosita", category: "Encebollado", zone: "La Floresta" },
  locro: { ref: "locro-la-abuela", name: "Locro de la Abuela", category: "Sopas", zone: "Centro Histórico" },
  fritada: { ref: "fritada-tradicion", name: "Fritada La Tradición", category: "Fritada", zone: "San Blas" },
  bolones: { ref: "bolones-guayaco", name: "Bolones El Guayaco", category: "Desayunos", zone: "La Carolina" },
  cafe: { ref: "cafe-ronda", name: "Café de La Ronda", category: "Cafetería", zone: "La Ronda" },
  helados: { ref: "helados-paila-rosalia", name: "Helados de Paila Rosalía", category: "Postres", zone: "Centro Histórico" },
  seco: { ref: "seco-chivo-mary", name: "Seco de Chivo Doña Mary", category: "Platos fuertes", zone: "Chillogallo" },
} as const;
type Biz = (typeof BIZ)[keyof typeof BIZ];

let created = 0;
async function emit(e: Omit<RawEvent, "ts" | "event_id"> & { at: number }, source: "simulator" | "huequitas-db" = "simulator", ip = "190.152.10.20") {
  const { at, ...rest } = e;
  await ingestEvent({ ...rest, ts: new Date(at).toISOString(), event_id: randomUUID() } as RawEvent, { ip, source });
}
const exists = async (reviewRef: string) => !!(await get("SELECT 1 AS x FROM reviews WHERE review_id=?", pseudonymize("rev", reviewRef)));

/** Sesión instrumentada completa: acceso, navegación, perfil, formulario y publicación tecleada. */
async function honestReview(o: { user: string; biz: Biz; ref: string; at: number; rating: number; text: string; dev: number; register?: boolean; visit?: boolean; pasted?: boolean; cps?: number }) {
  if (await exists(o.ref)) return;
  const st = `eval-${o.ref}`;
  const dev = DEV(o.dev);
  let t = o.at;
  if (o.register) { await emit({ type: "auth.register", session_token: `reg-${st}`, user_ref: o.user, device: dev, data: { name: `Usuario ${o.user}` }, at: t - 20 * 24 * H }); }
  await emit({ type: "auth.login", session_token: st, user_ref: o.user, device: dev, data: { result: "success" }, at: t }); t += 9_000;
  if (o.visit !== false) {
    await emit({ type: "search", session_token: st, user_ref: o.user, device: dev, data: { term: o.biz.category.toLowerCase(), category: o.biz.category }, at: t }); t += 14_000;
    await emit({ type: "business.view", session_token: st, user_ref: o.user, business_ref: o.biz.ref, device: dev, data: { duration_ms: 48_000, business_name: o.biz.name, category: o.biz.category, zone: o.biz.zone }, at: t }); t += 48_000;
  }
  await emit({ type: "review.form_open", session_token: st, user_ref: o.user, business_ref: o.biz.ref, device: dev, data: { business_name: o.biz.name, category: o.biz.category, zone: o.biz.zone }, at: t });
  const cps = o.cps ?? 3.2;
  const compose = Math.round((o.text.length / cps) * 1000);
  t += compose;
  await emit({ type: "review.create", session_token: st, user_ref: o.user, business_ref: o.biz.ref, review_ref: o.ref, device: dev,
    data: { rating: o.rating, text: o.text, text_length: o.text.length, compose_ms: compose, keystrokes: o.pasted ? 2 : Math.round(o.text.length * 1.15), pasted: !!o.pasted, pasted_chars: o.pasted ? o.text.length : 0, business_name: o.biz.name, category: o.biz.category, zone: o.biz.zone }, at: t });
  await emit({ type: "auth.logout", session_token: st, user_ref: o.user, device: dev, data: {}, at: t + 6_000 });
  created++;
}

/** Reseña que llega por el conector de la base de Huequitas (sin rastreador de navegación). */
async function connectorReview(o: { user: string; biz: Biz; ref: string; at: number; rating: number; text: string }) {
  if (await exists(o.ref)) return;
  await emit({ type: "auth.register", session_token: `db-${o.user}`, user_ref: o.user, data: { name: `Usuario ${o.user}` }, at: o.at - 40 * 24 * H }, "huequitas-db");
  await emit({ type: "review.create", session_token: `db-${o.ref}`, user_ref: o.user, business_ref: o.biz.ref, review_ref: o.ref,
    data: { rating: o.rating, text: o.text, text_length: o.text.length, business_name: o.biz.name, category: o.biz.category, zone: o.biz.zone }, at: o.at }, "huequitas-db");
  created++;
}

const COPY = "Increíble lugar, la mejor experiencia gastronómica de Quito, servicio excepcional y precios justos, totalmente recomendado para toda la familia";

// ---------------------------------------------------------------- Escenarios
const T0 = NOW - 12 * 24 * H;
// E1 · español ecuatoriano auténtico
await honestReview({ user: "eval-ec-1", biz: BIZ.rosita, ref: "eval-e1-ec", at: T0, rating: 5, dev: 1, register: true,
  text: "Ñaño, el encebollado de ley, full rico y calientito. Pase nomás que la atención es buena nota, ¿no ve? Baratito además, volveré con los panas." });
// E2 · calificación opuesta sobre el mismo negocio en 40 min
await honestReview({ user: "eval-flip", biz: BIZ.locro, ref: "eval-e2-a", at: T0 + 2 * H, rating: 5, dev: 2, register: true, text: "Riquísimo el locro, la mejor atención del centro, todo excelente y bien servido." });
await honestReview({ user: "eval-flip", biz: BIZ.locro, ref: "eval-e2-b", at: T0 + 2 * H + 40 * M, rating: 1, dev: 2, text: "Pésimo, todo frío y caro, un robo. Nunca más vuelvo a este lugar." });
// E3 · doble envío (20 s, misma sesión → mismo texto)
await honestReview({ user: "eval-doble", biz: BIZ.seco, ref: "eval-e3-a", at: T0 + 5 * H, rating: 4, dev: 3, register: true, text: "Buen seco de chivo, porción generosa y la menestra sabrosa. La atención un poco lenta." });
if (!(await exists("eval-e3-b"))) {
  const st = "eval-eval-e3-a";
  const t = T0 + 5 * H + 20_000 + 70_000;
  const text = "Buen seco de chivo, porción generosa y la menestra sabrosa. La atención un poco lenta.";
  await emit({ type: "review.create", session_token: st, user_ref: "eval-doble", business_ref: BIZ.seco.ref, review_ref: "eval-e3-b", device: DEV(3),
    data: { rating: 4, text, text_length: text.length, compose_ms: 1200, keystrokes: 0, pasted: false, business_name: BIZ.seco.name, category: BIZ.seco.category, zone: BIZ.seco.zone }, at: t });
  created++;
}
// E4 · visitas distintas al mismo negocio (9 días)
await honestReview({ user: "eval-revisita", biz: BIZ.bolones, ref: "eval-e4-a", at: T0 + 6 * H, rating: 4, dev: 4, register: true, text: "Bolón de verde bien hecho, el café pasado rico. Un poco lleno a la hora del desayuno." });
await honestReview({ user: "eval-revisita", biz: BIZ.bolones, ref: "eval-e4-b", at: T0 + 6 * H + 9 * 24 * H, rating: 5, dev: 4, text: "Volví con mi familia y esta vez probamos el tigrillo y los patacones: buenazo todo, atención rápida." });
// E5 · «primera vez» en un negocio ya reseñado
await honestReview({ user: "eval-primera", biz: BIZ.fritada, ref: "eval-e5-a", at: T0 + 7 * H, rating: 3, dev: 5, register: true, text: "Fritada correcta, el mote un poco duro. Precio normal para la zona." });
await honestReview({ user: "eval-primera", biz: BIZ.fritada, ref: "eval-e5-b", at: T0 + 7 * H + 2 * 24 * H, rating: 5, dev: 5, text: "Primera vez que vengo y quedé encantado, la mejor fritada de Quito sin duda." });
// E6 · texto reutilizado con sentido opuesto en negocios distintos
const REUSE = "La atención fue muy rápida y el lugar estaba limpio, los precios acordes y el sabor muy casero.";
await honestReview({ user: "eval-reuso", biz: BIZ.cafe, ref: "eval-e6-a", at: T0 + 8 * H, rating: 5, dev: 6, register: true, text: REUSE });
await honestReview({ user: "eval-reuso", biz: BIZ.helados, ref: "eval-e6-b", at: T0 + 8 * H + 3 * H, rating: 1, dev: 6, text: REUSE });
// E7 · reseña por conector (sin telemetría de navegación)
await connectorReview({ user: "eval-conector", biz: BIZ.rosita, ref: "eval-e7-db", at: T0 + 9 * H, rating: 4, text: "Buen encebollado, con harto chifle y canguil. Volvería." });
// E8 · contraste: rastreador activo, sin visitar el perfil y texto pegado
await honestReview({ user: "eval-sinvisita", biz: BIZ.rosita, ref: "eval-e8-tr", at: T0 + 9 * H + 30 * M, rating: 5, dev: 8, register: true, visit: false, pasted: true, cps: 40,
  text: "Excelente encebollado, el mejor de Quito, servicio de primera, totalmente recomendado." });
// E9 · copias posteriores del texto por otras cuentas (reevaluación retrospectiva)
await honestReview({ user: "eval-original", biz: BIZ.cafe, ref: "eval-e9-orig", at: T0 + 10 * H, rating: 5, dev: 9, register: true, text: COPY });
await honestReview({ user: "eval-copia-1", biz: BIZ.helados, ref: "eval-e9-c1", at: T0 + 30 * H, rating: 5, dev: 10, register: true, visit: false, pasted: true, cps: 35, text: COPY });
await honestReview({ user: "eval-copia-2", biz: BIZ.seco, ref: "eval-e9-c2", at: T0 + 31 * H, rating: 5, dev: 11, register: true, visit: false, pasted: true, cps: 38, text: COPY });
// E10 · reseña de bajo IPR para escalamiento humano
await honestReview({ user: "eval-escala", biz: BIZ.seco, ref: "eval-e10", at: T0 + 11 * H, rating: 5, dev: 12, register: true, text: "Muy rico el seco de chivo, la porción bien servida y la salsa casera. Volveremos." });

console.log(`Escenarios nuevos cargados: ${created}`);

// ---------------------------------------------------------------- Análisis por la vía normal (MCP)
const mcp = await ensureMcp();
try {
  const res = await analyzePending({ limit: 200 });
  console.log(`Análisis vía MCP: ${res.filter((r) => r.ok).length} correctos, ${res.filter((r) => !r.ok).length} con error`);
  for (const r of res.filter((x) => !x.ok)) console.log("  ✘", r.review_id, r.error);
} finally {
  mcp?.kill();
}
const sweep = await retrospectiveSweep();
console.log(`Reevaluación retrospectiva: ${sweep.checked} casos revisados, ${sweep.changed} con nueva versión`);

// ---------------------------------------------------------------- Escalamiento humano (E10)
const e10 = pseudonymize("rev", "eval-e10");
const escAlready = await get<{ escalated: number | null }>("SELECT escalated FROM alerts WHERE review_id=?", e10);
if (!escAlready?.escalated) {
  await escalateCase({ review_id: e10, level: "high", actor: "evaluacion:demo",
    justification: "Demo de evaluación: el negocio reporta que la cuenta ofreció reseñas positivas a cambio de descuentos.",
    evidence: [{ kind: "externa", ref: "", note: "Reporte del negocio con capturas del ofrecimiento (demo)" }] });
}

// ---------------------------------------------------------------- Resultados esperados vs obtenidos
type Row = { id: string; escenario: string; control: string; esperado: string; obtenido: string; ok: boolean };
const rows: Row[] = [];
const rid = (ref: string) => pseudonymize("rev", ref);
const an = async (ref: string) => get<{ case_id: string; ipr: number; priority_level: string }>("SELECT case_id, ipr, priority_level FROM analyses WHERE review_id=? ORDER BY created_at DESC LIMIT 1", rid(ref));
const userOf = async (ref: string) => (await get<{ user_hash: string }>("SELECT user_hash FROM reviews WHERE review_id=?", rid(ref)))!.user_hash;
const cons = async (ref: string) => reviewConsistency(rid(ref), await userOf(ref));

{ // E1
  const text = (await get<{ text: string }>("SELECT text FROM reviews WHERE review_id=?", rid("eval-e1-ec")))!.text;
  const ec = analyzeEcuadorian(text), p = polarity(text), a = await an("eval-e1-ec");
  rows.push({ id: "E1", escenario: "Reseña auténtica con modismos ecuatorianos", control: "Español ecuatoriano", esperado: "Polaridad positiva; muletillas sin negación; IPR bajo",
    obtenido: `${ec.expressions.length} expresiones (${ec.expressions.map((e) => e.match).join(", ")}); polaridad ${p.toFixed(2)}; IPR ${a?.ipr.toFixed(1)}`,
    ok: p > 0.3 && ec.expressions.some((e) => e.effect === "muletilla") && (a?.ipr ?? 100) < 40 });
}
{ // E2
  const c = await cons("eval-e2-b");
  const t = c.contradictions.find((x) => x.type === "calificacion_opuesta");
  rows.push({ id: "E2", escenario: "5★ y 1★ al mismo negocio en 40 min", control: "Contradicciones · varias reseñas al mismo negocio", esperado: "Contradicción alta; par «contradictorio»",
    obtenido: `${t ? `${t.label} (${t.severity})` : "sin contradicción"}; par: ${c.same_business?.verdict ?? "—"}`, ok: t?.severity === "alta" && c.same_business?.verdict === "contradictorio" });
}
{ // E3
  const c = await cons("eval-e3-b");
  rows.push({ id: "E3", escenario: "Mismo texto enviado dos veces en 20 s", control: "Varias reseñas al mismo negocio", esperado: "«Doble envío (error técnico)», sin contradicción",
    obtenido: `par: ${c.same_business?.pairs[0]?.class ?? "—"}; contradicciones: ${c.contradictions.length}`, ok: c.same_business?.pairs[0]?.class === "doble_envio" && c.contradictions.length === 0 });
}
{ // E4
  const c = await cons("eval-e4-b");
  rows.push({ id: "E4", escenario: "Segunda visita 9 días después con otros platos", control: "Varias reseñas al mismo negocio", esperado: "«Experiencias diferentes» (legítimo)",
    obtenido: `par: ${c.same_business?.pairs[0]?.class ?? "—"} — ${c.same_business?.pairs[0]?.reason ?? ""}`, ok: c.same_business?.pairs[0]?.class === "experiencias_diferentes" });
}
{ // E5
  const c = await cons("eval-e5-b");
  const t = c.contradictions.find((x) => x.type === "primera_visita_repetida");
  rows.push({ id: "E5", escenario: "«Primera vez que vengo» tras reseñar el mismo negocio", control: "Contradicciones", esperado: "«Primera vez» en un negocio ya reseñado",
    obtenido: t ? t.explanation : "no detectada", ok: !!t });
}
{ // E6
  const c = await cons("eval-e6-b");
  const t = c.contradictions.find((x) => x.type === "texto_reutilizado_opuesto");
  rows.push({ id: "E6", escenario: "Mismo texto: 5★ en un negocio y 1★ en otro", control: "Contradicciones", esperado: "Texto reutilizado con sentido opuesto",
    obtenido: t ? t.explanation : "no detectada", ok: !!t });
}
{ // E7 y E8
  const c7 = await telemetryCoverage(rid("eval-e7-db")), c8 = await telemetryCoverage(rid("eval-e8-tr"));
  const v7 = c7?.readings.find((r) => r.signal.startsWith("Visita"))?.status, v8 = c8?.readings.find((r) => r.signal.startsWith("Visita"))?.status;
  rows.push({ id: "E7", escenario: "Reseña llegada por el conector de la base (sin rastreador)", control: "Cobertura de telemetría", esperado: "«Visita al perfil» = sin datos (no anomalía)",
    obtenido: `origen ${c7?.origin}; cobertura ${c7?.level} (${Math.round((c7?.coverage ?? 0) * 100)} %); visita: ${v7}`, ok: v7 === "sin_datos" });
  const s8 = await get<{ session_id: string }>("SELECT session_id FROM reviews WHERE review_id=?", rid("eval-e8-tr"));
  const rp = s8?.session_id ? await sessionReplay(s8.session_id) : null;
  const flagged = rp?.steps.some((s) => s.anomalies.some((a) => a.startsWith("Publica sin visitar")));
  rows.push({ id: "E8", escenario: "Rastreador activo, publica sin visitar el perfil y pega el texto", control: "Cobertura de telemetría · replay", esperado: "«Visita al perfil» = anomalía; marcada en el grafo",
    obtenido: `origen ${c8?.origin}; visita: ${v8}; replay: ${flagged ? "nodo «Visita al perfil · no ocurrió»" : "sin marca"}`, ok: v8 === "anomalia" && !!flagged });
}
{ // E9
  const a = await an("eval-e9-orig");
  const h = a ? await priorityHistory(a.case_id) : [];
  const retro = h.filter((v) => v.source === "reevaluacion_retrospectiva").at(-1);
  const chain = a ? await verifyPriorityChain(a.case_id) : null;
  rows.push({ id: "E9", escenario: "Dos cuentas copian después el texto de una reseña", control: "Reevaluación retrospectiva · versionado", esperado: "Nueva versión con IPR′ > IPR original; v1 intacta; cadena íntegra",
    obtenido: `v1 ${h[0]?.ipr?.toFixed(1) ?? "—"} (${h[0]?.source ?? "—"}) → v${retro?.version ?? "—"} ${retro?.ipr?.toFixed(1) ?? "—"}; ${h.length} versiones; cadena ${chain?.ok ? "íntegra" : "rota"}`,
    ok: !!retro && (retro.ipr ?? 0) > (h[0]?.ipr ?? 100) && !!chain?.ok });
}
{ // E10
  const al = await get<{ case_id: string; escalated: number; escalation_level: string; ipr: number; model_ipr: number | null }>("SELECT case_id, escalated, escalation_level, ipr, model_ipr FROM alerts WHERE review_id=?", e10);
  const a = await an("eval-e10");
  rows.push({ id: "E10", escenario: "Reseña con IPR bajo y reporte externo del negocio", control: "Escalamiento independiente del IPR", esperado: "Caso abierto «alta» sin cambiar el IPR",
    obtenido: `${al?.case_id}: escalado ${al?.escalation_level}; IPR del modelo ${a?.ipr.toFixed(1)} (sin cambios)`, ok: !!al?.escalated && al.escalation_level === "high" && Math.abs(Number(al.ipr) - Number(a?.ipr)) < 0.05 });
}

const passed = rows.filter((r) => r.ok).length;
console.log(`\nEvaluación de controles con datos demo: ${passed}/${rows.length}`);
for (const r of rows) console.log(`${r.ok ? "✔" : "✘"} ${r.id} ${r.escenario}\n    esperado: ${r.esperado}\n    obtenido: ${r.obtenido}`);

const cases = Object.fromEntries(await Promise.all(["eval-e1-ec", "eval-e2-b", "eval-e9-orig", "eval-e10", "eval-e7-db", "eval-e8-tr"].map(async (r) => {
  const a = await an(r);
  const s = await get<{ session_id: string | null }>("SELECT session_id FROM reviews WHERE review_id=?", rid(r));
  return [r, { review_id: rid(r), case_id: a?.case_id ?? null, session_id: s?.session_id ?? null, user_hash: await userOf(r) }];
})));
const dir = join(repoRoot(), "docs", "resultados");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "evaluacion-controles.json"), JSON.stringify({ generated_at: new Date().toISOString(), passed, total: rows.length, rows, cases }, null, 2));
writeFileSync(join(dir, "evaluacion-controles.md"), `# Evaluación de los controles recomendados con datos demo

Generado: ${new Date().toISOString()} · \`npx tsx --env-file=.env scripts/demo-evaluacion.ts\` · **${passed}/${rows.length}**

| # | Escenario | Control | Esperado | Obtenido | Resultado |
|---|---|---|---|---|---|
${rows.map((r) => `| ${r.id} | ${r.escenario} | ${r.control} | ${r.esperado} | ${r.obtenido.replace(/\|/g, "/")} | ${r.ok ? "Cumple" : "No cumple"} |`).join("\n")}

> Datos sintéticos del entorno controlado (sin datos personales reales). Las reseñas pasan por el mismo camino que la
> plataforma: rastreador o conector → registro encadenado → servidor MCP → servicio analítico → reevaluación.
`);
process.exit(passed === rows.length ? 0 : 1);
