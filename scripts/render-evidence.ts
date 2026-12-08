/**
 * Convierte las salidas reales de terminal y fragmentos de código clave en páginas HTML
 * estilo terminal/editor para capturarlas como figuras del documento de tesis.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const out = join(root, "docs", "capturas", "_fuentes");
mkdirSync(out, { recursive: true });

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const page = (title: string, cmd: string, body: string) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
body{margin:0;background:#e9e7e2;font-family:ui-sans-serif,system-ui,sans-serif;padding:28px}
.win{max-width:1180px;margin:auto;border-radius:12px;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.25);background:#141413}
.bar{display:flex;align-items:center;gap:8px;background:#232321;padding:10px 14px;color:#c3c2b7;font-size:13px}
.dot{width:12px;height:12px;border-radius:50%}.r{background:#ff5f57}.y{background:#febc2e}.g{background:#28c840}
.t{margin-left:12px}
pre{margin:0;padding:18px 22px;color:#f0efec;font:13px/1.55 "Cascadia Mono",Consolas,ui-monospace,monospace;white-space:pre-wrap}
.p{color:#6da7ec}.ok{color:#3fcf6f}.bad{color:#ff6b6b}.h{color:#febc2e}.c{color:#8e8d86}.k{color:#e87ba4}.s{color:#9ad48a}
</style></head><body><div class="win"><div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="t">${esc(title)}</span></div><pre>${cmd ? `<span class="p">PS C:\\tesis-project&gt;</span> ${esc(cmd)}\n` : ""}${body}</pre></div></body></html>`;

function colorLog(s: string) {
  return esc(s)
    .replace(/^(.*✔.*)$/gm, '<span class="ok">$1</span>')
    .replace(/^(.*(✘|✖|fail [1-9]).*)$/gm, '<span class="bad">$1</span>')
    .replace(/^(▶.*)$/gm, '<span class="h">$1</span>')
    .replace(/(ÍNTEGRA)/g, '<span class="ok">$1</span>');
}

const KW = /\b(export|function|const|let|return|if|else|async|await|import|from|throw|new|for|of|try|catch|interface|type)\b/g;
/** Resalta una línea: cadenas, comentarios y palabras clave por separado (sin reprocesar el HTML ya generado). */
function highlight(l: string): string {
  if (/^\s*(\/\*\*|\*|\/\/)/.test(l)) return `<span class="c">${esc(l)}</span>`;
  let outS = "", i = 0, plain = "";
  const flush = () => { outS += esc(plain).replace(KW, '<span class="k">$1</span>'); plain = ""; };
  while (i < l.length) {
    const ch = l[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      let j = i + 1; while (j < l.length && l[j] !== ch) j += l[j] === "\\" ? 2 : 1;
      flush(); outS += `<span class="s">${esc(l.slice(i, j + 1))}</span>`; i = j + 1; continue;
    }
    if (ch === "/" && l[i + 1] === "/" && (i === 0 || /\s/.test(l[i - 1]))) { flush(); outS += `<span class="c">${esc(l.slice(i))}</span>`; i = l.length; break; }
    plain += ch; i++;
  }
  flush();
  return outS;
}

function code(file: string, from: number, to: number) {
  const lines = readFileSync(join(root, file), "utf8").split(/\r?\n/).slice(from - 1, to);
  return lines.map((l, i) => `<span class="c">${String(from + i).padStart(4)}</span>  ${highlight(l)}`).join("\n");
}

const read = (f: string) => readFileSync(join(root, f), "utf8");

writeFileSync(join(out, "t01-pipeline.html"), page("Terminal — pipeline del entorno controlado", "npm run pipeline", colorLog(read("docs/resultados/pipeline.log").replace(/^>.*\n/gm, ""))));
writeFileSync(join(out, "t02-pruebas-unitarias.html"), page("Terminal — pruebas unitarias del núcleo", "npm test", colorLog(read("docs/resultados/pruebas-unitarias.log").replace(/^>.*\n/gm, ""))));
writeFileSync(join(out, "t03-pruebas-seguridad.html"), page("Terminal — pruebas de controles del servidor MCP", "npm run test:security", colorLog(read("docs/resultados/pruebas-seguridad.log").replace(/^>.*\n/gm, ""))));

const findLine = (file: string, needle: string) => read(file).split(/\r?\n/).findIndex((l) => l.includes(needle)) + 1;
const snippets: [string, string, string, number][] = [
  ["c01-modelo-logistico.html", "packages/core/src/model.ts — Ecuaciones (1), (3) y (4)", "packages/core/src/model.ts", findLine("packages/core/src/model.ts", "export function predict(")],
  ["c02-guard-mcp.html", "apps/mcp-server/src/server.ts — control de alcance, tasa y auditoría", "apps/mcp-server/src/server.ts", findLine("apps/mcp-server/src/server.ts", "/** Envoltura de control")],
  ["c03-cadena-hashes.html", "packages/core/src/events.ts — registro append-only encadenado", "packages/core/src/events.ts", findLine("packages/core/src/events.ts", "function eventHash(")],
  ["c04-ia-segura.html", "packages/analyzer/src/ai.ts — integración de IA con controles OWASP LLM", "packages/analyzer/src/ai.ts", findLine("packages/analyzer/src/ai.ts", "const SYSTEM =")],
  ["c05-iru.html", "packages/core/src/profile.ts — anomalía conductual e IRU", "packages/core/src/profile.ts", findLine("packages/core/src/profile.ts", "// ---- Anomalía conductual")],
  ["c06-recursos-mcp.html", "apps/mcp-server/src/server.ts — recursos MCP (Tabla 15)", "apps/mcp-server/src/server.ts", findLine("apps/mcp-server/src/server.ts", "// ==================== Recursos MCP")],
];
for (const [f, title, file, start] of snippets) writeFileSync(join(out, f), page(title, "", code(file, start, start + 34)));
console.log("Fuentes de evidencia generadas en", out);

writeFileSync(join(out, "t04-flujo-evento.html"), page("Flujo de un evento: rastreador → normalización/seudonimización → resultado MCP (Códigos 1 y 2)", "", esc(read("docs/resultados/ejemplo-flujo-evento.json"))));
writeFileSync(join(out, "t05-salud-mcp.html"), page("Servidor MCP — arranque y endpoint de salud", "npm run dev:mcp", `<span class="ok">[mcp] Huequitas Trust MCP escuchando en http://127.0.0.1:3333/mcp</span>
[mcp] Componentes autorizados: servicio-analitico (read:basic) · panel-forense (read:basic, read:forensic, read:profile) · asistente-ia (read:basic, read:profile)

<span class="p">PS C:\tesis-project&gt;</span> curl http://127.0.0.1:3333/health
${esc(process.env.HEALTH ?? "")}

<span class="p">PS C:\tesis-project&gt;</span> curl -X POST http://127.0.0.1:3333/mcp   <span class="c"># sin token</span>
<span class="bad">${esc(process.env.UNAUTH ?? "")}</span>`));

// Fase forense avanzada: agente investigador, reglas MCP, replay y replicación
writeFileSync(join(out, "t06-agente-investigador.html"), page("Terminal — agente de IA investigando vía MCP (reglas R1–R10)", "npm run investigate -- --case=…", colorLog(read("docs/resultados/agente-investigador.log").replace(/^\s*\n/gm, ""))));
const extra: [string, string, string, number][] = [
  ["c07-reglas-mcp.html", "packages/core/src/investigation.ts — reglas R1–R10 validadas por el servidor", "packages/core/src/investigation.ts", findLine("packages/core/src/investigation.ts", "function validateDossier")],
  ["c08-agente-claude-mcp.html", "packages/analyzer/src/investigator.ts — bucle de herramientas de Claude sobre MCP", "packages/analyzer/src/investigator.ts", findLine("packages/analyzer/src/investigator.ts", "async function runClaude")],
  ["c09-replay-forense.html", "packages/core/src/forensics.ts — reconstrucción determinista de la sesión", "packages/core/src/forensics.ts", findLine("packages/core/src/forensics.ts", "case \"review.create\": {")],
  ["c10-replicacion-patron.html", "packages/core/src/forensics.ts — huella conductual y réplicas del patrón", "packages/core/src/forensics.ts", findLine("packages/core/src/forensics.ts", "function findBehavioralReplicas")],
];
for (const [f, title, file, start] of extra) writeFileSync(join(out, f), page(title, "", code(file, start, start + 38)));

// ---- Controles de validación, evidencia, custodia externa y controles recomendados (figuras 75+)
writeFileSync(join(out, "t07-evaluacion-controles.html"), page("Terminal — evaluación de los controles con datos demo (E1–E10)", "npx tsx --env-file=.env scripts/demo-evaluacion.ts",
  colorLog(read("docs/resultados/evaluacion-controles.log").replace(/^Escenarios nuevos cargados: 0\n/m, "Escenarios demo cargados en la BD local (idempotente)\n"))
    .replace(/^(\s+obtenido:.*)$/gm, '<span class="s">$1</span>').replace(/^(\s+esperado:.*)$/gm, '<span class="c">$1</span>')));
const ctrl: [string, string, string, number, number][] = [
  ["c11-validacion-cruzada.html", "packages/core/src/validation.ts — validación cruzada por usuario y temporal, restricción monótona", "packages/core/src/validation.ts", 205, 246],
  ["c12-calibracion-platt.html", "packages/core/src/validation.ts — recalibración de Platt sobre predicciones fuera de pliegue", "packages/core/src/validation.ts", 112, 129],
  ["c13-calidad-evidencia.html", "packages/core/src/evidence.ts — intervalo del IPR por faltantes y calidad de la evidencia", "packages/core/src/evidence.ts", 35, 87],
  ["c14-anclaje-rfc3161.html", "packages/core/src/anchors.ts — anclaje externo RFC 3161 de las cabezas de las cadenas", "packages/core/src/anchors.ts", 50, 100],
  ["c15-deriva-psi.html", "packages/core/src/monitoring.ts — deriva por señal (PSI) frente a la referencia de entrenamiento", "packages/core/src/monitoring.ts", 17, 53],
  ["c16-reevaluacion-retrospectiva.html", "packages/core/src/priority.ts — IPR′ = 100·σ(zᵢ + ΣΔ) y nueva versión de prioridad", "packages/core/src/priority.ts", 160, 200],
  ["c17-versionado-prioridad.html", "packages/core/src/priority.ts — versiones de prioridad encadenadas (solo inserción)", "packages/core/src/priority.ts", 64, 77],
  ["c18-escalamiento-humano.html", "packages/core/src/priority.ts — escalamiento humano con evidencia verificable, sin tocar el IPR", "packages/core/src/priority.ts", 246, 266],
  ["c19-coherencia-resenas.html", "packages/core/src/consistency.ts — clasificación de pares de reseñas de una cuenta sobre un negocio", "packages/core/src/consistency.ts", 57, 69],
  ["c20-espanol-ecuatoriano.html", "packages/core/src/ecuador.ts — lectura de coloquialismos ecuatorianos (lex-es-ec-v1)", "packages/core/src/ecuador.ts", 118, 143],
  ["c21-cobertura-telemetria.html", "packages/core/src/telemetry.ts — ausencia de información frente a comportamiento anómalo", "packages/core/src/telemetry.ts", 36, 79],
  ["c22-grafo-proceso-replay.html", "apps/panel/components/replay-player.tsx — geometría del grafo del proceso y pasos fantasma", "apps/panel/components/replay-player.tsx", 52, 76],
];
for (const [f, title, file, from, to] of ctrl) writeFileSync(join(out, f), page(title, "", code(file, from, to)));

// ---- Pruebas de la sección 6.3 y despliegue en producción (figuras 98+)
writeFileSync(join(out, "t08-pruebas-adversariales.html"), page("Terminal — autorización, aislamiento e inyección de instrucciones (OWASP LLM)", "npm run test:adversarial", colorLog(read("docs/resultados/pruebas-adversariales.log").replace(/^>.*\n/gm, "").replace(/^\s*at .*\n/gm, "").replace(/^Repositorio temporal: .*$/m, "Repositorio temporal aislado (BD y bóveda nuevas)").replace(/\n{3,}/g, "\n\n"))));
writeFileSync(join(out, "t09-produccion-railway.html"), page("Producción en Railway — servicios, salud y aislamiento", "", colorLog(read("docs/resultados/produccion-railway.log"))
  .replace(/^(\$ .*)$/gm, '<span class="p">$1</span>').replace(/(SUCCESS|"ok"|"intact")/g, '<span class="ok">$1</span>')));
