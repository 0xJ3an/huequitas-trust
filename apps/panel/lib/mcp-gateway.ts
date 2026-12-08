/**
 * Pasarela MCP pública → servidor MCP privado (mcp.railway.internal).
 * Permite conectar Claude / ChatGPT sin exponer el servicio MCP: el panel solo reenvía el JSON-RPC
 * y la autenticación (token del cliente) la valida el propio servidor MCP, que registra todo en mcp_audit.
 */
const UPSTREAM = process.env.MCP_URL ?? "http://127.0.0.1:3333/mcp";
const MAX_BODY = 1_000_000;
const FWD_REQ = ["content-type", "accept", "mcp-protocol-version", "mcp-session-id", "last-event-id"];
const FWD_RES = ["content-type", "mcp-session-id", "mcp-protocol-version", "www-authenticate", "cache-control"];

export async function forwardMcp(req: Request, token: string | null): Promise<Response> {
  if (!token) return Response.json({ jsonrpc: "2.0", error: { code: -32001, message: "No autorizado: falta el token del cliente MCP" }, id: null }, { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="huequitas-mcp"' } });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return Response.json({ error: "Solicitud demasiado grande" }, { status: 413 });
  const body = await req.arrayBuffer();
  if (body.byteLength > MAX_BODY) return Response.json({ error: "Solicitud demasiado grande" }, { status: 413 });
  const headers = new Headers({ authorization: `Bearer ${token}` });
  for (const h of FWD_REQ) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  if (!headers.has("accept")) headers.set("accept", "application/json, text/event-stream");
  let up: Response;
  try {
    up = await fetch(UPSTREAM, { method: "POST", headers, body, signal: AbortSignal.timeout(120_000), cache: "no-store" });
  } catch {
    return Response.json({ jsonrpc: "2.0", error: { code: -32603, message: "Servidor MCP no disponible" }, id: null }, { status: 502 });
  }
  const out = new Headers({ "x-content-type-options": "nosniff", "cache-control": "no-store" });
  for (const h of FWD_RES) { const v = up.headers.get(h); if (v) out.set(h, v); }
  return new Response(up.body, { status: up.status, headers: out });
}

export function bearer(req: Request): string | null {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "");
  return m ? m[1].trim() : null;
}

export const methodNotAllowed = () => Response.json({ jsonrpc: "2.0", error: { code: -32000, message: "Método no permitido (servidor sin estado: use POST)" }, id: null }, { status: 405, headers: { Allow: "POST" } });
