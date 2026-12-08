/** Convierte las páginas de docs/capturas/_fuentes (código y terminal) en PNG a 2x. Uso: npx tsx scripts/capturas-fuentes.ts */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const req = createRequire(import.meta.url);
const { chromium } = req(process.env.PLAYWRIGHT_PATH ?? "playwright");
const map: [string, string][] = [
  ["c01-modelo-logistico", "52-codigo-modelo-logistico"], ["c02-guard-mcp", "47-codigo-control-acceso-auditoria-mcp"],
  ["c03-cadena-hashes", "53-codigo-cadena-hashes"], ["c04-ia-segura", "54-codigo-integracion-ia-owasp"],
  ["c05-iru", "55-codigo-indice-riesgo-usuario"], ["c06-recursos-mcp", "46-codigo-recursos-mcp"],
  ["c07-reglas-mcp", "48-codigo-reglas-investigacion-mcp"], ["c08-agente-claude-mcp", "49-codigo-agente-claude-sobre-mcp"],
  ["c09-replay-forense", "50-codigo-replay-forense"], ["c10-replicacion-patron", "51-codigo-replicacion-patron"],
  ["t02-pruebas-unitarias", "43-terminal-pruebas-unitarias"],
  ["t03-pruebas-seguridad", "44-terminal-pruebas-seguridad-reglas-mcp"],
  ["t08-pruebas-adversariales", "98-terminal-pruebas-adversariales"],
  ["t09-produccion-railway", "99-produccion-railway-salud"],
  ["t07-evaluacion-controles", "75-terminal-evaluacion-controles-demo"],
  ["c11-validacion-cruzada", "76-codigo-validacion-cruzada"],
  ["c12-calibracion-platt", "77-codigo-calibracion-platt"],
  ["c13-calidad-evidencia", "78-codigo-calidad-evidencia"],
  ["c14-anclaje-rfc3161", "79-codigo-anclaje-rfc3161"],
  ["c15-deriva-psi", "80-codigo-deriva-psi"],
  ["c16-reevaluacion-retrospectiva", "81-codigo-reevaluacion-retrospectiva"],
  ["c17-versionado-prioridad", "82-codigo-versionado-prioridad"],
  ["c18-escalamiento-humano", "83-codigo-escalamiento-humano"],
  ["c19-coherencia-resenas", "84-codigo-coherencia-resenas"],
  ["c20-espanol-ecuatoriano", "85-codigo-espanol-ecuatoriano"],
  ["c21-cobertura-telemetria", "86-codigo-cobertura-telemetria"],
  ["c22-grafo-proceso-replay", "87-codigo-grafo-proceso-replay"],
];
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "msedge" });
const page = await (await browser.newContext({ viewport: { width: 1240, height: 900 }, deviceScaleFactor: 2 })).newPage();
for (const [src, dst] of map) {
  await page.goto(pathToFileURL(resolve("docs/capturas/_fuentes", src + ".html")).href);
  await page.locator(".win").screenshot({ path: `docs/capturas/${dst}.png` });
  console.log("ok", dst);
}
await browser.close();
