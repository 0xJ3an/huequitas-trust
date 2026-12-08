/**
 * Capturas del panel para el documento de tesis (figuras 57+). Solo contra el panel local (localhost:3000) y la BD local.
 * Crea una sesión temporal del administrador local directamente en la BD (sin contraseña), la usa y la revoca al terminar.
 * Uso: npx tsx --env-file=.env scripts/capturas-panel.ts
 */
import { randomBytes, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { run } from "@huequitas/core";

const req = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT_PATH ?? "playwright";
const { chromium } = req(PW);
const BASE = "http://localhost:3000";
const OUT = "docs/capturas";
const ev = JSON.parse(readFileSync("docs/resultados/evaluacion-controles.json", "utf8"));
const C = ev.cases;

const token = randomBytes(32).toString("base64url");
const sha = createHash("sha256").update(token).digest("hex");
const now = new Date();
await run("INSERT INTO panel_sessions(token_hash,username,created_at,expires_at,last_seen_at,ua_family) VALUES (?,?,?,?,?,?)",
  sha, "admin.local", now.toISOString(), new Date(+now + 3600_000).toISOString(), now.toISOString(), "capturas");

type Shot = { file: string; path: string; section?: string; selector?: string; full?: boolean; width?: number; before?: (p: any) => Promise<void> };
const shots: Shot[] = [
  { file: "57-panel-resenas-lista.png", path: "/resenas" },
  { file: "58-panel-negocios.png", path: "/negocios" },
  { file: "59-replay-grafo-proceso-anomalo.png", path: `/replay/${C["eval-e8-tr"].session_id}`, full: true },
  { file: "60-replay-grafo-proceso-legitimo.png", path: `/replay/${C["eval-e1-ec"].session_id}`, full: true },
  { file: "61-caso-flujo-y-calidad-evidencia.png", path: `/alertas/${C["eval-e9-orig"].case_id}` },
  { file: "62-prioridad-versionada.png", path: `/alertas/${C["eval-e9-orig"].case_id}`, section: "Prioridad versionada" },
  { file: "63-escalamiento-independiente-ipr.png", path: `/alertas/${C["eval-e10"].case_id}`, section: "Escalamiento humano independiente del IPR" },
  { file: "64-prioridad-escalada.png", path: `/alertas/${C["eval-e10"].case_id}`, section: "Prioridad versionada" },
  { file: "65-coherencia-cuenta-contradicciones.png", path: `/usuarios/${C["eval-e2-b"].user_hash}`, section: "Coherencia de las" },
  { file: "66-telemetria-conector-sin-datos.png", path: `/alertas/${C["eval-e7-db"].case_id}`, section: "Cobertura de telemetría" },
  { file: "67-telemetria-rastreador-anomalia.png", path: `/alertas/${C["eval-e8-tr"].case_id}`, section: "Cobertura de telemetría" },
  { file: "68-lectura-espanol-ecuatoriano.png", path: `/alertas/${C["eval-e1-ec"].case_id}`, section: "Lectura en español ecuatoriano" },
  { file: "69-alertas-escalado-versiones.png", path: "/alertas?level=high", full: true },
  { file: "74-caso-calidad-evidencia.png", path: `/alertas/${C["eval-e9-orig"].case_id}`, selector: ".card:has(.label:text-is('Calidad de la evidencia'))" },
  { file: "70-modelo-validacion-cruzada.png", path: "/modelo/validacion", full: true },
  { file: "71-modelo-deriva-falsos-positivos.png", path: "/modelo/monitoreo", full: true },
  { file: "72-custodia-anclajes-rfc3161.png", path: "/custodia", section: "Anclajes externos (RFC 3161)" },
  { file: "88-centro-operaciones-actual.png", path: "/" },
  { file: "89-eventos-cadena-hash-actual.png", path: "/eventos" },
  { file: "90-auditoria-mcp-actual.png", path: "/mcp" },
  { file: "91-grafo-vinculos-actual.png", path: "/grafo" },
  { file: "92-modelo-lr-v3.png", path: "/modelo", full: true },
  { file: "93-expediente-caso-critico-actual.png", path: "/alertas/CASE-B70795DEFF", full: true },
  { file: "94-dictamenes-ia-actual.png", path: "/investigaciones" },
  { file: "95-moderacion-huequitas.png", path: "/moderacion" },
  { file: "96-configuracion-conector.png", path: "/configuracion", full: true },
  { file: "97-integraciones-ia-mcp.png", path: "/configuracion/integraciones", full: true },
  { file: "73-resena-flujo-revision.png", path: `/resenas/${C["eval-e2-b"].review_id}`, full: true },
];
const only = process.argv[2];
let browser: any;
try {
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "msedge" });
  const mk = async (dpr: number) => {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: dpr, colorScheme: "dark" });
    await ctx.addCookies([{ name: "ht_session", value: token, url: BASE }]);
    await ctx.addInitScript(() => { try { localStorage.setItem("theme", "dark"); } catch {} });
    return ctx.newPage();
  };
  const pageFull = await mk(1), pagePart = await mk(2); // recortes de sección a 2x para impresión
  for (const s of shots) {
    if (only && parseInt(s.file) < parseInt(only)) continue;
    const page = s.section || s.selector ? pagePart : pageFull;
    await page.goto(BASE + s.path, { waitUntil: "networkidle", timeout: 120_000 });
    if (page.url().includes("/login")) throw new Error("sesión no aceptada");
    await page.waitForTimeout(600);
    if (s.before) await s.before(page);
    if (s.section || s.selector) {
      const loc = s.selector ? page.locator(s.selector).first() : page.locator("section", { has: page.locator("h2", { hasText: s.section }) }).first();
      await loc.scrollIntoViewIfNeeded();
      await loc.screenshot({ path: `${OUT}/${s.file}` });
    } else {
      await page.screenshot({ path: `${OUT}/${s.file}`, fullPage: !!s.full });
    }
    console.log("ok", s.file);
  }
} finally {
  await browser?.close();
  await run("UPDATE panel_sessions SET revoked=1 WHERE token_hash=?", sha);
}
process.exit(0);
