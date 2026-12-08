/**
 * Verificación del conector Huequitas.com: prueba de conexión, importación incremental,
 * idempotencia (segunda pasada sin duplicados) y análisis vía MCP de lo importado.
 *   npx tsx --env-file=.env scripts/connector-check.ts [--url=postgresql://...] [--ssl=disable]
 * Sin --url usa la configuración guardada desde el panel.
 */
import { analyzePending } from "@huequitas/analyzer";
import { all, DEFAULT_MAPPING, saveConnectorConfig, syncHuequitas, testConnector, verifyEventChain } from "@huequitas/core";
import { ensureMcp } from "./lib.ts";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const url = arg("url");
if (url) {
  const r = await saveConnectorConfig({ ...DEFAULT_MAPPING, engine: url.startsWith("mysql") ? "mysql" : "postgres", url, ssl: arg("ssl") ?? "require", auto_sync_minutes: 0 }, "verificacion", true);
  if (!r.ok) throw new Error(r.error);
}
const t = await testConnector();
console.log("Prueba de conexión:", JSON.stringify(t));
if (!t.ok) process.exit(1);

const s1 = await syncHuequitas("verificacion");
console.log("Sincronización 1:", JSON.stringify(s1));
const s2 = await syncHuequitas("verificacion");
console.log("Sincronización 2 (idempotencia):", JSON.stringify({ users: s2.users_imported, created: s2.reviews_created, edited: s2.reviews_edited, deleted: s2.reviews_deleted, error: s2.error }));

const mcp = await ensureMcp();
try {
  const res = await analyzePending({ limit: 500 });
  console.log(`Análisis vía MCP: ${res.filter((r) => r.ok).length} ok, ${res.filter((r) => !r.ok).length} errores`);
  res.filter((r) => !r.ok).slice(0, 3).forEach((r) => console.log("  ✗", r.error));
} finally { mcp?.kill(); }

const imported = await all<{ type: string; n: number }>("SELECT type, COUNT(*) AS n FROM events WHERE source='huequitas-db' GROUP BY type ORDER BY type");
console.table(imported);
const top = await all<{ case_id: string; priority_level: string; ipr: number }>(
  `SELECT a.case_id, a.priority_level, a.ipr FROM alerts a JOIN events e ON e.review_id=a.review_id AND e.type='review.create' AND e.source='huequitas-db' ORDER BY a.ipr DESC LIMIT 10`);
console.table(top);
const chain = await verifyEventChain();
console.log(`Cadena: ${chain.ok ? "ÍNTEGRA" : "ROTA"} (${chain.checked} eventos)`);
process.exit(0);
