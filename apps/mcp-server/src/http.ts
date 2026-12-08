/**
 * Transporte Streamable HTTP (sin estado) con autenticación Bearer por componente.
 * - Local: enlaza a 127.0.0.1 con protección contra DNS rebinding (SDK).
 * - Railway: enlaza a "::" SIN dominio público (solo red privada mcp.railway.internal) y valida Host.
 * - Cada token se asocia a una identidad técnica y a un conjunto de alcances (mínimo privilegio).
 * - Las solicitudes sin token válido se rechazan y se registran en la auditoría.
 */
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import type { NextFunction, Request, Response } from "express";
import { authenticateMcpClient, logMcpRequest, newMcpRequestId, safeEqual, verifyEventChainCached } from "@huequitas/core";
import { buildServer, type Principal, type Scope } from "./server.ts";

const PORT = Number(process.env.MCP_PORT ?? process.env.PORT ?? 3333);
const HOST = process.env.MCP_HOST ?? "127.0.0.1";
// En Railway escucha en "::" (red privada IPv6/IPv4) y valida la cabecera Host contra una lista blanca
const ALLOWED_HOSTS = (process.env.MCP_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);

interface TokenDef { token: string; component: string; scopes: Scope[] }
const TOKENS: TokenDef[] = [
  { token: process.env.MCP_TOKEN_ANALYZER ?? "", component: "servicio-analitico", scopes: ["read:basic"] },
  { token: process.env.MCP_TOKEN_FORENSIC ?? "", component: "panel-forense", scopes: ["read:basic", "read:forensic", "read:profile"] },
  { token: process.env.MCP_TOKEN_ASSISTANT ?? "", component: "asistente-ia", scopes: ["read:basic", "read:profile"] },
  { token: process.env.MCP_TOKEN_INVESTIGATOR ?? "", component: "agente-investigador", scopes: ["read:basic", "read:profile", "write:review_queue"] },
].filter((t) => t.token.length >= 24) as TokenDef[];

if (TOKENS.length === 0) {
  console.error("[mcp] No hay tokens configurados (MCP_TOKEN_* ≥ 24 caracteres). Abortando por seguridad.");
  process.exit(1);
}

const app = createMcpExpressApp(ALLOWED_HOSTS.length ? { host: HOST, allowedHosts: ALLOWED_HOSTS } : { host: HOST });
app.disable("x-powered-by");

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

async function authenticate(req: Request): Promise<Principal | null> {
  const h = req.headers.authorization ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (!m) return null;
  const tok = m[1].trim();
  const def = TOKENS.find((t) => safeEqual(t.token, tok));
  if (def) return { component: def.component, scopes: def.scopes, transport: "http" };
  // Clientes externos (Claude, ChatGPT…) dados de alta en el panel: token propio, hash en BD, revocable
  const ext = await authenticateMcpClient(tok).catch(() => null);
  return ext ? { component: ext.component, scopes: ext.scopes as Scope[], transport: "http" } : null;
}

app.get("/health", async (_req, res) => {
  const chain = await verifyEventChainCached(60_000);
  res.json({ status: "ok", service: "huequitas-trust-mcp", chain_ok: chain.ok, events: chain.checked, time: new Date().toISOString() });
});

app.post("/mcp", async (req: Request, res: Response) => {
  const principal = await authenticate(req);
  if (!principal) {
    await logMcpRequest({
      mcp_request_id: newMcpRequestId(), requesting_component: "desconocido", transport: "http",
      operation: String((req.body as { method?: string })?.method ?? "unknown"), resources_accessed: [], params: { ip_hint: "omitida" },
      status: "denied", duration_ms: 0, error: "Token ausente o inválido",
    });
    res.status(401).set("WWW-Authenticate", 'Bearer realm="huequitas-mcp"').json({ jsonrpc: "2.0", error: { code: -32001, message: "No autorizado" }, id: null });
    return;
  }
  const server = buildServer(principal);
  try {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("[mcp] error", error);
    if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Error interno" }, id: null });
  }
});

const notAllowed = (_req: Request, res: Response) => { res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Método no permitido" }, id: null }); };
app.get("/mcp", notAllowed);
app.delete("/mcp", notAllowed);

app.listen(PORT, HOST, () => {
  console.log(`[mcp] Huequitas Trust MCP escuchando en http://${HOST}:${PORT}/mcp`);
  console.log(`[mcp] Componentes autorizados: ${TOKENS.map((t) => `${t.component} (${t.scopes.join(", ")})`).join(" · ")}`);
});
