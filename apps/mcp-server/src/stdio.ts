/**
 * Transporte stdio para clientes MCP locales (p. ej. Claude Desktop / Claude Code).
 * La identidad y los alcances se fijan por configuración del proceso, no por el cliente.
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildServer, type Scope } from "./server.ts";

const allowed: Scope[] = ["read:basic", "read:forensic", "read:profile", "write:review_queue"];
const scopes = (process.env.MCP_STDIO_SCOPES ?? "read:basic,read:profile")
  .split(",").map((s) => s.trim()).filter((s): s is Scope => (allowed as string[]).includes(s));

const server = buildServer({ component: process.env.MCP_STDIO_COMPONENT ?? "asistente-local", scopes, transport: "stdio" });
await server.connect(new StdioServerTransport());
console.error(`[mcp-stdio] listo · alcances: ${scopes.join(", ")}`);
