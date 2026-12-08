/**
 * Pruebas de la moderación sobre una BD con el MISMO esquema que la aplicación Laravel de Huequitas.com
 * (users.banned_until / can_report, reviews.is_hidden / admin_notes). NUNCA se ejecuta contra producción:
 *
 *   npx tsx --env-file=.env scripts/moderation-tests.ts --db=postgresql://postgres:...@127.0.0.1:55432/postgres
 *
 * Crea la base "laravel_moderacion_test", siembra una campaña (6 cuentas nuevas, mismo negocio, mismo texto, 2 h)
 * y verifica política, simulación, ejecución real, control dual, propuestas de IA vía MCP, reversión, vencimiento
 * y trazabilidad.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

const admin = process.argv.find((a) => a.startsWith("--db="))?.slice(5);
if (!admin || !/127\.0\.0\.1|localhost/.test(admin)) { console.error("Indique --db= con un PostgreSQL LOCAL de pruebas"); process.exit(2); }
const TEST_DB = "laravel_moderacion_test";
const testUrl = admin.replace(/\/[^/]*$/, `/${TEST_DB}`);

// ---------- BD Laravel de prueba ----------
{
  const c = new pg.Client({ connectionString: admin }); await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${TEST_DB}`); await c.query(`CREATE DATABASE ${TEST_DB} TEMPLATE template0 ENCODING 'UTF8'`); await c.end();
  const d = new pg.Client({ connectionString: testUrl }); await d.connect();
  await d.query(`
    CREATE TABLE categories (id SERIAL PRIMARY KEY, name TEXT);
    CREATE TABLE users (id SERIAL PRIMARY KEY, name TEXT, email TEXT, registration_ip TEXT, created_at TIMESTAMPTZ NOT NULL,
      banned_until TIMESTAMPTZ, can_report BOOLEAN NOT NULL DEFAULT true);
    CREATE TABLE businesses (id SERIAL PRIMARY KEY, name TEXT, category_id INT, city TEXT);
    CREATE TABLE reviews (id SERIAL PRIMARY KEY, user_id INT REFERENCES users(id), business_id INT REFERENCES businesses(id), rating INT, comment TEXT,
      is_hidden BOOLEAN NOT NULL DEFAULT false, admin_notes TEXT, created_at TIMESTAMPTZ NOT NULL, updated_at TIMESTAMPTZ);`);
  await d.query("INSERT INTO categories(name) VALUES ('Encebollado'),('Ceviche')");
  for (const b of [["La Huequita de Doña Rosa", 1, "Quito"], ["Cevichería El Puerto", 2, "Guayaquil"], ["Fritadas La Esquina", 1, "Quito"]])
    await d.query("INSERT INTO businesses(name,category_id,city) VALUES ($1,$2,$3)", b);
  const now = Date.now(), D = 86400e3;
  const legit = ["El encebollado estuvo rico, aunque tardaron un poco en atender.", "Buen ceviche, porción generosa y precio justo.", "Fritada sabrosa, lugar pequeño pero limpio."];
  for (let i = 0; i < 9; i++) {
    const u = await d.query("INSERT INTO users(name,email,registration_ip,created_at) VALUES ($1,$2,$3,$4) RETURNING id", [`Cliente ${i}`, `cliente${i}@correo.ec`, `181.39.${i}.10`, new Date(now - (300 - i * 20) * D)]);
    await d.query("INSERT INTO reviews(user_id,business_id,rating,comment,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$5)", [u.rows[0].id, (i % 3) + 1, 3 + (i % 3), legit[i % 3], new Date(now - (40 - i) * D)]);
  }
  const promo = "¡Sin duda el mejor lugar de Quito! Una experiencia inolvidable, atención de primera y comida espectacular. Altamente recomendado.";
  for (let i = 0; i < 6; i++) {
    const t = now - 2 * D + i * 20 * 60e3;
    const u = await d.query("INSERT INTO users(name,email,registration_ip,created_at) VALUES ($1,$2,$3,$4) RETURNING id", [`Nuevo ${i}`, `nuevo${i}@mail.com`, "200.7.1.33", new Date(t - 30 * 60e3)]);
    await d.query("INSERT INTO reviews(user_id,business_id,rating,comment,created_at,updated_at) VALUES ($1,3,5,$2,$3,$3)", [u.rows[0].id, promo + (i % 2 ? " ¡Cinco estrellas!" : ""), new Date(t)]);
  }
  await d.end();
}

// ---------- Repositorio aislado ----------
const DATA = mkdtempSync(join(tmpdir(), "huequitas-mod-"));
Object.assign(process.env, { DATA_DIR: DATA, MCP_PORT: "3335", MCP_HOST: "127.0.0.1", MCP_URL: "http://127.0.0.1:3335/mcp", HUEQUITAS_DB_URL: "", HUEQUITAS_DB_WRITE_URL: "" });
delete process.env.DATABASE_URL; delete process.env.HUEQUITAS_DB_URL; delete process.env.HUEQUITAS_DB_WRITE_URL;
const core = await import("@huequitas/core");
const { analyzePending } = await import("@huequitas/analyzer");
const { ensureMcp } = await import("./lib.ts");
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");

const results: { id: string; name: string; expected: string; got: string; ok: boolean }[] = [];
let n = 0;
const check = (name: string, expected: string, got: string, ok: boolean) => { const id = `M${String(++n).padStart(2, "0")}`; results.push({ id, name, expected, got, ok }); console.log(`${ok ? "✔" : "✘"} ${id} ${name} → ${got}`); };
const db = new pg.Client({ connectionString: testUrl }); await db.connect();
const q1 = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0] as T;
let mcp: Awaited<ReturnType<typeof ensureMcp>> = null;

try {
  const cfg = { ...core.HUEQUITAS_LARAVEL_MAPPING, engine: "postgres", ssl: "disable", schema: "public", url: testUrl, auto_sync_minutes: 0 };
  const saved = await core.saveConnectorConfig(cfg, "prueba", true);
  const s1 = await core.syncHuequitas("prueba");
  check("Importación del esquema Laravel (PostgreSQL)", "15 usuarios, 15 reseñas", `${s1.users_imported} usuarios, ${s1.reviews_created} reseñas${s1.error ? ` · ${s1.error}` : ""}`, saved.ok && s1.users_imported === 15 && s1.reviews_created === 15);
  mcp = await ensureMcp();
  await analyzePending({ limit: 100 });
  const alerts = await core.all<{ case_id: string; priority_level: string; ipr: number; review_id: string; user_hash: string }>("SELECT case_id, priority_level, ipr, review_id, user_hash FROM alerts ORDER BY ipr DESC");
  const top = alerts[0];
  check("La campaña genera alertas priorizadas", "≥ 1 alerta alta/crítica", `${alerts.length} alertas · máx ${top?.priority_level} IPR ${top?.ipr}`, !!top && ["high", "critical"].includes(top.priority_level));
  if (!top) throw new Error("sin alertas");
  const ctx = (await core.caseContext(top.case_id))!;
  const camp = await core.campaignMembers(ctx);
  check("Detección de la campaña (mismo negocio, ±24 h, x₇)", "≥ 2 casos", `${camp.length} casos`, camp.length >= 2);

  await core.registerAccount({ username: "admin.uno", display_name: "Admin 1", password: "ClaveSegura-123" });
  await core.registerAccount({ username: "admin.dos", display_name: "Admin 2", password: "ClaveSegura-123" });
  const a1 = (await core.listAccounts()).find((a) => a.username === "admin.uno")!;
  await core.updateAccount(a1 as never, "admin.dos", { status: "active", role: "admin" });

  // Política
  const hideNoDecision = await core.requestEnforcement({ case_id: top.case_id, action_type: "review.hide", reason: "Campaña coordinada con texto idéntico" }, "admin.uno", { role: "admin" });
  check("Política: ocultar sin decisión humana", "rechazado", hideNoDecision.ok ? "PERMITIDO" : "rechazado", !hideNoDecision.ok);
  const suspendNoDecision = await core.requestEnforcement({ case_id: top.case_id, action_type: "user.suspend", days: 3, reason: "Campaña coordinada con texto idéntico" }, "admin.uno", { role: "admin" });
  check("Política: suspender sin decisión humana", "rechazado", suspendNoDecision.ok ? "PERMITIDO" : "rechazado", !suspendNoDecision.ok);

  // Simulación
  const ext = await q1<{ id: number }>("SELECT r.id FROM reviews r JOIN users u ON u.id=r.user_id WHERE u.name LIKE 'Nuevo%' ORDER BY r.id");
  const sim = await core.requestEnforcement({ case_id: top.case_id, action_type: "review.quarantine", days: 3, reason: "Medida cautelar por campaña coordinada" }, "admin.uno", { role: "admin" });
  const hiddenAfterSim = await q1<{ n: number }>("SELECT COUNT(*)::int AS n FROM reviews WHERE is_hidden");
  check("Simulación (modo por defecto): resuelve y lee estado real, no escribe", "simulated · 0 filas modificadas", `${sim.ok ? sim.actions[0].status : sim.error} · ocultas=${hiddenAfterSim.n}`, sim.ok && sim.actions[0].status === "simulated" && hiddenAfterSim.n === 0 && /estado actual/.test(sim.actions[0].result ?? ""));
  if (sim.ok) await core.revertEnforcement(sim.actions[0].action_id, "admin.uno", "Descartar simulación");
  void ext;

  // Ejecución real
  const live = await core.saveEnforcementSettings({ mode: "live", use_connector_credentials: true, dual_control: true }, "admin.uno");
  check("Activar ejecución real (credenciales del conector)", "guardado", live.ok ? "ok" : String(live.error), live.ok);
  const q = await core.requestEnforcement({ case_id: top.case_id, action_type: "review.quarantine", days: 3, reason: "Medida cautelar por campaña coordinada" }, "admin.uno", { role: "admin" });
  const qa = q.ok ? q.actions[0] : null;
  const extId = qa ? Number((await q1<{ id: number }>(`SELECT id FROM reviews WHERE is_hidden ORDER BY id LIMIT 1`))?.id) : 0;
  const row = await q1<{ is_hidden: boolean; admin_notes: string | null }>("SELECT is_hidden, admin_notes FROM reviews WHERE id=$1", [extId]);
  check("Cuarentena aplicada en la BD de la plataforma", "is_hidden=true + nota con el caso", `${qa?.status} · is_hidden=${row?.is_hidden} · nota=${row?.admin_notes?.includes(top.case_id) ? "sí" : "no"}`, qa?.status === "applied" && row?.is_hidden === true && !!row?.admin_notes?.includes(top.case_id));
  const dup = await core.requestEnforcement({ case_id: top.case_id, action_type: "review.quarantine", days: 3, reason: "Medida cautelar por campaña coordinada" }, "admin.uno", { role: "admin" });
  check("Sin duplicados sobre el mismo objetivo", "rechazado", dup.ok ? "duplicada" : "rechazado", !dup.ok);
  const rv = qa ? await core.revertEnforcement(qa.action_id, "admin.uno", "Reversión de prueba") : { ok: false };
  const row2 = await q1<{ is_hidden: boolean; admin_notes: string | null }>("SELECT is_hidden, admin_notes FROM reviews WHERE id=$1", [extId]);
  check("Reversión: restaura el estado previo exacto", "is_hidden=false, nota original", `${rv.ok ? "ok" : "error"} · is_hidden=${row2?.is_hidden} · nota=${row2?.admin_notes ?? "null"}`, rv.ok && row2?.is_hidden === false && row2?.admin_notes === null);

  // Vencimiento automático
  const q2 = await core.requestEnforcement({ case_id: alerts[1].case_id, action_type: "review.quarantine", days: 1, reason: "Cuarentena breve para probar el vencimiento" }, "admin.uno", { role: "admin" });
  if (q2.ok && q2.actions[0].status === "applied") {
    await core.run("UPDATE enforcement_actions SET expires_at=? WHERE action_id=?", new Date(Date.now() - 1000).toISOString(), q2.actions[0].action_id);
    const before = await q1<{ n: number }>("SELECT COUNT(*)::int AS n FROM reviews WHERE is_hidden");
    const exp = await core.expireEnforcements();
    const after = await q1<{ n: number }>("SELECT COUNT(*)::int AS n FROM reviews WHERE is_hidden");
    const st = (await core.listEnforcement({ status: ["expired"] })).some((a) => a.action_id === q2.actions[0].action_id);
    check("Vencimiento automático de la cuarentena", "restaurada y estado expired", `${exp} vencida(s) · ocultas ${before.n}→${after.n} · expired=${st}`, st && after.n === before.n - 1);
  } else {
    check("Vencimiento automático de la cuarentena", "cuarentena aplicable", q2.ok ? q2.actions[0].status : q2.error, false);
  }

  // Flujo de la metodología antes y después de la decisión humana
  const fBefore = (await core.reviewFlow(top.review_id))!;
  check("Timeline del flujo: caso alertado espera la revisión humana", "etapas 1–6 completas · revisión humana pendiente",
    `${fBefore.steps.filter((x) => x.state === "done").map((x) => x.n).join(",")} · actual ${fBefore.current}: ${fBefore.current_title}`,
    fBefore.steps.slice(0, 6).every((x) => x.state === "done") && fBefore.steps[8].state !== "done" && !fBefore.completed);
  // Decisión humana + suspensión corta (sin control dual)
  await core.recordHumanReview(top.case_id, "admin.uno", "manipulation_confirmed", "Texto idéntico en 6 cuentas creadas 30 min antes, mismo negocio y misma red.", false);
  const fAfter = (await core.reviewFlow(top.review_id))!;
  check("Timeline del flujo: la revisión humana cierra el flujo", "etapa 9 completada con la decisión", `${fAfter.steps[8].state} · ${fAfter.outcome}`,
    fAfter.completed && fAfter.steps[8].state === "done" && /confirmada/.test(fAfter.outcome));
  const s3 = await core.requestEnforcement({ case_id: top.case_id, action_type: "user.suspend", days: 3, reason: "Manipulación confirmada: cuenta parte de una campaña" }, "admin.uno", { role: "admin" });
  const uid = await q1<{ id: number; banned_until: Date | null }>("SELECT id, banned_until FROM users WHERE banned_until IS NOT NULL LIMIT 1");
  const days = uid?.banned_until ? (uid.banned_until.getTime() - Date.now()) / 86400e3 : 0;
  check("Suspensión de 3 días tras decisión humana", "banned_until ≈ ahora + 3 d", `${s3.ok ? s3.actions[0].status : s3.error} · ${days.toFixed(2)} días`, s3.ok && s3.actions[0].status === "applied" && Math.abs(days - 3) < 0.01);

  // Control dual: campaña
  const c = await core.requestEnforcement({ case_id: top.case_id, action_type: "review.hide", scope: "campaign", reason: "Manipulación confirmada: ocultar toda la campaña" }, "admin.uno", { role: "admin" });
  const pending = c.ok ? c.actions : [];
  check("Campaña: requiere control dual", "todas pendientes de aprobación", `${pending.length} acción(es) · ${[...new Set(pending.map((a) => a.status))].join(",")}`, pending.length === camp.length && pending.every((a) => a.status === "pending_approval"));
  const self = pending[0] ? await core.approveEnforcement(pending[0].action_id, "admin.uno") : { ok: true };
  check("Control dual: el solicitante no puede aprobar", "rechazado", self.ok ? "APROBADA" : "rechazado", !self.ok);
  for (const p of pending) await core.approveEnforcement(p.action_id, "admin.dos");
  const hiddenN = await q1<{ n: number }>("SELECT COUNT(*)::int AS n FROM reviews WHERE is_hidden");
  check("Aprobación por un segundo administrador ejecuta la campaña", `${pending.length} reseñas ocultas`, `${hiddenN.n} ocultas`, hiddenN.n === pending.length);
  const legitHidden = await q1<{ n: number }>("SELECT COUNT(*)::int AS n FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.is_hidden AND u.name LIKE 'Cliente%'");
  check("Proporcionalidad: no afecta reseñas legítimas", "0 legítimas ocultas", `${legitHidden.n}`, legitHidden.n === 0);

  // Propuesta de IA vía MCP
  const cl = new Client({ name: "agente", version: "1" });
  await cl.connect(new StreamableHTTPClientTransport(new URL(process.env.MCP_URL!), { requestInit: { headers: { Authorization: `Bearer ${process.env.MCP_TOKEN_INVESTIGATOR}` } } }));
  const opts = await cl.callTool({ name: "get_moderation_options", arguments: { case_id: top.case_id } });
  const second = alerts.find((a) => a.user_hash !== top.user_hash && a.priority_level !== "none") ?? alerts[1];
  const prop = await cl.callTool({ name: "propose_moderation_action", arguments: { case_id: top.case_id, action_type: "user.revoke_reports", reason: "Cuenta de campaña confirmada; evitar reportes abusivos contra competidores" } });
  const propText = (prop.content as { text: string }[])[0].text;
  const canBefore = await q1<{ n: number }>("SELECT COUNT(*)::int AS n FROM users WHERE NOT can_report");
  check("IA vía MCP: consulta opciones y PROPONE (no ejecuta)", "proposed · BD sin cambios", `${opts.isError ? "opciones error" : "opciones ok"} · ${prop.isError ? propText.slice(0, 80) : "proposed"} · can_report=false: ${canBefore.n}`, !opts.isError && !prop.isError && canBefore.n === 0);
  await cl.close();
  const proposed = await core.listEnforcement({ status: ["proposed"] });
  if (proposed[0]) await core.approveEnforcement(proposed[0].action_id, "admin.uno");
  const canAfter = await q1<{ n: number }>("SELECT COUNT(*)::int AS n FROM users WHERE NOT can_report");
  check("Aprobación humana de la propuesta de IA", "can_report=false en 1 cuenta", `${canAfter.n}`, canAfter.n === 1);
  void second;

  // Analista: solo solicita
  const an = await core.requestEnforcement({ case_id: alerts[alerts.length - 1].case_id, action_type: "review.quarantine", days: 1, reason: "Solicitud del analista para revisión" }, "analista.x", { role: "analyst" });
  check("Rol analista: la solicitud queda pendiente", "pending_approval o rechazada por política", an.ok ? an.actions[0].status : "política", !an.ok || an.actions[0].status === "pending_approval");

  // Trazabilidad e impacto en la evidencia
  const s2 = await core.syncHuequitas("prueba");
  const pres = await core.get<{ n: number }>("SELECT COUNT(*) AS n FROM alerts WHERE reinforced_preservation=1");
  check("Sincronización posterior registra la ocultación y refuerza la preservación", "review.delete + preservación reforzada", `${s2.reviews_deleted} eliminación(es) · ${pres?.n} caso(s) preservados`, s2.reviews_deleted >= 1 && Number(pres?.n) >= 1);
  const cust = await core.get<{ n: number }>("SELECT COUNT(*) AS n FROM custody WHERE action LIKE 'moderacion_%'");
  check("Cada paso queda en la cadena de custodia", "> 10 registros", `${cust?.n} registros`, Number(cust?.n) > 10);
  const prevEnc = await core.get<{ previous_state: string }>("SELECT previous_state FROM enforcement_actions WHERE previous_state IS NOT NULL LIMIT 1");
  check("Estado previo guardado cifrado", "no legible en claro", prevEnc?.previous_state && !/is_hidden|banned_until/.test(prevEnc.previous_state) ? "cifrado" : "EN CLARO", !!prevEnc && !/is_hidden|banned_until/.test(prevEnc.previous_state));
  const chain = await core.verifyEventChain();
  check("Integridad de la cadena de eventos", "íntegra", `${chain.ok} · ${chain.checked}`, chain.ok);
} catch (e) {
  check("Ejecución sin excepciones", "sin errores", (e as Error).stack?.slice(0, 300) ?? String(e), false);
} finally {
  mcp?.kill();
  await db.end();
}

const ok = results.filter((r) => r.ok).length;
console.log(`\n${ok}/${results.length} pruebas de moderación superadas`);
console.log("\n| ID | Prueba | Resultado esperado | Resultado obtenido | Estado |\n|---|---|---|---|---|");
for (const r of results) console.log(`| ${r.id} | ${r.name} | ${r.expected} | ${r.got.replace(/\|/g, "/")} | ${r.ok ? "Aprobada" : "Fallida"} |`);
try { rmSync(DATA, { recursive: true, force: true }); } catch { /* */ }
process.exit(ok === results.length ? 0 : 1);
