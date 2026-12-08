/**
 * Repositorio de eventos y evidencia con dos motores:
 *  - PostgreSQL (producción, Railway) cuando existe DATABASE_URL.
 *  - SQLite (node:sqlite, modo WAL) para el entorno local sin servidor.
 *
 * La API es asíncrona y única para ambos motores. Las sentencias se escriben con
 * marcadores `?` y SQL estándar (ON CONFLICT, RETURNING); el adaptador las traduce.
 * Las transacciones de PostgreSQL usan AsyncLocalStorage para que todas las consultas
 * del bloque viajen por el mismo cliente.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import pg from "pg";

export type Row = Record<string, unknown>;
export type Dialect = "pg" | "sqlite";

export function dialect(): Dialect {
  return process.env.DATABASE_URL ? "pg" : "sqlite";
}

export function repoRoot(): string {
  if (process.env.HUEQUITAS_ROOT) return process.env.HUEQUITAS_ROOT;
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, "packages", "core"))) return dir;
    dir = dirname(dir);
  }
  return process.cwd();
}

export function dataDir(): string {
  return process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : join(repoRoot(), "data");
}

// ---------------------------------------------------------------------------
// Esquema (común + específico de cada motor)
// ---------------------------------------------------------------------------
const TABLES = /* sql */ `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS users (user_hash TEXT PRIMARY KEY, alias TEXT NOT NULL, registered_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS businesses (business_hash TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, zone TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY, user_hash TEXT, started_at TEXT NOT NULL, ended_at TEXT,
  device_hash TEXT, net_hash TEXT, ua_family TEXT);
CREATE INDEX IF NOT EXISTS ix_sessions_user ON sessions(user_hash);
CREATE INDEX IF NOT EXISTS ix_sessions_device ON sessions(device_hash);
CREATE INDEX IF NOT EXISTS ix_sessions_net ON sessions(net_hash);
CREATE TABLE IF NOT EXISTS reviews (
  review_id TEXT PRIMARY KEY, user_hash TEXT NOT NULL, business_hash TEXT NOT NULL, session_id TEXT,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), text TEXT NOT NULL, created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', version INTEGER NOT NULL DEFAULT 1,
  compose_ms INTEGER, keystrokes INTEGER, pasted INTEGER DEFAULT 0, pasted_chars INTEGER);
CREATE INDEX IF NOT EXISTS ix_reviews_user ON reviews(user_hash);
CREATE INDEX IF NOT EXISTS ix_reviews_biz ON reviews(business_hash, created_at);
CREATE TABLE IF NOT EXISTS review_versions (
  review_id TEXT NOT NULL, version INTEGER NOT NULL, rating INTEGER NOT NULL, text TEXT NOT NULL,
  recorded_at TEXT NOT NULL, PRIMARY KEY (review_id, version));
CREATE TABLE IF NOT EXISTS events (
  seq {{SERIAL}}, event_id TEXT NOT NULL UNIQUE, ts TEXT NOT NULL, received_at TEXT NOT NULL,
  type TEXT NOT NULL, source TEXT NOT NULL, user_hash TEXT, session_id TEXT, business_hash TEXT, review_id TEXT,
  payload TEXT NOT NULL, schema_version TEXT NOT NULL, quality TEXT NOT NULL DEFAULT 'valid',
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_events_user ON events(user_hash, ts);
CREATE INDEX IF NOT EXISTS ix_events_session ON events(session_id, ts);
CREATE INDEX IF NOT EXISTS ix_events_review ON events(review_id);
CREATE INDEX IF NOT EXISTS ix_events_biz ON events(business_hash, ts);
CREATE INDEX IF NOT EXISTS ix_events_type ON events(type);
CREATE TABLE IF NOT EXISTS models (
  model_version TEXT PRIMARY KEY, preprocessing_version TEXT NOT NULL, created_at TEXT NOT NULL,
  feature_names TEXT NOT NULL, intercept {{REAL}} NOT NULL, coefficients TEXT NOT NULL, means TEXT NOT NULL,
  stds TEXT NOT NULL, metrics TEXT NOT NULL, training_config TEXT NOT NULL, dataset_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS thresholds (threshold_version TEXT PRIMARY KEY, created_at TEXT NOT NULL, bands TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS labels (review_id TEXT PRIMARY KEY, label INTEGER NOT NULL, scenario TEXT, source TEXT NOT NULL, recorded_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS analyses (
  analysis_id TEXT PRIMARY KEY, case_id TEXT NOT NULL, review_id TEXT NOT NULL, review_version INTEGER NOT NULL DEFAULT 1,
  user_hash TEXT NOT NULL, business_hash TEXT NOT NULL, created_at TEXT NOT NULL, features TEXT NOT NULL,
  probability {{REAL}} NOT NULL, ipr {{REAL}} NOT NULL, priority_level TEXT NOT NULL, model_version TEXT NOT NULL,
  preprocessing_version TEXT NOT NULL, threshold_version TEXT NOT NULL, main_signals TEXT NOT NULL,
  contributions TEXT NOT NULL, ai TEXT NOT NULL, dimensions INTEGER NOT NULL, mcp_requests TEXT NOT NULL,
  evidence_root TEXT NOT NULL, output_hash TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_analyses_review ON analyses(review_id, created_at);
CREATE INDEX IF NOT EXISTS ix_analyses_user ON analyses(user_hash);
CREATE INDEX IF NOT EXISTS ix_analyses_case ON analyses(case_id, created_at);
CREATE TABLE IF NOT EXISTS alerts (
  case_id TEXT PRIMARY KEY, review_id TEXT NOT NULL UNIQUE, user_hash TEXT NOT NULL, business_hash TEXT NOT NULL,
  analysis_id TEXT NOT NULL, priority_level TEXT NOT NULL, ipr {{REAL}} NOT NULL, status TEXT NOT NULL DEFAULT 'open',
  human_review_required INTEGER NOT NULL, reinforced_preservation INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS human_reviews (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL, reviewer TEXT NOT NULL, decision TEXT NOT NULL, justification TEXT NOT NULL,
  include_in_training INTEGER NOT NULL DEFAULT 0, recorded_at TEXT NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mcp_audit (
  mcp_request_id TEXT PRIMARY KEY, case_id TEXT, request_time TEXT NOT NULL, requesting_component TEXT NOT NULL,
  transport TEXT NOT NULL, operation TEXT NOT NULL, resources_accessed TEXT NOT NULL, params TEXT NOT NULL,
  status TEXT NOT NULL, duration_ms INTEGER NOT NULL, output_hash TEXT, error TEXT, preprocessing_version TEXT,
  model_version TEXT, threshold_version TEXT, probability_suspicious {{REAL}}, ipr {{REAL}}, human_review_required INTEGER);
CREATE INDEX IF NOT EXISTS ix_mcp_time ON mcp_audit(request_time);
CREATE TABLE IF NOT EXISTS investigations (
  investigation_id TEXT PRIMARY KEY, case_id TEXT NOT NULL, agent TEXT NOT NULL, provider TEXT NOT NULL, model TEXT,
  status TEXT NOT NULL, hypothesis TEXT NOT NULL, suggested_priority TEXT NOT NULL, confidence {{REAL}} NOT NULL,
  dossier TEXT NOT NULL, validation TEXT NOT NULL, trace TEXT NOT NULL, created_at TEXT NOT NULL,
  reviewed_by TEXT, reviewed_at TEXT, review_note TEXT, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_cache (cache_key TEXT PRIMARY KEY, model TEXT NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS custody (
  seq {{SERIAL}}, case_id TEXT, subject TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, purpose TEXT NOT NULL,
  at TEXT NOT NULL, details TEXT, prev_hash TEXT NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS panel_accounts (
  username TEXT PRIMARY KEY, display_name TEXT NOT NULL, email_enc TEXT, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','analyst')), status TEXT NOT NULL CHECK (status IN ('active','pending','disabled')),
  created_at TEXT NOT NULL, approved_by TEXT, approved_at TEXT, last_login_at TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT);
CREATE TABLE IF NOT EXISTS panel_sessions (
  token_hash TEXT PRIMARY KEY, username TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, ua_family TEXT);
CREATE INDEX IF NOT EXISTS ix_panel_sessions_user ON panel_sessions(username);
CREATE TABLE IF NOT EXISTS connectors (
  connector_id TEXT PRIMARY KEY, engine TEXT NOT NULL, config_enc TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
  cursor_users TEXT, cursor_reviews TEXT, last_sync_at TEXT, last_status TEXT, last_result TEXT,
  updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS enforcement_actions (
  action_id TEXT PRIMARY KEY, case_id TEXT, target_kind TEXT NOT NULL, target_pseudonym TEXT NOT NULL, action_type TEXT NOT NULL,
  params TEXT NOT NULL, reason TEXT NOT NULL, policy TEXT NOT NULL, status TEXT NOT NULL, mode TEXT NOT NULL,
  requested_by TEXT NOT NULL, requested_at TEXT NOT NULL, approved_by TEXT, approved_at TEXT, applied_at TEXT,
  expires_at TEXT, reverted_at TEXT, reverted_by TEXT, previous_state TEXT, result TEXT, batch_id TEXT);
CREATE TABLE IF NOT EXISTS mcp_clients (
  client_id TEXT PRIMARY KEY, name TEXT NOT NULL, provider TEXT NOT NULL, scopes TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE, token_prefix TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT, revoked_at TEXT);
CREATE TABLE IF NOT EXISTS anchors (
  anchor_id TEXT PRIMARY KEY, created_at TEXT NOT NULL, events_seq BIGINT NOT NULL, events_head TEXT NOT NULL,
  custody_seq BIGINT NOT NULL, custody_head TEXT NOT NULL, prev_anchor TEXT, digest TEXT NOT NULL, tsa_url TEXT NOT NULL,
  status TEXT NOT NULL, gen_time TEXT, serial TEXT, signer TEXT, chain_trusted INTEGER, token_b64 TEXT, error TEXT, requested_by TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_anchors_time ON anchors(created_at);
CREATE TABLE IF NOT EXISTS model_monitoring (
  snapshot_id TEXT PRIMARY KEY, created_at TEXT NOT NULL, model_version TEXT NOT NULL, window_days INTEGER NOT NULL,
  n INTEGER NOT NULL, max_psi {{REAL}}, status TEXT NOT NULL, report TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS priority_versions (
  version_id TEXT PRIMARY KEY, case_id TEXT NOT NULL, review_id TEXT NOT NULL, version INTEGER NOT NULL, created_at TEXT NOT NULL,
  source TEXT NOT NULL, ipr {{REAL}}, level TEXT NOT NULL, model_ipr {{REAL}}, analysis_id TEXT, model_version TEXT,
  reason TEXT NOT NULL, evidence TEXT NOT NULL, fingerprint TEXT, actor TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL,
  UNIQUE (case_id, version));
CREATE INDEX IF NOT EXISTS ix_priority_case ON priority_versions(case_id, version);
`;

/** Migraciones idempotentes sobre bases existentes (los errores de "columna duplicada" se ignoran). */
const MIGRATIONS = [
  "ALTER TABLE reviews ADD COLUMN pasted_chars INTEGER",
  // Estado de las entidades en Huequitas.com (actividad, disponibilidad, suspensión)
  "ALTER TABLE users ADD COLUMN ext_last_seen TEXT",
  "ALTER TABLE users ADD COLUMN ext_banned_until TEXT",
  "ALTER TABLE users ADD COLUMN ext_synced_at TEXT",
  "ALTER TABLE businesses ADD COLUMN active INTEGER",
  "ALTER TABLE businesses ADD COLUMN ext_synced_at TEXT",
  // Versionado de prioridades y escalamiento independiente del IPR
  "ALTER TABLE alerts ADD COLUMN original_ipr {{REAL}}",
  "ALTER TABLE alerts ADD COLUMN original_level TEXT",
  "ALTER TABLE alerts ADD COLUMN model_ipr {{REAL}}",
  "ALTER TABLE alerts ADD COLUMN priority_version INTEGER",
  "ALTER TABLE alerts ADD COLUMN priority_source TEXT",
  "ALTER TABLE alerts ADD COLUMN escalated INTEGER",
  "ALTER TABLE alerts ADD COLUMN escalation_level TEXT",
  "ALTER TABLE alerts ADD COLUMN escalation_reason TEXT",
  "ALTER TABLE alerts ADD COLUMN escalated_by TEXT",
  "ALTER TABLE alerts ADD COLUMN escalated_at TEXT",
];

const SQLITE_TRIGGERS = /* sql */ `
CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events
  BEGIN SELECT RAISE(ABORT, 'events es append-only'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events
  WHEN (SELECT value FROM settings WHERE key = 'allow_reset') IS NOT 'yes'
  BEGIN SELECT RAISE(ABORT, 'events es append-only'); END;
CREATE TRIGGER IF NOT EXISTS anchors_no_update BEFORE UPDATE ON anchors
  BEGIN SELECT RAISE(ABORT, 'anchors es append-only'); END;
CREATE TRIGGER IF NOT EXISTS priority_versions_no_update BEFORE UPDATE ON priority_versions
  BEGIN SELECT RAISE(ABORT, 'priority_versions es append-only'); END;
CREATE TRIGGER IF NOT EXISTS custody_no_update BEFORE UPDATE ON custody
  BEGIN SELECT RAISE(ABORT, 'custody es append-only'); END;
CREATE TRIGGER IF NOT EXISTS custody_no_delete BEFORE DELETE ON custody
  WHEN (SELECT value FROM settings WHERE key = 'allow_reset') IS NOT 'yes'
  BEGIN SELECT RAISE(ABORT, 'custody es append-only'); END;
`;

const PG_TRIGGERS = /* sql */ `
CREATE OR REPLACE FUNCTION huequitas_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' AND current_setting('huequitas.allow_reset', true) = 'yes' THEN
    RETURN NULL;
  END IF;
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;
CREATE OR REPLACE TRIGGER events_no_update BEFORE UPDATE OR DELETE ON events FOR EACH ROW EXECUTE FUNCTION huequitas_append_only();
CREATE OR REPLACE TRIGGER events_no_truncate BEFORE TRUNCATE ON events FOR EACH STATEMENT EXECUTE FUNCTION huequitas_append_only();
CREATE OR REPLACE TRIGGER custody_no_update BEFORE UPDATE OR DELETE ON custody FOR EACH ROW EXECUTE FUNCTION huequitas_append_only();
CREATE OR REPLACE TRIGGER custody_no_truncate BEFORE TRUNCATE ON custody FOR EACH STATEMENT EXECUTE FUNCTION huequitas_append_only();
CREATE OR REPLACE TRIGGER anchors_no_update BEFORE UPDATE ON anchors FOR EACH ROW EXECUTE FUNCTION huequitas_append_only();
CREATE OR REPLACE TRIGGER priority_versions_no_update BEFORE UPDATE ON priority_versions FOR EACH ROW EXECUTE FUNCTION huequitas_append_only();
CREATE TABLE IF NOT EXISTS vault_identities (pseudonym TEXT PRIMARY KEY, kind TEXT NOT NULL, ciphertext TEXT NOT NULL, created_at TEXT NOT NULL);
`;

const VAULT_SQLITE = /* sql */ `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS identities (pseudonym TEXT PRIMARY KEY, kind TEXT NOT NULL, ciphertext TEXT NOT NULL, created_at TEXT NOT NULL);
`;

function schemaFor(d: Dialect): string {
  return TABLES.replaceAll("{{SERIAL}}", d === "pg" ? "BIGSERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT")
    .replaceAll("{{REAL}}", d === "pg" ? "DOUBLE PRECISION" : "REAL");
}

/** Traduce marcadores `?` a `$n` (fuera de literales de texto). */
function toPg(sql: string): string {
  let n = 0, out = "", inStr = false;
  for (const ch of sql) {
    if (ch === "'") inStr = !inStr;
    out += !inStr && ch === "?" ? `$${++n}` : ch;
  }
  return out;
}

const norm = (p: unknown) => (typeof p === "boolean" ? (p ? 1 : 0) : p === undefined ? null : p);

// ---------------------------------------------------------------------------
// Motor PostgreSQL
// ---------------------------------------------------------------------------
pg.types.setTypeParser(20, (v) => parseInt(v, 10)); // int8 (COUNT, BIGSERIAL)
pg.types.setTypeParser(1700, (v) => parseFloat(v)); // numeric (AVG, SUM)

const PG_SCHEMA = /^[a-z_][a-z0-9_]{0,40}$/.test(process.env.PG_SCHEMA ?? "") ? process.env.PG_SCHEMA! : "trust";
let pool: pg.Pool | null = null;
let pgReady: Promise<void> | null = null;
const txClient = new AsyncLocalStorage<pg.PoolClient>();

function getPool(): pg.Pool {
  if (!pool) {
    const ssl = process.env.PGSSLMODE === "require" ? { rejectUnauthorized: false } : undefined;
    // Aislamiento: las tablas de Huequitas Trust viven en su propio esquema (no colisionan con las de la plataforma)
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL, max: Number(process.env.PG_POOL_MAX ?? 10), ssl, idleTimeoutMillis: 30_000,
      options: `-c search_path=${PG_SCHEMA} -c client_encoding=UTF8`, application_name: process.env.RAILWAY_SERVICE_NAME ?? "huequitas-trust",
    } as pg.PoolConfig);
    pool.on("error", (e) => console.error("[db] error del pool", e.message));
  }
  return pool;
}

async function ensurePg(): Promise<void> {
  pgReady ??= (async () => {
    const c = await getPool().connect();
    try {
      await c.query("SELECT pg_advisory_lock(741201)"); // dos servicios pueden arrancar a la vez
      await c.query(`CREATE SCHEMA IF NOT EXISTS ${PG_SCHEMA}`);
      await c.query(`SET search_path TO ${PG_SCHEMA}`);
      await c.query(schemaFor("pg"));
      await c.query(PG_TRIGGERS);
      for (const m of MIGRATIONS) await c.query(m.replace("ADD COLUMN", "ADD COLUMN IF NOT EXISTS").replace("{{REAL}}", "DOUBLE PRECISION"));
    } finally {
      await c.query("SELECT pg_advisory_unlock(741201)").catch(() => {});
      c.release();
    }
  })().catch((e) => { pgReady = null; throw e; });
  return pgReady;
}

async function pgQuery(sql: string, params: unknown[]): Promise<{ rows: Row[]; changes: number }> {
  await ensurePg();
  const c = txClient.getStore();
  const r = await (c ?? getPool()).query(toPg(sql), params.map(norm));
  return { rows: r.rows as Row[], changes: r.rowCount ?? 0 };
}

// ---------------------------------------------------------------------------
// Motor SQLite (carga diferida: en producción no se importa node:sqlite)
// ---------------------------------------------------------------------------
type SqliteDb = { exec(sql: string): void; prepare(sql: string): { all(...p: unknown[]): object[]; run(...p: unknown[]): { changes: number | bigint } } };
let sqlite: SqliteDb | null = null;
let sqliteVault: SqliteDb | null = null;
let sqliteLock: Promise<unknown> = Promise.resolve();
const sqliteInTx = new AsyncLocalStorage<boolean>();

async function getSqlite(): Promise<SqliteDb> {
  if (sqlite) return sqlite;
  const { DatabaseSync } = await import("node:sqlite");
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  const d = new DatabaseSync(join(dir, "huequitas.db")) as unknown as SqliteDb;
  d.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  d.exec(schemaFor("sqlite"));
  d.exec(SQLITE_TRIGGERS);
  for (const m of MIGRATIONS) { try { d.exec(m.replace("{{REAL}}", "REAL")); } catch { /* ya aplicada */ } }
  sqlite = d;
  return d;
}

async function getSqliteVault(): Promise<SqliteDb> {
  if (sqliteVault) return sqliteVault;
  const { DatabaseSync } = await import("node:sqlite");
  mkdirSync(dataDir(), { recursive: true });
  sqliteVault = new DatabaseSync(join(dataDir(), "vault.db")) as unknown as SqliteDb;
  sqliteVault.exec(VAULT_SQLITE);
  return sqliteVault;
}

async function sqliteQuery(sql: string, params: unknown[]): Promise<{ rows: Row[]; changes: number }> {
  const d = await getSqlite();
  const st = d.prepare(sql);
  const p = params.map(norm);
  if (/^\s*(SELECT|WITH)\b/i.test(sql) || /\bRETURNING\b/i.test(sql)) {
    return { rows: st.all(...p).map((r) => ({ ...r })) as Row[], changes: 0 };
  }
  return { rows: [], changes: Number(st.run(...p).changes) };
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------
async function query(sql: string, params: unknown[]) {
  return dialect() === "pg" ? pgQuery(sql, params) : sqliteQuery(sql, params);
}

export async function all<T = Row>(sql: string, ...params: unknown[]): Promise<T[]> {
  return (await query(sql, params)).rows as T[];
}
export async function get<T = Row>(sql: string, ...params: unknown[]): Promise<T | undefined> {
  return (await query(sql, params)).rows[0] as T | undefined;
}
export async function run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
  const r = await query(sql, params);
  return { changes: r.changes };
}

/** Ejecuta SQL sin parámetros (varias sentencias). */
export async function exec(sql: string): Promise<void> {
  if (dialect() === "pg") {
    await ensurePg();
    await (txClient.getStore() ?? getPool()).query(sql);
  } else {
    (await getSqlite()).exec(sql);
  }
}

/** Transacción serializable para el registro encadenado. */
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  if (dialect() === "pg") {
    if (txClient.getStore()) return fn(); // transacción anidada: reutiliza la actual
    await ensurePg();
    const c = await getPool().connect();
    try {
      await c.query("BEGIN");
      const r = await txClient.run(c, fn);
      await c.query("COMMIT");
      return r;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
  if (sqliteInTx.getStore()) return fn();
  // SQLite: una única conexión ⇒ se serializan las transacciones con un mutex
  const prev = sqliteLock;
  let release!: () => void;
  sqliteLock = new Promise<void>((r) => (release = r));
  await prev.catch(() => {});
  const d = await getSqlite();
  try {
    d.exec("BEGIN IMMEDIATE");
    try {
      const r = await sqliteInTx.run(true, fn);
      d.exec("COMMIT");
      return r;
    } catch (e) {
      d.exec("ROLLBACK");
      throw e;
    }
  } finally {
    release();
  }
}

/**
 * Bloqueo de la cadena: garantiza que solo un proceso (panel o servidor MCP) agregue
 * eslabones a la vez. En PostgreSQL usa un advisory lock de transacción.
 */
export async function lockChain(name: "events" | "custody"): Promise<void> {
  if (dialect() === "pg") await run("SELECT pg_advisory_xact_lock(?)", name === "events" ? 741202 : 741203);
}

/** Bóveda de identidades: archivo aparte en SQLite; tabla aislada en PostgreSQL. */
export async function vaultInsert(pseudonym: string, kind: string, ciphertext: string, createdAt: string): Promise<void> {
  if (dialect() === "pg") {
    await run("INSERT INTO vault_identities(pseudonym,kind,ciphertext,created_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING", pseudonym, kind, ciphertext, createdAt);
  } else {
    (await getSqliteVault()).prepare("INSERT INTO identities(pseudonym,kind,ciphertext,created_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING").run(pseudonym, kind, ciphertext, createdAt);
  }
}

/** Lee el cifrado de una identidad de la bóveda (el descifrado lo hace quien tenga VAULT_KEY). */
export async function vaultRead(pseudonym: string): Promise<string | null> {
  if (dialect() === "pg") return (await get<{ ciphertext: string }>("SELECT ciphertext FROM vault_identities WHERE pseudonym=?", pseudonym))?.ciphertext ?? null;
  const r = (await getSqliteVault()).prepare("SELECT ciphertext FROM identities WHERE pseudonym=?").all(pseudonym)[0] as { ciphertext: string } | undefined;
  return r?.ciphertext ?? null;
}

/** Número de identidades en la bóveda (para verificación; nunca devuelve contenido). */
export async function vaultCount(): Promise<number> {
  if (dialect() === "pg") return Number((await get<{ n: number }>("SELECT COUNT(*) AS n FROM vault_identities"))?.n ?? 0);
  const r = (await getSqliteVault()).prepare("SELECT COUNT(*) AS n FROM identities").all()[0] as { n: number } | undefined;
  return Number(r?.n ?? 0);
}

export function parseJson<T>(v: unknown, fallback: T): T {
  if (typeof v !== "string") return fallback;
  try { return JSON.parse(v) as T; } catch { return fallback; }
}

const RESET_TABLES = [
  "events", "users", "businesses", "sessions", "reviews", "review_versions", "labels",
  "analyses", "alerts", "human_reviews", "mcp_audit", "custody", "investigations", "anchors", "model_monitoring", "priority_versions",
];

/** Solo para el entorno controlado: reinicia el repositorio (requiere bandera explícita). */
export async function resetDatabase(): Promise<void> {
  if (dialect() === "pg") {
    await tx(async () => {
      await exec("SET LOCAL huequitas.allow_reset = 'yes'");
      await exec(`TRUNCATE ${RESET_TABLES.join(", ")}, vault_identities RESTART IDENTITY`);
    });
    return;
  }
  const d = await getSqlite();
  d.exec("INSERT INTO settings(key,value) VALUES('allow_reset','yes') ON CONFLICT(key) DO UPDATE SET value='yes'");
  for (const t of RESET_TABLES) d.exec(`DELETE FROM ${t}`);
  d.exec("DELETE FROM sqlite_sequence WHERE name IN ('events','custody')");
  d.exec("DELETE FROM settings WHERE key='allow_reset'");
  (await getSqliteVault()).exec("DELETE FROM identities");
}

export async function closeDb(): Promise<void> {
  if (pool) { await pool.end(); pool = null; pgReady = null; }
}
