/**
 * Arranque en Railway: un mismo repositorio, dos servicios.
 *   APP=mcp   → servidor MCP (solo red privada: mcp.railway.internal)
 *   APP=panel → consola Next.js (dominio público HTTPS)
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const app = process.env.APP ?? process.env.RAILWAY_SERVICE_NAME;
const port = process.env.PORT ?? (app === "mcp" ? "3333" : "3000");
let cmd;
if (app === "mcp") {
  cmd = [process.execPath, ["--import", "tsx", "apps/mcp-server/src/http.ts"], { MCP_PORT: process.env.MCP_PORT ?? port, MCP_HOST: process.env.MCP_HOST ?? "::" }];
} else if (app === "panel") {
  cmd = [process.execPath, [require.resolve("next/dist/bin/next"), "start", "apps/panel", "-p", port, "-H", "::"], {}];
} else {
  console.error(`[start] APP desconocida: "${app}". Use APP=mcp o APP=panel.`);
  process.exit(1);
}
console.log(`[start] ${app} → ${cmd[1].join(" ")}`);
const child = spawn(cmd[0], cmd[1], { stdio: "inherit", env: { ...process.env, ...cmd[2] } });
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code) => process.exit(code ?? 0));
