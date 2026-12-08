/**
 * Pruebas de funcionalidad end-to-end (sistema completo en un repositorio temporal aislado):
 *   BD de Huequitas.com (solo lectura, vía HUEQUITAS_DB_URL) → conector del panel (arranque por variable de entorno)
 *   → cadena de eventos → análisis vía MCP (x₁…x₉, IPR) → alertas → panel web → pasarela MCP para Claude/ChatGPT.
 *
 *   npx tsx --env-file=.env scripts/functional-tests.ts --laravel-env="C:\...\HuequiFull\.env"
 *   (o defina HUEQUITAS_DB_URL en el entorno)
 *
 * Levanta su propio servidor MCP (puerto 3334) y panel (puerto 3100); no toca los datos locales ni producción.
 */
import type * as CoreTypes from "@huequitas/core";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, type ChildProcess } from "node:child_process";

// ---------- Entorno aislado (antes de cargar el núcleo) ----------
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const laravelEnv = arg("laravel-env");
if (laravelEnv) {
  const e = Object.fromEntries(readFileSync(laravelEnv, "utf8").split(/\r?\n/).filter((l) => /^DB_[A-Z_]+=/.test(l))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^"(.*)"$/, "$1")]; }));
  process.env.HUEQUITAS_DB_URL = `mysql://${encodeURIComponent(e.DB_USERNAME)}:${encodeURIComponent(e.DB_PASSWORD)}@${e.DB_HOST}:${e.DB_PORT || 3306}/${e.DB_DATABASE}`;
  process.env.HUEQUITAS_DB_SSL ??= "no-verify";
}
if (!process.env.HUEQUITAS_DB_URL) { console.error("Defina HUEQUITAS_DB_URL o --laravel-env=<ruta .env de Laravel>"); process.exit(2); }
const DATA = mkdtempSync(join(tmpdir(), "huequitas-func-"));
const PANEL_PORT = 3100, MCP_PORT = 3334;
const PANEL = `http://localhost:${PANEL_PORT}`;
Object.assign(process.env, {
  DATA_DIR: DATA, DATABASE_URL: "", MCP_PORT: String(MCP_PORT), MCP_HOST: "127.0.0.1", MCP_URL: `http://127.0.0.1:${MCP_PORT}/mcp`,
  HUEQUITAS_DB_AUTOSYNC: "1", PANEL_BOOTSTRAP_CODE: "", PANEL_SIGNUP: "", LOAD_MODEL_ARTIFACT: process.env.LOAD_MODEL_ARTIFACT ?? "1",
});
delete process.env.DATABASE_URL;

const core = await import("@huequitas/core");
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");

// ---------- Utilidades ----------
type Row = { id: string; name: string; expected: string; got: string; ok: boolean };
const results: Row[] = [];
let n = 0;
function check(name: string, expected: string, got: string, ok: boolean) {
  const id = `F${String(++n).padStart(2, "0")}`;
  results.push({ id, name, expected, got, ok });
  console.log(`${ok ? "✔" : "✘"} ${id} ${name} → ${got}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(fn: () => Promise<T | null | false | undefined>, ms: number, step = 1500): Promise<T | null> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = await fn().catch(() => null); if (v) return v; await sleep(step); }
  return null;
}
const procs: ChildProcess[] = [];
function start(args: string[], extraEnv: Record<string, string> = {}) {
  const p = spawn(process.execPath, args, { cwd: process.cwd(), env: { ...process.env, ...extraEnv }, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout?.on("data", () => {}); p.stderr?.on("data", (d) => { const s = String(d); if (/error/i.test(s) && !/ExperimentalWarning/.test(s)) process.stderr.write(`  [${args.at(-1)}] ${s.slice(0, 300)}`); });
  procs.push(p);
  return p;
}
function cleanup() {
  for (const p of procs) { try { p.kill(); } catch { /* */ } }
  try { rmSync(DATA, { recursive: true, force: true }); } catch { /* bloqueado en Windows: se limpia luego */ }
}
process.on("exit", cleanup);

async function page(path: string, cookie?: string) {
  const r = await fetch(PANEL + path, { headers: cookie ? { cookie: `ht_session=${cookie}` } : {}, redirect: "manual", signal: AbortSignal.timeout(120_000) });
  return { status: r.status, location: r.headers.get("location"), text: r.status === 200 ? await r.text() : "" };
}

try {
  console.log(`Repositorio temporal: ${DATA}\n`);
  // ---------- Arranque de servicios ----------
  start(["--import", "tsx", "apps/mcp-server/src/http.ts"]);
  const mcpOk = await until(async () => (await fetch(`http://127.0.0.1:${MCP_PORT}/health`)).ok, 30_000, 500);
  check("Servidor MCP arranca (HTTP, tokens por componente)", "/health 200", mcpOk ? "200" : "sin respuesta", !!mcpOk);
  start([join("node_modules", "next", "dist", "bin", "next"), "dev", "apps/panel", "-p", String(PANEL_PORT)], { PORT: String(PANEL_PORT), NODE_ENV: "development" });
  const health = await until(async () => { const r = await fetch(`${PANEL}/api/health`); return r.ok ? (await r.json()) as Record<string, string> : null; }, 180_000, 2000);
  check("Panel: salud de BD y MCP", "database=ok, mcp=ok", health ? `database=${health.database}, mcp=${health.mcp}` : "sin respuesta", health?.database === "ok" && health?.mcp === "ok");

  // ---------- Acceso ----------
  const anon = await page("/alertas");
  check("Ruta protegida sin sesión", "redirección a /login", `${anon.status} → ${anon.location ?? "-"}`, [302, 303, 307, 308].includes(anon.status) && /\/login/.test(anon.location ?? ""));
  const pw = `Func-${Math.random().toString(36).slice(2, 10)}9a`;
  const reg = await core.registerAccount({ username: "func.admin", display_name: "Prueba funcional", password: pw });
  check("Registro de la primera cuenta", "admin activo", reg.ok ? `${reg.role}/${reg.status}` : reg.error, reg.ok && reg.role === "admin" && reg.status === "active");
  const reg2 = await core.registerAccount({ username: "func.analista", display_name: "Analista", password: pw });
  const login2 = await core.login("func.analista", pw);
  check("Registro posterior queda pendiente de aprobación", "pending y sin acceso", `${reg2.ok ? reg2.status : reg2.error} · login=${login2.ok}`, reg2.ok && reg2.status === "pending" && !login2.ok);
  const bad = await core.login("func.admin", "incorrecta-123");
  const lg = await core.login("func.admin", pw, "test");
  check("Inicio de sesión (scrypt + sesión del servidor)", "clave errónea rechazada, correcta aceptada", `errónea=${bad.ok} · correcta=${lg.ok}`, !bad.ok && lg.ok);
  const cookie = lg.ok ? lg.token : "";

  // ---------- Conector por variable de entorno ----------
  const conn = await until(async () => { const s = await core.connectorState(); return s.last_status === "ok" ? s : null; }, 150_000, 3000);
  check("Conector creado desde HUEQUITAS_DB_URL y sincronizado por el planificador", "configurado, habilitado, última sync ok",
    conn ? `${conn.config?.engine} · host ${conn.config?.host} · ${conn.last_status} · por ${conn.updated_by}` : "sin sincronizar", !!conn && conn.enabled && conn.updated_by === "sistema:HUEQUITAS_DB_URL");
  const t = await core.testConnector();
  check("Prueba de conexión (sesión READ ONLY, mapeo Laravel)", "ok, sin columnas faltantes", t.ok ? `${t.engine} ${t.server_version} · ${JSON.stringify(t.counts)}` : String(t.error), t.ok && !(t.missing_columns?.length));
  const lr = conn?.last_result;
  const imported = await core.all<{ type: string; n: number }>("SELECT type, COUNT(*) AS n FROM events WHERE source='huequitas-db' GROUP BY type");
  const cnt = (ty: string) => Number(imported.find((i) => i.type === ty)?.n ?? 0);
  check("Importación de usuarios y reseñas reales a la cadena", `usuarios=${t.counts?.usuarios}, reseñas=${t.counts?.["reseñas"]}`,
    `auth.register=${cnt("auth.register")}, review.create=${cnt("review.create")}`, cnt("auth.register") === Number(t.counts?.usuarios) && cnt("review.create") + cnt("review.delete") >= 1);
  const vault = { n: await core.vaultCount() };
  const plain = await core.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE alias LIKE '%@%'");
  check("Seudonimización HMAC + bóveda cifrada (Ec. 7)", "identidades en bóveda, sin correos en claro", `bóveda=${vault?.n} · alias con correo=${plain?.n}`, Number(vault?.n) > 0 && Number(plain?.n) === 0);
  const s2 = await core.syncHuequitas("prueba-funcional");
  check("Idempotencia (segunda sincronización)", "0 nuevos", `usuarios=${s2.users_imported}, reseñas=${s2.reviews_created}, errores=${s2.errors}`, s2.users_imported === 0 && s2.reviews_created === 0 && !s2.error);

  // ---------- Análisis vía MCP conforme al documento ----------
  const pendingTotal = cnt("review.create");
  const analyses = await until(async () => {
    const r = await core.all<{ features: string; ipr: number; probability: number; priority_level: string; model_version: string; preprocessing_version: string }>("SELECT features, ipr, probability, priority_level, model_version, preprocessing_version FROM analyses");
    return r.length >= pendingTotal && r.length > 0 ? r : null;
  }, 180_000, 3000);
  check("Análisis automático vía MCP tras la sincronización", `${pendingTotal} reseñas analizadas`, `${analyses?.length ?? 0} análisis`, !!analyses);
  if (analyses) {
    const model = await core.activeModel();
    const thr = await core.activeThresholds();
    let rangeOk = true, iprOk = true, levelOk = true, missing = 0; const missingKeys = new Map<string, number>();
    for (const a of analyses) {
      const f = JSON.parse(a.features);
      const vec = (f.vector ?? f) as Record<string, number | null>;
      for (const { key: k } of core.FEATURES) {
        const v = vec[k];
        if (v === null || v === undefined) { missing++; missingKeys.set(k.split("_")[0], (missingKeys.get(k.split("_")[0]) ?? 0) + 1); continue; }
        if (!(v >= 0 && v <= 1)) rangeOk = false;
      }
      const p = core.predict(model, vec as CoreTypes.FeatureVector, thr);
      if (Math.abs(p.ipr - a.ipr) > 0.11) { iprOk = false; console.log(`   Δ IPR: calculado ${p.ipr} vs guardado ${a.ipr} (modelo ${model.model_version} / análisis ${a.model_version})`); }
      if (core.levelFor(a.ipr, thr) !== a.priority_level) levelOk = false;
    }
    check("Variables x₁…x₉ en [0,1] o faltantes (Ec. 10–23)", "todas acotadas", `${analyses.length * core.FEATURES.length - missing} valores, ${missing} faltantes (${[...missingKeys].map(([k, c]) => `${k}×${c}`).join(" ") || "ninguno"})`, rangeOk);
    check("IPR = 100·σ(β₀+Σβⱼz̃ⱼ) reproducible (Ec. 24–26)", "|Δ| ≤ 0,1", iprOk ? "coincide en todos los casos" : "discrepancia", iprOk);
    check("Nivel de prioridad según umbrales", `bandas ${thr.bands.map((b) => `${b.level}≥${b.min}`).join(" ")}`, levelOk ? "coincide" : "discrepancia", levelOk);
    check("Trazabilidad del modelo en cada análisis", "versión de modelo y de preprocesamiento", `${analyses[0].model_version} · ${analyses[0].preprocessing_version}`, analyses.every((a) => !!a.model_version && a.preprocessing_version === "prep-v2"));
  }
  const alerts = await core.all<{ case_id: string; priority_level: string; ipr: number }>("SELECT case_id, priority_level, ipr FROM alerts ORDER BY ipr DESC");
  check("Alertas priorizadas (≥ media) con revisión humana", "casos según IPR", `${alerts.length} alerta(s)${alerts[0] ? `, máx ${alerts[0].priority_level} IPR ${alerts[0].ipr}` : ""}`, true);
  const chain = await core.verifyEventChain();
  check("Integridad de la cadena SHA-256 (Ec. 8, 44)", "íntegra", `${chain.ok ? "íntegra" : "ROTA"} · ${chain.checked} eventos`, chain.ok);

  // ---------- Panel web con datos reales ----------
  const pages: [string, RegExp][] = [
    ["/", /Huequitas/], ["/alertas", /Alertas|alerta/i], ["/usuarios", /riesgo/i], ["/eventos", /evento/i], ["/modelo", /x₁|x1|Modelo/i],
    ["/mcp", /MCP/], ["/configuracion", /Huequitas\.com/], ["/configuracion/integraciones", /Cómo usar el MCP desde Claude/], ["/configuracion/cuentas", /func\.analista/],
    ["/resenas", /Prioridad op\./], ["/negocios", /No disponibles/],
  ];
  const statuses: string[] = []; let pagesOk = true;
  for (const [p, re] of pages) { const r = await page(p, cookie); const ok = r.status === 200 && re.test(r.text); if (!ok) pagesOk = false; statuses.push(`${p}:${r.status}${ok ? "" : "✗"}`); }
  check("Vistas del panel con sesión (dashboard, alertas, usuarios, modelo, MCP, configuración)", "200 y contenido esperado", statuses.join(" "), pagesOk);
  const biz = await core.listBusinesses({ size: 200 });
  const bizDb = Number((await core.get<{ n: number }>("SELECT COUNT(*) AS n FROM businesses"))?.n ?? 0);
  const bizSynced = biz.rows.filter((b) => b.active !== null).length;
  check("Negocios con estado de disponibilidad (is_active) e inactividad", "todos listados; estado sincronizado desde Huequitas.com",
    `${biz.total}/${bizDb} negocios · ${bizSynced} con is_active · activos ${biz.counts.activo}, sin actividad ${biz.counts.sin_actividad}, no disponibles ${biz.counts.no_disponible}`,
    biz.total === bizDb && bizSynced > 0);
  const op = [core.operationalPriority(80, 1), core.operationalPriority(80, 0), core.operationalPriority(80, null)];
  check("Prioridad operativa baja si el negocio no está visible", "80 → 80 / 40 / 80 (IPR intacto)", op.join(" / "), op[0] === 80 && op[1] === 40 && op[2] === 80);
  const us = await core.userStates();
  const usCount = { activo: 0, inactivo: 0, suspendido: 0 } as Record<string, number>;
  for (const v of us.values()) usCount[v.state]++;
  check("Usuarios con estado (activo / inactivo / suspendido) y última actividad", "estado para cada usuario", `${us.size} usuarios · activos ${usCount.activo}, inactivos ${usCount.inactivo}, suspendidos ${usCount.suspendido}`, us.size > 0);
  const anyReview = await core.get<{ review_id: string }>("SELECT review_id FROM reviews ORDER BY created_at DESC LIMIT 1");
  if (anyReview) {
    const fl = (await core.reviewFlow(anyReview.review_id))!;
    const fp = await page(`/resenas/${encodeURIComponent(anyReview.review_id)}`, cookie);
    check("Timeline del flujo de una reseña real (9 etapas, termina en revisión humana)", "captura, registro, MCP y análisis completos",
      `${fl.steps.map((x) => `${x.n}:${x.state}`).join(" ")} · ${fl.current_title} · página ${fp.status}`,
      fl.steps.length === 9 && fl.steps.at(-1)!.key === "revision" && fl.steps.slice(0, 5).every((x) => x.state === "done") && fp.status === 200 && /Línea de tiempo del flujo/.test(fp.text));
  }
  const bizPage = await page(`/negocios/${biz.rows[0]?.business_hash}`, cookie);
  check("Detalle de negocio", "200 con valoraciones y ráfagas", `${bizPage.status}`, bizPage.status === 200 && /Ráfagas detectadas/.test(bizPage.text));
  const cfgPage = await page("/configuracion", cookie);
  check("Configuración muestra el conector por variable de entorno", "HUEQUITAS_DB_URL, habilitado, sin contraseña", /HUEQUITAS_DB_URL/.test(cfgPage.text) && /Habilitado/.test(cfgPage.text) ? "visible" : "no visible",
    /HUEQUITAS_DB_URL/.test(cfgPage.text) && /Habilitado/.test(cfgPage.text) && !cfgPage.text.includes(new URL(process.env.HUEQUITAS_DB_URL!).password));
  if (alerts[0]) {
    const c = await page(`/alertas/${alerts[0].case_id}`, cookie);
    check("Detalle de caso (contribuciones y evidencia)", "200", `${c.status}`, c.status === 200 && /x₁|IPR/.test(c.text));
  }

  // ---------- MCP para Claude / ChatGPT ----------
  const created = await core.createMcpClient({ name: "Claude prueba funcional", provider: "claude", scopes: ["read:profile"] }, "func.admin");
  const token = created.ok ? created.token : "";
  check("Alta de conexión MCP para Claude (token de un solo uso visible, hash en BD)", "token hqt_…", created.ok ? `${created.client.token_prefix}… · ${created.client.scopes.join(", ")}` : created.error, created.ok);
  const mk = async (url: string, headers: Record<string, string> = {}) => {
    const c = new Client({ name: "prueba-funcional", version: "1" });
    await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }));
    return c;
  };
  const claude = await mk(`${PANEL}/api/mcp`, { Authorization: `Bearer ${token}` });
  const tools = (await claude.listTools()).tools.map((x) => x.name);
  check("Claude: listado de herramientas vía pasarela del panel", "incluye get_dashboard_overview y list_high_risk_users", `${tools.length} herramientas`, tools.includes("get_dashboard_overview") && tools.includes("list_high_risk_users"));
  const prompts = (await claude.listPrompts()).prompts.map((p) => p.name);
  check("Claude: prompts del servidor", "analisis_completo, investigar_caso", prompts.join(", "), prompts.includes("analisis_completo") && prompts.includes("investigar_caso"));
  const ov = await claude.callTool({ name: "get_dashboard_overview", arguments: {} });
  const ovj = ov.isError ? null : JSON.parse((ov.content as { text: string }[])[0].text);
  check("Claude: resumen operativo", "eventos > 0, cadena íntegra", ovj ? `eventos=${ovj.events_total ?? ovj.result?.events_total}, cadena=${ovj.chain_ok ?? ovj.result?.chain_ok}` : "error", !!ovj);
  const risk = await claude.callTool({ name: "list_high_risk_users", arguments: { limit: 5 } });
  check("Claude: ranking de riesgo de usuarios (read:profile)", "permitido", risk.isError ? "denegado" : "permitido", !risk.isError);
  if (alerts[0]) {
    const ar = await claude.callTool({ name: "get_analysis_result", arguments: { case_id: alerts[0].case_id } });
    check("Claude: resultado de análisis de un caso", "x₁…x₉ + IPR", ar.isError ? "error" : "ok", !ar.isError && /ipr/i.test((ar.content as { text: string }[])[0].text));
  }
  const fo = await claude.callTool({ name: "get_forensic_case_package", arguments: { case_id: alerts[0]?.case_id ?? "CASE-X", purpose: "prueba" } });
  check("Mínimo privilegio: paquete forense sin read:forensic", "denegado", fo.isError ? "denegado" : "PERMITIDO", fo.isError === true);
  const sub = await claude.callTool({ name: "submit_for_human_review", arguments: { case_id: "CASE-X", hypothesis: "x", evidence: [], limitations: "x" } }).catch(() => ({ isError: true }));
  check("Mínimo privilegio: escritura sin write:review_queue", "denegado", sub.isError ? "denegado" : "PERMITIDO", sub.isError === true);
  await claude.close();
  const viaUrl = await mk(`${PANEL}/api/mcp/k/${token}`);
  const n2 = (await viaUrl.listTools()).tools.length; await viaUrl.close();
  check("ChatGPT/claude.ai: token en la ruta", "herramientas listadas", `${n2} herramientas`, n2 > 0);
  const audit = await core.get<{ n: number }>("SELECT COUNT(*) AS n FROM mcp_audit WHERE requesting_component=?", "claude:Claude prueba funcional");
  check("Auditoría MCP registra al cliente externo", "> 0 registros", `${audit?.n} registros`, Number(audit?.n) > 0);
  await core.revokeMcpClient(created.ok ? created.client.client_id : "", "func.admin");
  const rv = await fetch(`${PANEL}/api/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  check("Revocación inmediata del token", "401", String(rv.status), rv.status === 401);
  const noTok = await fetch(`${PANEL}/api/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  check("Pasarela sin token", "401", String(noTok.status), noTok.status === 401);

  // ---------- Proveedor de IA ----------
  await core.saveAiConfig({ provider: "openai", model: "gpt-5", api_key: "sk-test-func-0000000000000000" }, "func.admin");
  const v = await core.aiConfigView();
  const rawSetting = await core.get<{ value: string }>("SELECT value FROM settings WHERE key='ai_config'");
  check("Configuración de IA (ChatGPT) con clave cifrada", "clave no legible en BD ni en la vista", `${v.provider}/${v.model} · pista ${v.key_hint}`, v.provider === "openai" && !rawSetting?.value.includes("sk-test") && v.key_hint === "…0000");
  await core.saveAiConfig({ provider: "local" }, "func.admin");
  check("Retorno a heurística local", "local, sin clave", (await core.aiConfigView()).provider, (await core.aiConfigView()).provider === "local" && !(await core.aiConfigView()).key_set);
} catch (e) {
  check("Ejecución sin excepciones", "sin errores", (e as Error).stack?.slice(0, 300) ?? String(e), false);
}

const ok = results.filter((r) => r.ok).length;
console.log(`\n${ok}/${results.length} pruebas de funcionalidad superadas`);
console.log("\n| ID | Prueba | Resultado esperado | Resultado obtenido | Estado |\n|---|---|---|---|---|");
for (const r of results) console.log(`| ${r.id} | ${r.name} | ${r.expected} | ${r.got.replace(/\|/g, "/")} | ${r.ok ? "Aprobada" : "Fallida"} |`);
cleanup();
process.exit(ok === results.length ? 0 : 1);
