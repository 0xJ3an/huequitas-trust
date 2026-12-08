import { get } from "@huequitas/core";

export const dynamic = "force-dynamic";

/** Sonda de salud para Railway (no expone datos): BD + alcanzabilidad del MCP por la red privada. */
export async function GET() {
  const out: Record<string, unknown> = { service: "huequitas-trust-panel", time: new Date().toISOString() };
  let ok = true;
  try {
    await get("SELECT 1 AS ok");
    out.database = "ok";
  } catch {
    out.database = "error"; ok = false;
  }
  try {
    const base = (process.env.MCP_URL ?? "http://127.0.0.1:3333/mcp").replace(/\/mcp\/?$/, "");
    const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(4000), cache: "no-store" });
    const h = (await r.json()) as { status?: string; chain_ok?: boolean; events?: number };
    out.mcp = r.ok && h.status === "ok" ? "ok" : "error";
    out.event_chain = h.chain_ok ? "intact" : "broken";
    out.events = h.events;
    if (out.mcp !== "ok") ok = false;
  } catch {
    out.mcp = "unreachable"; ok = false;
  }
  return Response.json({ status: ok ? "ok" : "degraded", ...out }, { status: out.database === "ok" ? 200 : 503 });
}
