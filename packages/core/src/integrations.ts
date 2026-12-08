/**
 * Integraciones configurables desde el panel:
 *  1) Clientes MCP externos (Claude, ChatGPT u otros asistentes) con token propio, alcances mínimos y revocación.
 *     Solo se guarda el SHA-256 del token (se muestra una única vez al crearlo).
 *  2) Proveedor de IA para la extracción de señales textuales (Anthropic Claude / OpenAI ChatGPT / heurística local).
 *     La clave de API se guarda cifrada (AES-256-GCM) y nunca vuelve al navegador.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { decrypt, encrypt, sha256 } from "./crypto.ts";
import { all, get, run } from "./db.ts";
import { recordCustody } from "./events.ts";

// ---------------------------------------------------------------------------
// Clientes MCP externos
// ---------------------------------------------------------------------------
export const MCP_CLIENT_SCOPES = ["read:basic", "read:profile", "read:forensic", "write:review_queue"] as const;
export type McpClientScope = (typeof MCP_CLIENT_SCOPES)[number];
export const MCP_PROVIDERS = { claude: "Claude (Anthropic)", chatgpt: "ChatGPT (OpenAI)", other: "Otro cliente MCP" } as const;

export interface McpClient {
  client_id: string; name: string; provider: keyof typeof MCP_PROVIDERS; scopes: McpClientScope[]; token_prefix: string;
  status: "active" | "revoked"; created_by: string; created_at: string; last_used_at: string | null; revoked_at: string | null;
}

const NewClient = z.object({
  name: z.string().trim().min(2).max(60),
  provider: z.enum(["claude", "chatgpt", "other"]),
  scopes: z.array(z.enum(MCP_CLIENT_SCOPES)).min(1),
});

const TOKEN_PREFIX = "hqt_";

export async function createMcpClient(input: unknown, actor: string): Promise<{ ok: true; client: McpClient; token: string } | { ok: false; error: string }> {
  const p = NewClient.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const scopes = [...new Set(["read:basic", ...p.data.scopes])] as McpClientScope[];
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const client_id = randomUUID(), now = new Date().toISOString();
  await run(`INSERT INTO mcp_clients(client_id,name,provider,scopes,token_hash,token_prefix,status,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    client_id, p.data.name, p.data.provider, JSON.stringify(scopes), sha256(token), token.slice(0, 10), "active", actor, now);
  await recordCustody(null, null, actor, "configuracion_mcp", `Alta de cliente MCP "${p.data.name}" (${p.data.provider}) con alcances ${scopes.join(", ")}`);
  const client = (await listMcpClients()).find((c) => c.client_id === client_id)!;
  return { ok: true, client, token };
}

export async function listMcpClients(): Promise<McpClient[]> {
  const rows = await all<Record<string, unknown>>("SELECT * FROM mcp_clients ORDER BY created_at DESC");
  return rows.map((r) => ({ ...(r as unknown as McpClient), scopes: JSON.parse(String(r.scopes)) }));
}

export async function revokeMcpClient(clientId: string, actor: string): Promise<boolean> {
  const c = await get<{ name: string; status: string }>("SELECT name, status FROM mcp_clients WHERE client_id=?", clientId);
  if (!c || c.status !== "active") return false;
  await run("UPDATE mcp_clients SET status='revoked', revoked_at=? WHERE client_id=?", new Date().toISOString(), clientId);
  await recordCustody(null, null, actor, "configuracion_mcp", `Revocación del cliente MCP "${c.name}"`);
  return true;
}

const lastTouch = new Map<string, number>();
/** Autentica un token de cliente externo (comparación por hash; actualiza last_used_at como máximo 1 vez/min). */
export async function authenticateMcpClient(token: string): Promise<{ component: string; scopes: McpClientScope[] } | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length < 40) return null;
  const r = await get<{ client_id: string; name: string; provider: string; scopes: string }>(
    "SELECT client_id, name, provider, scopes FROM mcp_clients WHERE token_hash=? AND status='active'", sha256(token));
  if (!r) return null;
  const now = Date.now();
  if ((lastTouch.get(r.client_id) ?? 0) < now - 60_000) {
    lastTouch.set(r.client_id, now);
    await run("UPDATE mcp_clients SET last_used_at=? WHERE client_id=?", new Date(now).toISOString(), r.client_id).catch(() => {});
  }
  return { component: `${r.provider}:${r.name}`, scopes: JSON.parse(r.scopes) };
}

// ---------------------------------------------------------------------------
// Proveedor de IA
// ---------------------------------------------------------------------------
export const AI_PROVIDERS = { local: "Heurística local (sin IA externa)", anthropic: "Claude (Anthropic API)", openai: "ChatGPT (OpenAI API)" } as const;
export type AiProvider = keyof typeof AI_PROVIDERS;
export const AI_DEFAULT_MODELS: Record<AiProvider, string> = { local: "", anthropic: "claude-opus-5-5", openai: "gpt-5" };

export interface AiConfig { provider: AiProvider; model: string; api_key?: string; updated_by?: string; updated_at?: string }

const AiConfigSchema = z.object({
  provider: z.enum(["local", "anthropic", "openai"]),
  model: z.string().trim().max(80).regex(/^[A-Za-z0-9._:\-/]*$/, "nombre de modelo inválido").optional().default(""),
  api_key: z.string().trim().max(400).optional(),
});

let aiCache: { at: number; cfg: AiConfig } | null = null;

/** Configuración efectiva: la del panel (BD) y, si no existe, la de variables de entorno. */
export async function getAiConfig(): Promise<AiConfig> {
  if (aiCache && Date.now() - aiCache.at < 30_000) return aiCache.cfg;
  let cfg: AiConfig;
  const row = await get<{ value: string }>("SELECT value FROM settings WHERE key='ai_config'").catch(() => undefined);
  if (row?.value) {
    cfg = JSON.parse(decrypt(row.value)) as AiConfig;
  } else {
    const forced = process.env.AI_PROVIDER as AiProvider | undefined;
    const provider: AiProvider = forced === "local" ? "local" : process.env.ANTHROPIC_API_KEY ? "anthropic" : process.env.OPENAI_API_KEY ? "openai" : "local";
    cfg = { provider, model: provider === "openai" ? process.env.OPENAI_MODEL ?? AI_DEFAULT_MODELS.openai : process.env.AI_MODEL ?? AI_DEFAULT_MODELS.anthropic };
  }
  if (!cfg.api_key) cfg.api_key = cfg.provider === "anthropic" ? process.env.ANTHROPIC_API_KEY : cfg.provider === "openai" ? process.env.OPENAI_API_KEY : undefined;
  if (!cfg.model) cfg.model = AI_DEFAULT_MODELS[cfg.provider];
  aiCache = { at: Date.now(), cfg };
  return cfg;
}

/** Vista segura para el panel (sin la clave). */
export async function aiConfigView(): Promise<{ provider: AiProvider; model: string; key_set: boolean; key_hint: string | null; source: "panel" | "entorno"; updated_by?: string; updated_at?: string }> {
  const row = await get<{ value: string }>("SELECT value FROM settings WHERE key='ai_config'").catch(() => undefined);
  const c = await getAiConfig();
  return { provider: c.provider, model: c.model, key_set: !!c.api_key, key_hint: c.api_key ? `…${c.api_key.slice(-4)}` : null, source: row ? "panel" : "entorno", updated_by: c.updated_by, updated_at: c.updated_at };
}

export async function saveAiConfig(input: unknown, actor: string): Promise<{ ok: boolean; error?: string }> {
  const p = AiConfigSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues.map((i) => i.message).join("; ") };
  const prevRow = await get<{ value: string }>("SELECT value FROM settings WHERE key='ai_config'");
  const prev = prevRow ? (JSON.parse(decrypt(prevRow.value)) as AiConfig) : null;
  const keep = prev && prev.provider === p.data.provider ? prev.api_key : undefined;
  const cfg: AiConfig = { provider: p.data.provider, model: p.data.model || AI_DEFAULT_MODELS[p.data.provider], api_key: p.data.api_key || keep, updated_by: actor, updated_at: new Date().toISOString() };
  if (cfg.provider === "local") delete cfg.api_key;
  await run("INSERT INTO settings(key,value) VALUES ('ai_config',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", encrypt(JSON.stringify(cfg)));
  aiCache = null;
  await recordCustody(null, null, actor, "configuracion_ia", `Proveedor de IA: ${cfg.provider}${cfg.model ? ` (${cfg.model})` : ""}${cfg.api_key ? ", clave cifrada" : ""}`);
  return { ok: true };
}
