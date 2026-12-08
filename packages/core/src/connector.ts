/**
 * Conector con la base de datos de Huequitas.com (usuarios, negocios y reseñas reales).
 *
 * Diseño de seguridad:
 *  - Solo lectura: la sesión externa se abre en modo READ ONLY (PostgreSQL: default_transaction_read_only;
 *    MySQL: SESSION TRANSACTION READ ONLY). Se recomienda además un usuario de BD con permisos SELECT.
 *  - La cadena de conexión se guarda cifrada (AES-256-GCM) y nunca se devuelve al navegador (se enmascara).
 *  - Los nombres de tabla/columna se validan con lista blanca de caracteres y se citan; los valores van parametrizados.
 *  - Los registros importados entran a la MISMA cadena SHA-256 como eventos con fuente "huequitas-db":
 *      usuario  → auth.register (marca temporal = fecha de alta real)
 *      reseña   → review.create / review.edit / review.delete (marca temporal real)
 *    Los identificadores se seudonimizan con HMAC y la identidad (nombre/correo) va cifrada a la bóveda.
 *  - Importación incremental por cursor (marca temporal, id) e idempotente (event_id determinista).
 */
import { z } from "zod";
import { createHash } from "node:crypto";
import pg from "pg";
import { decrypt, encrypt, pseudonymize } from "./crypto.ts";
import { get, run } from "./db.ts";
import { ingestEvent, recordCustody } from "./events.ts";

const IDENT = z.string().trim().regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/, "identificador SQL inválido");
const OPT_IDENT = z.union([IDENT, z.literal(""), z.null()]).optional().transform((v) => (v ? v : null));

export const ConnectorConfigSchema = z.object({
  engine: z.enum(["postgres", "mysql"]),
  url: z.string().trim().max(1000).optional(),
  ssl: z.enum(["disable", "require", "no-verify"]).default("require"),
  schema: z.union([IDENT, z.literal(""), z.null()]).optional().transform((v) => v || null),
  users: z.object({ table: IDENT, id: IDENT, created_at: IDENT, name: OPT_IDENT, email: OPT_IDENT, ip: OPT_IDENT, last_seen: OPT_IDENT, banned_until: OPT_IDENT }),
  reviews: z.object({
    table: IDENT, id: IDENT, user_id: IDENT, business_id: IDENT, rating: IDENT, text: IDENT, created_at: IDENT,
    updated_at: OPT_IDENT, deleted_at: OPT_IDENT, status: OPT_IDENT, deleted_value: z.string().trim().max(40).optional().default("deleted"),
  }),
  businesses: z.object({
    table: OPT_IDENT, id: OPT_IDENT, name: OPT_IDENT, category: OPT_IDENT, zone: OPT_IDENT,
    // Si la categoría es una clave foránea (p. ej. category_id), tabla y columna de la que se toma el nombre
    category_table: OPT_IDENT, category_label: OPT_IDENT,
    active: OPT_IDENT, // disponibilidad pública del negocio (Laravel: is_active; false al vencer el plan)
  }).optional(),
  batch_size: z.coerce.number().int().min(50).max(2000).default(500),
  max_rows_per_sync: z.coerce.number().int().min(100).max(200000).default(20000),
  auto_sync_minutes: z.coerce.number().int().min(0).max(1440).default(15),
  auto_analyze: z.boolean().default(true),
});
export type ConnectorConfig = z.infer<typeof ConnectorConfigSchema>;

/** Mapeo propuesto por defecto (editable en Configuración). */
export const DEFAULT_MAPPING = {
  engine: "postgres", ssl: "require", schema: "public",
  users: { table: "users", id: "id", created_at: "created_at", name: "name", email: "email" },
  reviews: { table: "reviews", id: "id", user_id: "user_id", business_id: "business_id", rating: "rating", text: "comment", created_at: "created_at", updated_at: "updated_at", deleted_at: "deleted_at", status: "", deleted_value: "deleted" },
  businesses: { table: "businesses", id: "id", name: "name", category: "category", zone: "city" },
  batch_size: 500, max_rows_per_sync: 20000, auto_sync_minutes: 15, auto_analyze: true,
} as const;

/**
 * Mapeo de la aplicación real Huequitas.com (Laravel 11 + MySQL, proyecto HuequiFull):
 *  users(id, name, email, created_at) · reviews(id, user_id, business_id, rating, comment, is_hidden, created_at, updated_at)
 *  businesses(id, name, category_id, city). Las reseñas no tienen borrado lógico: is_hidden = 1 (ocultada por moderación)
 *  se registra como review.delete; los borrados físicos (ON DELETE CASCADE) no son observables desde una réplica de lectura.
 *  Laravel guarda las marcas temporales en APP_TIMEZONE = UTC.
 */
export const HUEQUITAS_LARAVEL_MAPPING = {
  engine: "mysql", ssl: "no-verify", schema: "",
  users: { table: "users", id: "id", created_at: "created_at", name: "name", email: "email", ip: "registration_ip", last_seen: "last_seen", banned_until: "banned_until" },
  reviews: { table: "reviews", id: "id", user_id: "user_id", business_id: "business_id", rating: "rating", text: "comment", created_at: "created_at", updated_at: "updated_at", deleted_at: "", status: "is_hidden", deleted_value: "1" },
  businesses: { table: "businesses", id: "id", name: "name", category: "category_id", zone: "city", category_table: "categories", category_label: "name", active: "is_active" },
  batch_size: 500, max_rows_per_sync: 20000, auto_sync_minutes: 15, auto_analyze: true,
} as const;

const ID = "huequitas";

export function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = "****";
    return u.toString();
  } catch { return "(cadena de conexión no válida)"; }
}

export interface ConnectorState {
  configured: boolean;
  enabled: boolean;
  config: (Omit<ConnectorConfig, "url"> & { url_masked: string; host: string | null; private_network: boolean }) | null;
  cursor_users: string | null;
  cursor_reviews: string | null;
  last_sync_at: string | null;
  last_status: string | null;
  last_result: SyncResult | null;
  updated_by: string | null;
  updated_at: string | null;
}

/** Cadena provista por variable de entorno (Railway): nunca se muestra; tiene prioridad la guardada en el panel. */
const envUrl = () => process.env.HUEQUITAS_DB_URL?.trim() || undefined;

async function loadStored(): Promise<{ cfg: ConnectorConfig; row: Record<string, unknown> } | null> {
  const row = await get<Record<string, unknown>>("SELECT * FROM connectors WHERE connector_id=?", ID);
  return row ? { cfg: ConnectorConfigSchema.parse(JSON.parse(decrypt(String(row.config_enc)))), row } : null;
}

export async function loadConnector(): Promise<{ cfg: ConnectorConfig; row: Record<string, unknown> } | null> { return loadRaw(); }

async function loadRaw(): Promise<{ cfg: ConnectorConfig; row: Record<string, unknown> } | null> {
  let row = await get<Record<string, unknown>>("SELECT * FROM connectors WHERE connector_id=?", ID);
  if (!row && envUrl()) {
    // Primer arranque con HUEQUITAS_DB_URL: se registra el conector con el mapeo de la aplicación Laravel real.
    const url = envUrl()!;
    const base = /^mysql/i.test(url) ? HUEQUITAS_LARAVEL_MAPPING : { ...DEFAULT_MAPPING, ssl: process.env.HUEQUITAS_DB_SSL ?? "require" };
    await saveConnectorConfig({ ...base, ssl: process.env.HUEQUITAS_DB_SSL ?? base.ssl, url }, "sistema:HUEQUITAS_DB_URL", process.env.HUEQUITAS_DB_AUTOSYNC !== "0");
    row = await get<Record<string, unknown>>("SELECT * FROM connectors WHERE connector_id=?", ID);
  }
  if (!row) return null;
  const cfg = ConnectorConfigSchema.parse(JSON.parse(decrypt(String(row.config_enc))));
  // Conector creado automáticamente con el mapeo Laravel: incorpora las columnas añadidas en versiones posteriores
  // (actividad, suspensión, disponibilidad) sin pisar lo que ya estaba configurado.
  if (String(row.updated_by ?? "").startsWith("sistema:") && cfg.engine === "mysql") {
    const M = HUEQUITAS_LARAVEL_MAPPING;
    cfg.users.last_seen ??= M.users.last_seen; cfg.users.banned_until ??= M.users.banned_until;
    if (cfg.businesses) cfg.businesses.active ??= M.businesses.active;
  }
  // Si el conector se creó desde la variable de entorno, la variable manda (rotación de credenciales en Railway).
  if (!cfg.url || (envUrl() && String(row.updated_by ?? "").startsWith("sistema:"))) cfg.url = envUrl() ?? cfg.url;
  return { cfg, row };
}

export async function connectorState(): Promise<ConnectorState> {
  const r = await loadRaw();
  if (!r) return { configured: false, enabled: false, config: null, cursor_users: null, cursor_reviews: null, last_sync_at: null, last_status: null, last_result: null, updated_by: null, updated_at: null };
  const { url, ...rest } = r.cfg;
  let host: string | null = null;
  try { host = url ? new URL(url).hostname : null; } catch { /* inválida */ }
  return {
    configured: true, enabled: Number(r.row.enabled) === 1,
    config: { ...rest, url_masked: url ? maskUrl(url) : "", host, private_network: !!host && (host.endsWith(".railway.internal") || host === "localhost" || host === "127.0.0.1") },
    cursor_users: (r.row.cursor_users as string) ?? null, cursor_reviews: (r.row.cursor_reviews as string) ?? null,
    last_sync_at: (r.row.last_sync_at as string) ?? null, last_status: (r.row.last_status as string) ?? null,
    last_result: r.row.last_result ? JSON.parse(String(r.row.last_result)) : null,
    updated_by: (r.row.updated_by as string) ?? null, updated_at: (r.row.updated_at as string) ?? null,
  };
}

/** Guarda la configuración (cifrada). Si la URL llega vacía se conserva la anterior. */
export async function saveConnectorConfig(input: unknown, actor: string, enabled: boolean): Promise<{ ok: boolean; error?: string }> {
  const parsed = ConnectorConfigSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const cfg = parsed.data;
  const prev = await loadStored();
  if (!cfg.url) cfg.url = prev?.cfg.url ?? envUrl();
  if (!cfg.url) return { ok: false, error: "Indique la cadena de conexión." };
  if (!/^(postgres(ql)?|mysql):\/\//i.test(cfg.url)) return { ok: false, error: "La cadena debe comenzar con postgresql:// o mysql://" };
  if (cfg.engine === "postgres" !== /^postgres/i.test(cfg.url)) return { ok: false, error: "El motor no coincide con la cadena de conexión." };
  const now = new Date().toISOString();
  const mappingChanged = prev && JSON.stringify({ ...prev.cfg, url: undefined }) !== JSON.stringify({ ...cfg, url: undefined });
  await run(`INSERT INTO connectors(connector_id,engine,config_enc,enabled,updated_by,updated_at) VALUES (?,?,?,?,?,?)
             ON CONFLICT(connector_id) DO UPDATE SET engine=excluded.engine, config_enc=excluded.config_enc, enabled=excluded.enabled,
             updated_by=excluded.updated_by, updated_at=excluded.updated_at`, ID, cfg.engine, encrypt(JSON.stringify(cfg)), enabled ? 1 : 0, actor, now);
  if (mappingChanged && prev && prev.cfg.url !== cfg.url) await run("UPDATE connectors SET cursor_users=NULL, cursor_reviews=NULL WHERE connector_id=?", ID);
  await recordCustody(null, null, actor, "configuracion_conector", `Conector Huequitas.com (${cfg.engine}, ${maskUrl(cfg.url)}) ${enabled ? "habilitado" : "deshabilitado"}`);
  return { ok: true };
}

export async function resetConnectorCursor(actor: string): Promise<void> {
  await run("UPDATE connectors SET cursor_users=NULL, cursor_reviews=NULL WHERE connector_id=?", ID);
  await recordCustody(null, null, actor, "configuracion_conector", "Reinicio del cursor de sincronización (reimportación idempotente)");
}

// ---------------------------------------------------------------------------
// Cliente externo de solo lectura
// ---------------------------------------------------------------------------
type ExtRow = Record<string, unknown>;
export interface Ext { engine: "postgres" | "mysql"; q(sql: string, params?: unknown[]): Promise<ExtRow[]>; exec(sql: string, params?: unknown[]): Promise<number>; close(): Promise<void>; ph(i: number): string; id(name: string): string; table(name: string): string; asText(expr: string): string }

/** Abre una sesión externa. Por defecto READ ONLY; `write` solo lo usa el ejecutor de moderación (sentencias en lista blanca). */
export async function openExternal(cfg: ConnectorConfig, write = false): Promise<Ext> {
  if (!cfg.url) throw new Error("Conector sin cadena de conexión");
  if (cfg.engine === "postgres") {
    const ssl = cfg.ssl === "disable" ? false : cfg.ssl === "no-verify" ? { rejectUnauthorized: false } : { rejectUnauthorized: true };
    const c = new pg.Client({ connectionString: cfg.url, ssl, connectionTimeoutMillis: 10_000, statement_timeout: 60_000, application_name: "huequitas-trust-sync" } as pg.ClientConfig);
    await c.connect();
    if (!write) await c.query("SET default_transaction_read_only = on");
    const qi = (n: string) => `"${n}"`;
    return {
      engine: "postgres",
      q: async (sql, params = []) => (await c.query(sql, params)).rows,
      exec: async (sql, params = []) => (await c.query(sql, params)).rowCount ?? 0,
      close: async () => { await c.end().catch(() => {}); },
      ph: (i) => `$${i}`, id: qi, table: (n) => (cfg.schema ? `${qi(cfg.schema)}.${qi(n)}` : qi(n)), asText: (e) => `CAST(${e} AS TEXT)`,
    };
  }
  const mysql = await import("mysql2/promise");
  const conn = await mysql.createConnection({
    uri: cfg.url, timezone: "Z", connectTimeout: 10_000, dateStrings: false, supportBigNumbers: true, bigNumberStrings: true,
    ssl: cfg.ssl === "disable" ? undefined : { rejectUnauthorized: cfg.ssl === "require" },
  });
  if (!write) await conn.query("SET SESSION TRANSACTION READ ONLY");
  const qi = (n: string) => `\`${n}\``;
  return {
    engine: "mysql",
    q: async (sql, params = []) => (await conn.query(sql, params))[0] as ExtRow[],
    exec: async (sql, params = []) => Number(((await conn.query(sql, params))[0] as { affectedRows?: number }).affectedRows ?? 0),
    close: async () => { await conn.end().catch(() => {}); },
    ph: () => "?", id: qi, table: (n) => (cfg.schema ? `${qi(cfg.schema)}.${qi(n)}` : qi(n)), asText: (e) => `CAST(${e} AS CHAR)`,
  };
}

/** Descubre tablas y columnas visibles para ayudar al mapeo (solo metadatos). */
export async function discoverSchema(cfgInput?: unknown): Promise<{ ok: boolean; tables?: Record<string, string[]>; error?: string }> {
  const cfg = await resolveConfig(cfgInput);
  if (!cfg) return { ok: false, error: "Conector no configurado" };
  let ext: Ext | null = null;
  try {
    ext = await openExternal(cfg);
    const rows = ext.engine === "postgres"
      ? await ext.q("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = $1 ORDER BY table_name, ordinal_position", [cfg.schema ?? "public"])
      : await ext.q("SELECT table_name AS table_name, column_name AS column_name FROM information_schema.columns WHERE table_schema = DATABASE() ORDER BY table_name, ordinal_position");
    const tables: Record<string, string[]> = {};
    for (const r of rows) {
      const t = String(r.table_name ?? r.TABLE_NAME), c = String(r.column_name ?? r.COLUMN_NAME);
      (tables[t] ??= []).push(c);
      if (Object.keys(tables).length > 300) break;
    }
    return { ok: true, tables };
  } catch (e) {
    return { ok: false, error: sanitizeError(e) };
  } finally { await ext?.close(); }
}

export interface TestResult { ok: boolean; latency_ms: number; engine?: string; server_version?: string; counts?: Record<string, number>; missing_columns?: string[]; error?: string }

/** Prueba la conexión y valida que las tablas/columnas mapeadas existan. No devuelve datos personales. */
export async function testConnector(cfgInput?: unknown): Promise<TestResult> {
  const started = Date.now();
  const cfg = await resolveConfig(cfgInput);
  if (!cfg) return { ok: false, latency_ms: 0, error: "Conector no configurado" };
  let ext: Ext | null = null;
  try {
    ext = await openExternal(cfg);
    const ver = ext.engine === "postgres" ? (await ext.q("SHOW server_version"))[0]?.server_version : (await ext.q("SELECT VERSION() AS v"))[0]?.v;
    const disc = await discoverSchema(cfg);
    const tables = disc.tables ?? {};
    const missing: string[] = [];
    const need = (t: string | null | undefined, cols: (string | null | undefined)[]) => {
      if (!t) return;
      if (!tables[t]) { missing.push(`${t} (tabla)`); return; }
      for (const c of cols) if (c && !tables[t].includes(c)) missing.push(`${t}.${c}`);
    };
    need(cfg.users.table, [cfg.users.id, cfg.users.created_at, cfg.users.name, cfg.users.email, cfg.users.ip, cfg.users.last_seen, cfg.users.banned_until]);
    need(cfg.reviews.table, [cfg.reviews.id, cfg.reviews.user_id, cfg.reviews.business_id, cfg.reviews.rating, cfg.reviews.text, cfg.reviews.created_at, cfg.reviews.updated_at, cfg.reviews.deleted_at, cfg.reviews.status]);
    if (cfg.businesses?.table) need(cfg.businesses.table, [cfg.businesses.id, cfg.businesses.name, cfg.businesses.category, cfg.businesses.zone, cfg.businesses.active]);
    const counts: Record<string, number> = {};
    if (!missing.length) {
      counts.usuarios = Number((await ext.q(`SELECT COUNT(*) AS n FROM ${ext.table(cfg.users.table)}`))[0]?.n ?? 0);
      counts.reseñas = Number((await ext.q(`SELECT COUNT(*) AS n FROM ${ext.table(cfg.reviews.table)}`))[0]?.n ?? 0);
      if (cfg.businesses?.table) counts.negocios = Number((await ext.q(`SELECT COUNT(*) AS n FROM ${ext.table(cfg.businesses.table)}`))[0]?.n ?? 0);
    }
    return { ok: missing.length === 0, latency_ms: Date.now() - started, engine: cfg.engine, server_version: String(ver ?? ""), counts, missing_columns: missing, error: missing.length ? "Faltan tablas o columnas del mapeo" : undefined };
  } catch (e) {
    return { ok: false, latency_ms: Date.now() - started, error: sanitizeError(e) };
  } finally { await ext?.close(); }
}

async function resolveConfig(input?: unknown): Promise<ConnectorConfig | null> {
  if (input && typeof input === "object" && "engine" in (input as object)) {
    const p = ConnectorConfigSchema.parse(input);
    if (!p.url) p.url = (await loadRaw())?.cfg.url ?? envUrl();
    return p;
  }
  return (await loadRaw())?.cfg ?? null;
}

function sanitizeError(e: unknown): string {
  return String((e as Error)?.message ?? e).replace(/(postgres(ql)?|mysql):\/\/[^\s]+/gi, "[url]").replace(/password[^\s,]*/gi, "password=[oculto]").slice(0, 300);
}

// ---------------------------------------------------------------------------
// Sincronización incremental → cadena de eventos
// ---------------------------------------------------------------------------
export interface SyncResult {
  started_at: string; finished_at: string; duration_ms: number;
  users_imported: number; reviews_created: number; reviews_edited: number; reviews_deleted: number;
  skipped: number; duplicates: number; errors: number; more_pending: boolean; error?: string;
  businesses_refreshed?: number; users_refreshed?: number;
}

/** Compara el estado con el valor configurado tolerando booleanos (1/true, 0/false) entre MySQL y PostgreSQL. */
function statusMatches(v: unknown, target: string): boolean {
  const norm = (x: string) => (x === "true" || x === "t" ? "1" : x === "false" || x === "f" ? "0" : x);
  return norm(String(v ?? "").toLowerCase()) === norm(target.toLowerCase());
}

export const safeRef = (prefix: string, raw: unknown) => {
  const s = String(raw);
  return /^[\w@.\-:]{1,100}$/.test(s) ? `${prefix}${s}` : `${prefix}h${createHash("sha256").update(s).digest("hex").slice(0, 24)}`;
};
/** UUID determinista (variante RFC 4122, versión 5) para idempotencia de la importación. */
function detUuid(key: string): string {
  const h = createHash("sha256").update(`huequitas-db|${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const toIso = (v: unknown): string | null => {
  if (v === null || v === undefined || v === "") return null;
  const d = v instanceof Date ? v : new Date(String(v).replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? "" : "Z"));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
};
const day = (iso: string) => iso.slice(0, 10).replace(/-/g, "");

let running: Promise<SyncResult> | null = null;

export function syncHuequitas(actor = "sistema"): Promise<SyncResult> {
  running ??= doSync(actor).finally(() => { running = null; });
  return running;
}

async function doSync(actor: string): Promise<SyncResult> {
  const started = new Date();
  const res: SyncResult = { started_at: started.toISOString(), finished_at: "", duration_ms: 0, users_imported: 0, reviews_created: 0, reviews_edited: 0, reviews_deleted: 0, skipped: 0, duplicates: 0, errors: 0, more_pending: false };
  const raw = await loadRaw();
  if (!raw) return { ...res, error: "Conector no configurado" };
  const cfg = raw.cfg;
  let curU = parseCursor(raw.row.cursor_users as string | null);
  let curR = parseCursor(raw.row.cursor_reviews as string | null);
  await run("UPDATE connectors SET last_status='running' WHERE connector_id=?", ID);
  let ext: Ext | null = null;
  const ingest = async (ev: Parameters<typeof ingestEvent>[0], ip?: string) => {
    try { await ingestEvent(ev, { source: "huequitas-db", ip }); return true; }
    catch (e) {
      if (/unique|duplicate|UNIQUE constraint/i.test(String((e as Error).message))) { res.duplicates++; return false; }
      res.errors++; return false;
    }
  };
  try {
    ext = await openExternal(cfg);
    const U = cfg.users, R = cfg.reviews, B = cfg.businesses;
    let budget = cfg.max_rows_per_sync;

    // 1) Usuarios (alta real ⇒ antigüedad de cuenta x₄)
    const userSql = (n: number) => `SELECT ${ext!.id(U.id)} AS id, ${ext!.id(U.created_at)} AS created_at, ${ext!.asText(ext!.id(U.created_at))} AS cursor_txt${U.name ? `, ${ext!.id(U.name)} AS name` : ""}${U.email ? `, ${ext!.id(U.email)} AS email` : ""}${U.ip ? `, ${ext!.id(U.ip)} AS ip` : ""}
      FROM ${ext!.table(U.table)} WHERE ${ext!.id(U.created_at)} IS NOT NULL AND (${ext!.id(U.created_at)} > ${ext!.ph(1)} OR (${ext!.id(U.created_at)} = ${ext!.ph(2)} AND ${ext!.asText(ext!.id(U.id))} > ${ext!.ph(3)}))
      ORDER BY ${ext!.id(U.created_at)}, ${ext!.asText(ext!.id(U.id))} LIMIT ${n}`;
    while (budget > 0) {
      const rows = await ext.q(userSql(Math.min(cfg.batch_size, budget)), [curU.ts, curU.ts, curU.id]);
      if (!rows.length) break;
      for (const r of rows) {
        const ts = toIso(r.created_at);
        if (!ts) { res.skipped++; continue; }
        const ok = await ingest({
          event_id: detUuid(`u|${r.id}`), type: "auth.register", ts, session_token: `hqdb-${day(ts)}-${safeRef("u", r.id).slice(0, 80).replace(/[^\w-]/g, "_")}`,
          user_ref: safeRef("hq:u:", r.id), data: { name: r.name ? String(r.name).slice(0, 120) : null, email: r.email ? String(r.email).slice(0, 190) : null },
        }, r.ip ? String(r.ip).slice(0, 45) : undefined); // IP de registro ⇒ solo prefijo de red seudonimizado (net_hash), alimenta Sr de x₈
        if (ok) res.users_imported++;
        curU = { ts: String(r.cursor_txt), id: String(r.id) };
      }
      budget -= rows.length;
      await run("UPDATE connectors SET cursor_users=? WHERE connector_id=?", JSON.stringify(curU), ID);
      if (rows.length < cfg.batch_size) break;
    }

    // 2) Reseñas (creación, edición y eliminación con su marca temporal real)
    const cursorExpr = R.updated_at ? `COALESCE(${ext.id(R.updated_at)}, ${ext.id(R.created_at)})` : ext.id(R.created_at);
    const cols = [
      `${ext.id(R.id)} AS id`, `${ext.id(R.user_id)} AS user_id`, `${ext.id(R.business_id)} AS business_id`, `${ext.id(R.rating)} AS rating`,
      `${ext.id(R.text)} AS text`, `${ext.id(R.created_at)} AS created_at`, `${ext.asText(cursorExpr)} AS cursor_txt`,
      R.updated_at ? `${ext.id(R.updated_at)} AS updated_at` : null, R.deleted_at ? `${ext.id(R.deleted_at)} AS deleted_at` : null,
      R.status ? `${ext.asText(ext.id(R.status))} AS status` : null,
    ].filter(Boolean).join(", ");
    const revSql = (n: number) => `SELECT ${cols} FROM ${ext!.table(R.table)} WHERE ${ext!.id(R.created_at)} IS NOT NULL AND (${cursorExpr} > ${ext!.ph(1)} OR (${cursorExpr} = ${ext!.ph(2)} AND ${ext!.asText(ext!.id(R.id))} > ${ext!.ph(3)}))
      ORDER BY ${cursorExpr}, ${ext!.asText(ext!.id(R.id))} LIMIT ${n}`;
    const bizCache = new Map<string, { name: string; category: string; zone: string }>();
    const loadBusinesses = async (ids: string[]) => {
      const need = [...new Set(ids)].filter((i) => !bizCache.has(i));
      if (!need.length || !B?.table || !B.id) return;
      const sel = [`${ext!.asText(ext!.id(B.id))} AS id`, B.name ? `${ext!.id(B.name)} AS name` : null, B.category ? `${ext!.id(B.category)} AS category` : null, B.zone ? `${ext!.id(B.zone)} AS zone` : null].filter(Boolean).join(", ");
      const rows = await ext!.q(`SELECT ${sel} FROM ${ext!.table(B.table)} WHERE ${ext!.asText(ext!.id(B.id))} IN (${need.map((_, i) => ext!.ph(i + 1)).join(",")})`, need);
      if (B.category && B.category_table && B.category_label) {
        const catIds = [...new Set(rows.map((b) => b.category).filter((c) => c !== null && c !== undefined).map(String))];
        if (catIds.length) {
          const cats = await ext!.q(`SELECT ${ext!.asText(ext!.id("id"))} AS id, ${ext!.id(B.category_label)} AS label FROM ${ext!.table(B.category_table)} WHERE ${ext!.asText(ext!.id("id"))} IN (${catIds.map((_, i) => ext!.ph(i + 1)).join(",")})`, catIds).catch(() => []);
          const byId = new Map(cats.map((c) => [String(c.id), String(c.label ?? "")]));
          for (const b of rows) if (b.category !== null && b.category !== undefined && byId.get(String(b.category))) b.category = byId.get(String(b.category));
        }
      }
      for (const b of rows) bizCache.set(String(b.id), { name: String(b.name ?? `Negocio ${b.id}`).slice(0, 120), category: String(b.category ?? "general").slice(0, 60), zone: String(b.zone ?? "Ecuador").slice(0, 60) });
    };
    const ensureUser = async (uid: unknown, ts: string) => {
      const ref = safeRef("hq:u:", uid);
      if (await get("SELECT 1 AS x FROM users WHERE user_hash=?", pseudonymize("usr", ref))) return;
      const rows = await ext!.q(`SELECT ${ext!.id(U.created_at)} AS created_at FROM ${ext!.table(U.table)} WHERE ${ext!.asText(ext!.id(U.id))} = ${ext!.ph(1)}`, [String(uid)]);
      const regTs = toIso(rows[0]?.created_at) ?? ts;
      if (await ingest({ event_id: detUuid(`u|${uid}`), type: "auth.register", ts: regTs, session_token: `hqdb-${day(regTs)}-${ref.slice(0, 80).replace(/[^\w-]/g, "_")}`, user_ref: ref, data: {} })) res.users_imported++;
    };

    while (budget > 0) {
      const rows = await ext.q(revSql(Math.min(cfg.batch_size, budget)), [curR.ts, curR.ts, curR.id]);
      if (!rows.length) break;
      await loadBusinesses(rows.map((r) => String(r.business_id)));
      for (const r of rows) {
        const created = toIso(r.created_at);
        if (!created) { res.skipped++; continue; }
        const reviewRef = safeRef("hq:r:", r.id);
        const reviewId = pseudonymize("rev", reviewRef);
        const userRef = safeRef("hq:u:", r.user_id);
        const bizRef = safeRef("hq:b:", r.business_id);
        const rating = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 3)));
        const text = String(r.text ?? "").slice(0, 4000);
        const deleted = (R.deleted_at && r.deleted_at !== null && r.deleted_at !== undefined) || (R.status && statusMatches(r.status, R.deleted_value));
        const biz = bizCache.get(String(r.business_id));
        const ses = `hqdb-${day(created)}-${userRef.slice(0, 80).replace(/[^\w-]/g, "_")}`;
        const mine = await get<{ text: string; rating: number; status: string; version: number }>("SELECT text, rating, status, version FROM reviews WHERE review_id=?", reviewId);
        if (!mine) {
          if (deleted) { res.skipped++; }
          else {
            await ensureUser(r.user_id, created);
            const ok = await ingest({
              event_id: detUuid(`rc|${r.id}`), type: "review.create", ts: created, session_token: ses, user_ref: userRef, business_ref: bizRef, review_ref: reviewRef,
              data: { rating, text, business_name: biz?.name ?? `Negocio ${String(r.business_id).slice(0, 40)}`, category: biz?.category ?? "general", zone: biz?.zone ?? "Ecuador" },
            });
            if (ok) res.reviews_created++;
          }
        } else if (deleted && mine.status !== "deleted") {
          const ts = toIso(r.deleted_at) ?? toIso(r.updated_at) ?? new Date().toISOString();
          if (await ingest({ event_id: detUuid(`rd|${r.id}|${ts}`), type: "review.delete", ts, session_token: ses, user_ref: userRef, business_ref: bizRef, review_ref: reviewRef, data: { reason: "eliminada en Huequitas.com" } })) res.reviews_deleted++;
        } else if (!deleted && (mine.text !== text || Number(mine.rating) !== rating)) {
          const ts = toIso(r.updated_at) ?? new Date().toISOString();
          if (await ingest({ event_id: detUuid(`re|${r.id}|${ts}|${createHash("sha256").update(text + rating).digest("hex").slice(0, 12)}`), type: "review.edit", ts, session_token: ses, user_ref: userRef, business_ref: bizRef, review_ref: reviewRef, data: { rating, text } })) res.reviews_edited++;
        }
        curR = { ts: String(r.cursor_txt), id: String(r.id) };
      }
      budget -= rows.length;
      await run("UPDATE connectors SET cursor_reviews=? WHERE connector_id=?", JSON.stringify(curR), ID);
      if (rows.length < cfg.batch_size) break;
    }
    res.more_pending = budget <= 0;

    // 3) Estado actual de las entidades: catálogo completo de negocios (incluidos los que aún no tienen reseñas),
    //    disponibilidad (activo / no disponible) y actividad/suspensión de las cuentas ya importadas.
    const nowIso = new Date().toISOString();
    if (B?.table && B.id) {
      const sel = [`${ext.asText(ext.id(B.id))} AS id`, B.name ? `${ext.id(B.name)} AS name` : null, B.category ? `${ext.id(B.category)} AS category` : null,
        B.zone ? `${ext.id(B.zone)} AS zone` : null, B.active ? `${ext.id(B.active)} AS active` : null].filter(Boolean).join(", ");
      const all = await ext.q(`SELECT ${sel} FROM ${ext.table(B.table)} ORDER BY ${ext.id(B.id)} LIMIT 50000`);
      let catNames = new Map<string, string>();
      if (B.category && B.category_table && B.category_label) {
        const cats = await ext.q(`SELECT ${ext.asText(ext.id("id"))} AS id, ${ext.id(B.category_label)} AS label FROM ${ext.table(B.category_table)}`).catch(() => []);
        catNames = new Map(cats.map((c) => [String(c.id), String(c.label ?? "")]));
      }
      for (const b of all) {
        const hash = pseudonymize("biz", safeRef("hq:b:", b.id));
        const cat = b.category === null || b.category === undefined ? "general" : catNames.get(String(b.category)) || String(b.category);
        const active = B.active ? (statusMatches(b.active, "1") ? 1 : 0) : null;
        await run(`INSERT INTO businesses(business_hash,name,category,zone,active,ext_synced_at) VALUES (?,?,?,?,?,?)
          ON CONFLICT(business_hash) DO UPDATE SET name=excluded.name, category=excluded.category, zone=excluded.zone, active=excluded.active, ext_synced_at=excluded.ext_synced_at`,
          hash, String(b.name ?? `Negocio ${b.id}`).slice(0, 120), cat.slice(0, 60), String(b.zone ?? "Ecuador").slice(0, 60), active, nowIso);
      }
      res.businesses_refreshed = all.length;
    }
    if (U.last_seen || U.banned_until) {
      const sel = [`${ext.asText(ext.id(U.id))} AS id`, U.last_seen ? `${ext.id(U.last_seen)} AS last_seen` : null, U.banned_until ? `${ext.id(U.banned_until)} AS banned_until` : null].filter(Boolean).join(", ");
      const rows = await ext.q(`SELECT ${sel} FROM ${ext.table(U.table)} ORDER BY ${ext.id(U.id)} LIMIT 200000`);
      let n = 0;
      for (const u of rows) {
        const hash = pseudonymize("usr", safeRef("hq:u:", u.id));
        await run("UPDATE users SET ext_last_seen=?, ext_banned_until=?, ext_synced_at=? WHERE user_hash=?", toIso(u.last_seen), toIso(u.banned_until), nowIso, hash);
        n++;
      }
      res.users_refreshed = n;
    }
  } catch (e) {
    res.error = sanitizeError(e);
  } finally {
    await ext?.close();
  }
  const fin = new Date();
  res.finished_at = fin.toISOString();
  res.duration_ms = fin.getTime() - started.getTime();
  await run("UPDATE connectors SET last_sync_at=?, last_status=?, last_result=? WHERE connector_id=?", res.finished_at, res.error ? "error" : "ok", JSON.stringify(res), ID);
  await recordCustody(null, null, actor, "sincronizacion_huequitas",
    res.error ? `Sincronización con error: ${res.error.slice(0, 120)}` : `Importados: ${res.users_imported} usuarios, ${res.reviews_created} reseñas nuevas, ${res.reviews_edited} ediciones, ${res.reviews_deleted} eliminaciones`);
  return res;
}

function parseCursor(v: string | null): { ts: string; id: string } {
  try { const c = v ? JSON.parse(v) : null; if (c?.ts) return { ts: String(c.ts), id: String(c.id ?? "") }; } catch { /* inválido */ }
  return { ts: "1970-01-01 00:00:00", id: "" };
}

export async function connectorEnabled(): Promise<{ enabled: boolean; auto_sync_minutes: number; auto_analyze: boolean; last_sync_at: string | null }> {
  const r = await loadRaw().catch(() => null);
  if (!r) return { enabled: false, auto_sync_minutes: 0, auto_analyze: false, last_sync_at: null };
  return { enabled: Number(r.row.enabled) === 1, auto_sync_minutes: r.cfg.auto_sync_minutes, auto_analyze: r.cfg.auto_analyze, last_sync_at: (r.row.last_sync_at as string) ?? null };
}
