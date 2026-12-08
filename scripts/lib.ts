import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";

const MCP_HEALTH = (process.env.MCP_URL ?? "http://127.0.0.1:3333/mcp").replace(/\/mcp$/, "/health");

export async function mcpUp(): Promise<boolean> {
  try { return (await fetch(MCP_HEALTH)).ok; } catch { return false; }
}

/** Arranca el servidor MCP si no está en ejecución (para scripts por lotes). */
export async function ensureMcp(): Promise<ChildProcess | null> {
  if (await mcpUp()) return null;
  const root = process.cwd();
  const child = spawn(process.execPath, ["--import", "tsx", join(root, "apps/mcp-server/src/http.ts")], { cwd: root, env: process.env, stdio: ["ignore", "inherit", "inherit"] });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await mcpUp()) return child;
  }
  child.kill();
  throw new Error("No se pudo iniciar el servidor MCP");
}

export const fmt = (n: number, d = 3) => n.toFixed(d);
