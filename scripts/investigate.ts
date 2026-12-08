/** Ejecuta el agente investigador sobre los casos abiertos de mayor prioridad. Uso: npm run investigate -- --n=5 */
import { investigateCase } from "@huequitas/analyzer";
import { listAlerts } from "@huequitas/core";
import { ensureMcp } from "./lib.ts";

const n = Number(process.argv.find((a) => a.startsWith("--n="))?.split("=")[1] ?? 5);
const caseArg = process.argv.find((a) => a.startsWith("--case="))?.split("=")[1];
const mcp = await ensureMcp();
try {
  const cases = caseArg ? [caseArg] : (await listAlerts({ status: "open", limit: 200 })).slice(0, n).map((a) => a.case_id);
  for (const c of cases) {
    const r = await investigateCase(c);
    console.log(`\n■ ${c} · modo ${r.mode} · intentos ${r.attempts} · ${r.accepted ? "ACEPTADO " + r.investigation_id : "RECHAZADO"}`);
    for (const t of r.trace) console.log(`  ${String(t.step).padStart(2)}. ${t.ok ? "✔" : "✘"} ${t.tool.padEnd(26)} ${t.summary}`);
    if (!r.accepted) console.log("  violaciones:", r.violations);
  }
} finally {
  mcp?.kill();
}
