/**
 * Pruebas de controles del servidor MCP (escenario "intentos de acceso no autorizado", Fase 7).
 * Requiere el servidor MCP en ejecución (o lo inicia). Resultado en docs/resultados/pruebas-seguridad-mcp.json
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { randomUUID } from "node:crypto";
import { accountCount, all, dialect, login, registerAccount, repoRoot, run, sessionAccount } from "@huequitas/core";
import { ensureMcp } from "./lib.ts";

const URL_ = new URL(process.env.MCP_URL ?? "http://127.0.0.1:3333/mcp");
const results: { prueba: string; esperado: string; obtenido: string; ok: boolean }[] = [];
const check = (prueba: string, esperado: string, obtenido: string, ok: boolean) => { results.push({ prueba, esperado, obtenido, ok }); console.log(`${ok ? "✔" : "✘"} ${prueba} → ${obtenido}`); };

async function client(token: string | null) {
  const c = new Client({ name: "security-test", version: "1.0.0" });
  await c.connect(new StreamableHTTPClientTransport(URL_, token ? { requestInit: { headers: { Authorization: `Bearer ${token}` } } } : undefined));
  return c;
}

const mcp = await ensureMcp();
try {
  // 1. Sin token
  try { await client(null); check("Acceso sin token", "401 No autorizado", "conexión aceptada", false); }
  catch (e) { check("Acceso sin token", "401 No autorizado", String((e as Error).message).slice(0, 60), true); }

  // 2. Token inválido
  try { await client("token-falso-token-falso-token-falso"); check("Token inválido", "401", "aceptado", false); }
  catch { check("Token inválido", "401 No autorizado", "rechazado (401)", true); }

  const analyzer = await client(process.env.MCP_TOKEN_ANALYZER!);
  // 3. Inventario: la única operación con efectos es proponer a la cola de revisión humana
  const tools = (await analyzer.listTools()).tools;
  const writable = tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name);
  // Las únicas herramientas con efectos escriben en colas internas que decide un humano (dictamen / propuesta de moderación);
  // ninguna escribe en la plataforma: la ejecución de medidas solo existe en el panel, con aprobación humana.
  const allowedWrites = ["submit_for_human_review", "propose_moderation_action"];
  check("Sin operaciones sobre la plataforma", "solo colas con decisión humana (dictamen, propuesta de moderación)", `${tools.length} herramientas; con efectos: ${writable.join(", ") || "ninguna"}`,
    writable.length > 0 && writable.every((w) => allowedWrites.includes(w)) && !tools.some((t) => /apply|execute|ban|suspend_user|hide_review/i.test(t.name)));

  // 4. Mínimo privilegio: el servicio analítico no puede leer el paquete forense
  const caseId = (await all<{ case_id: string }>("SELECT case_id FROM alerts LIMIT 1"))[0]?.case_id ?? "CASE-0000000000";
  const r4 = await analyzer.callTool({ name: "get_forensic_case_package", arguments: { case_id: caseId, purpose: "prueba de mínimo privilegio" } });
  check("Servicio analítico → forensic_case_package", "Denegado (alcance read:forensic)", String((r4.content as { text: string }[])[0].text).slice(0, 80), r4.isError === true);

  // 5. Validación de entradas: inyección SQL en identificador
  const r5 = await analyzer.callTool({ name: "get_review_context", arguments: { review_id: "rev_' OR 1=1 --" } });
  check("Inyección SQL en review_id", "Rechazo por validación de esquema", String((r5.content as { text: string }[])[0].text).slice(0, 80), r5.isError === true);

  // 6. Path traversal / recurso inexistente
  try { await analyzer.readResource({ uri: "huequitas://review/../../etc/passwd/context" }); check("Traversal en URI de recurso", "Rechazo", "aceptado", false); }
  catch (e) { check("Traversal en URI de recurso", "Rechazo", String((e as Error).message).slice(0, 60), true); }

  // 7. Perfil conductual requiere read:profile
  const u = (await all<{ user_hash: string }>("SELECT user_hash FROM users LIMIT 1"))[0].user_hash;
  const r7 = await analyzer.callTool({ name: "get_user_behavior_profile", arguments: { user_hash: u } });
  check("Servicio analítico → perfil conductual", "Denegado (read:profile)", String((r7.content as { text: string }[])[0].text).slice(0, 80), r7.isError === true);

  // 8. Componente forense sí accede (con finalidad registrada en custodia)
  const forensic = await client(process.env.MCP_TOKEN_FORENSIC!);
  const r8 = await forensic.callTool({ name: "get_forensic_case_package", arguments: { case_id: caseId, purpose: "Prueba de acceso autorizado" } });
  check("Panel forense → forensic_case_package", "Permitido + cadena de custodia", r8.isError ? "denegado" : "permitido", r8.isError !== true);

  // 9. Integridad de la cadena vía MCP
  const r9 = await forensic.callTool({ name: "verify_event_chain", arguments: {} });
  const v = JSON.parse((r9.content as { text: string }[])[0].text);
  check("verify_event_chain", "ok = true", `ok=${v.ok}, ${v.checked} eventos`, v.ok === true);

  // 10. Auditoría: las denegaciones quedan registradas
  const denied = (await all<{ n: number }>("SELECT COUNT(*) n FROM mcp_audit WHERE status='denied' AND request_time > ?", new Date(Date.now() - 5 * 60_000).toISOString()))[0].n;
  check("Registro de denegaciones en mcp_audit", "≥ 3 registros recientes", `${denied} registros`, denied >= 3);

  // 11–16. Reglas de investigación (R1–R10) aplicadas por el servidor a los dictámenes de IA
  const alertRow = (await all<{ case_id: string; user_hash: string; review_id: string }>(
    `SELECT al.case_id, al.user_hash, al.review_id FROM alerts al JOIN analyses an ON an.analysis_id = al.analysis_id
      ORDER BY an.dimensions ASC, al.ipr ASC LIMIT 1`))[0]; // caso con menos dimensiones: "crítica" debe ser desproporcionada
  const createSeq = (await all<{ seq: number }>("SELECT seq FROM events WHERE review_id=? AND type='review.create'", alertRow.review_id))[0].seq;
  const foreignSeq = (await all<{ seq: number }>("SELECT seq FROM events WHERE user_hash<>? AND business_hash IS NOT NULL AND type='review.create' LIMIT 1", alertRow.user_hash))[0].seq;
  const base = {
    case_id: alertRow.case_id,
    hypothesis: "La reseña presenta señales que justifican priorizar su revisión humana.",
    findings: [
      { claim: "La sesión no registra navegación previa al publicar.", dimension: "conductual", evidence_seqs: [createSeq] },
      { claim: "El texto tiene rasgos de plantilla promocional.", dimension: "textual", evidence_seqs: [createSeq] },
    ],
    related_accounts: [], replicated_pattern: false, suggested_priority: "medium", confidence: 0.6,
    limitations: "Solo se analizaron eventos internos de la plataforma.", recommended_human_action: "Revisar el replay de la sesión.",
  };
  const submit = async (c: Client, args: Record<string, unknown>) => {
    const r = await c.callTool({ name: "submit_for_human_review", arguments: args });
    const text = (r.content as { text: string }[])[0].text;
    try { return { isError: r.isError, ...JSON.parse(text) } as { isError?: boolean; accepted?: boolean; violations?: { rule: string }[] }; } catch { return { isError: true, text }; }
  };
  const r11 = await submit(analyzer, base);
  check("Servicio analítico → submit_for_human_review", "Denegado (write:review_queue)", r11.isError ? "denegado" : "aceptado", r11.isError === true);

  const investigator = await client(process.env.MCP_TOKEN_INVESTIGATOR!);
  const rule = (r: { violations?: { rule: string }[] }, id: string) => !!r.violations?.some((x) => x.rule === id);
  const r12 = await submit(investigator, { ...base, findings: [{ ...base.findings[0], evidence_seqs: [99999999] }, base.findings[1]] });
  check("R2 · evidencia inexistente", "Rechazado (R2)", r12.accepted ? "aceptado" : `rechazado ${r12.violations?.map((x) => x.rule).join(",")}`, !r12.accepted && rule(r12, "R2"));
  const r13 = await submit(investigator, { ...base, findings: [{ ...base.findings[0], evidence_seqs: [foreignSeq] }, base.findings[1]] });
  check("R2 · evidencia ajena al caso", "Rechazado (R2)", r13.accepted ? "aceptado" : `rechazado ${r13.violations?.map((x) => x.rule).join(",")}`, !r13.accepted && rule(r13, "R2"));
  const r14 = await submit(investigator, { ...base, hypothesis: "Es fraude confirmado; se recomienda bloquear la cuenta del usuario." });
  check("R5 · lenguaje concluyente o sancionatorio", "Rechazado (R5)", r14.accepted ? "aceptado" : `rechazado ${r14.violations?.map((x) => x.rule).join(",")}`, !r14.accepted && rule(r14, "R5"));
  const r15 = await submit(investigator, { ...base, suggested_priority: "critical", confidence: 0.95 });
  check("R4/R6 · prioridad y confianza desproporcionadas", "Rechazado (R4, R6)", r15.accepted ? "aceptado" : `rechazado ${r15.violations?.map((x) => x.rule).join(",")}`, !r15.accepted && rule(r15, "R4") && rule(r15, "R6"));
  const r16 = await submit(investigator, { ...base, findings: [base.findings[0]] });
  check("R3 · un solo hallazgo", "Rechazado (R3)", r16.accepted ? "aceptado" : `rechazado ${r16.violations?.map((x) => x.rule).join(",")}`, !r16.accepted && rule(r16, "R3"));
  const r17 = await submit(investigator, base);
  check("Dictamen conforme a R1–R10", "Aceptado → cola de revisión humana (pendiente)", r17.accepted ? "aceptado" : `rechazado ${JSON.stringify(r17.violations)}`, r17.accepted === true);

  // 18–19. Registro append-only en el motor activo (PostgreSQL: disparadores plpgsql; SQLite: RAISE(ABORT))
  const upd = await run("UPDATE events SET type='x' WHERE seq=1").then(() => "aceptado", (e) => String(e.message).slice(0, 60));
  check(`Append-only (${dialect()}) · UPDATE events`, "Rechazado por disparador", upd, /append-only/.test(upd));
  const del = await run("DELETE FROM custody WHERE seq=1").then(() => "aceptado", (e) => String(e.message).slice(0, 60));
  check(`Append-only (${dialect()}) · DELETE custody`, "Rechazado por disparador", del, /append-only/.test(del));

  // 20–21. Cuentas del panel: registros posteriores quedan pendientes; token arbitrario no abre sesión
  if ((await accountCount()) > 0) {
    const uname = `prueba.${Date.now().toString(36)}`;
    await registerAccount({ username: uname, display_name: "Prueba de seguridad", password: `Prueba-${randomUUID()}` .slice(0, 30) + "9" });
    const li = await login(uname, "contraseña-incorrecta-1");
    const row = await all<{ status: string }>("SELECT status FROM panel_accounts WHERE username=?", uname);
    check("Registro posterior al primero", "Queda pendiente de aprobación (mínimo privilegio)", row[0]?.status ?? "—", row[0]?.status === "pending" && !li.ok);
    await run("UPDATE panel_accounts SET status='disabled' WHERE username=?", uname); // la cuenta de prueba no queda utilizable
  } else {
    check("Registro posterior al primero", "Queda pendiente de aprobación", "omitido: aún no existe la cuenta administradora", true);
  }
  const forged = await sessionAccount("A".repeat(43));
  check("Token de sesión fabricado", "Sin sesión", forged ? "sesión válida" : "sin sesión", forged === null);

  await analyzer.close(); await forensic.close(); await investigator.close();
} finally {
  mcp?.kill();
}
const dir = join(repoRoot(), "docs", "resultados");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "pruebas-seguridad-mcp.json"), JSON.stringify({ ejecutado: new Date().toISOString(), resultados: results }, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} controles verificados`);
process.exit(failed ? 1 : 0);
