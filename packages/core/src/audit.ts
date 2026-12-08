/** Registro de consultas MCP (Tabla 17) y métricas operativas para el panel. */
import { canonicalJson, newId, sha256 } from "./crypto.ts";
import { all, get, run } from "./db.ts";

export interface McpAuditEntry {
  mcp_request_id: string;
  requesting_component: string;
  transport: string;
  operation: string;
  resources_accessed: string[];
  params: unknown;
  status: "ok" | "denied" | "error" | "not_found" | "rate_limited";
  duration_ms: number;
  output?: unknown;
  error?: string;
  case_id?: string | null;
}

export function newMcpRequestId(): string {
  return newId("mcp");
}

export async function logMcpRequest(e: McpAuditEntry): Promise<void> {
  await run(`INSERT INTO mcp_audit(mcp_request_id,case_id,request_time,requesting_component,transport,operation,resources_accessed,params,status,duration_ms,output_hash,error)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    e.mcp_request_id, e.case_id ?? null, new Date().toISOString(), e.requesting_component, e.transport, e.operation,
    JSON.stringify(e.resources_accessed), canonicalJson(e.params ?? {}), e.status, Math.round(e.duration_ms),
    e.output === undefined ? null : sha256(canonicalJson(e.output)), e.error ?? null);
}

export async function mcpAuditLog(limit = 200, offset = 0) {
  return await all(`SELECT * FROM mcp_audit ORDER BY request_time DESC LIMIT ? OFFSET ?`, limit, offset);
}

export async function dashboardStats() {
  const n = async (sql: string, ...p: unknown[]) => Number((await get<{ n: number }>(sql, ...p))?.n ?? 0);
  const since24 = new Date(Date.now() - 24 * 3600_000).toISOString();
  const lastEventTs = (await get<{ ts: string }>("SELECT MAX(ts) AS ts FROM events"))?.ts ?? null;
  return {
    events_total: await n("SELECT COUNT(*) n FROM events"),
    events_24h: await n("SELECT COUNT(*) n FROM events WHERE received_at >= ?", since24),
    flagged_events: await n("SELECT COUNT(*) n FROM events WHERE quality <> 'valid'"),
    users: await n("SELECT COUNT(*) n FROM users"),
    sessions: await n("SELECT COUNT(*) n FROM sessions"),
    businesses: await n("SELECT COUNT(*) n FROM businesses"),
    reviews: await n("SELECT COUNT(*) n FROM reviews"),
    analyzed: await n("SELECT COUNT(DISTINCT review_id) n FROM analyses"),
    pending: await n(`SELECT COUNT(*) n FROM reviews r LEFT JOIN (SELECT review_id, MAX(review_version) v FROM analyses GROUP BY review_id) a
                ON a.review_id=r.review_id WHERE r.status<>'deleted' AND (a.review_id IS NULL OR r.version > a.v)`),
    alerts_open: await n("SELECT COUNT(*) n FROM alerts WHERE status IN ('open','reopened','in_review') AND priority_level IN ('medium','high','critical')"),
    alerts_closed: await n("SELECT COUNT(*) n FROM alerts WHERE status='closed'"),
    alerts_by_level: await all<{ priority_level: string; n: number }>("SELECT priority_level, COUNT(*) n FROM alerts GROUP BY priority_level"),
    mcp_requests: await n("SELECT COUNT(*) n FROM mcp_audit"),
    mcp_denied: await n("SELECT COUNT(*) n FROM mcp_audit WHERE status IN ('denied','rate_limited')"),
    human_reviews: await n("SELECT COUNT(*) n FROM human_reviews"),
    last_event_ts: lastEventTs,
  };
}

/** Distribución de IPR (último análisis por reseña) en bandas de 10 puntos. */
export async function iprHistogram() {
  const rows = await all<{ ipr: number }>(
    `SELECT a.ipr FROM analyses a JOIN (SELECT review_id, MAX(created_at) m FROM analyses GROUP BY review_id) l ON l.review_id=a.review_id AND l.m=a.created_at`);
  const bins = Array.from({ length: 10 }, (_, i) => ({ bin: `${i * 10}–${i * 10 + 10}`, from: i * 10, n: 0 }));
  for (const r of rows) bins[Math.min(9, Math.floor(r.ipr / 10))].n++;
  return bins;
}

/** Eventos por hora (últimas N horas respecto al último evento registrado). */
export async function eventsPerHour(hours = 48) {
  const last = (await get<{ ts: string }>("SELECT MAX(ts) ts FROM events"))?.ts;
  const end = last ? Date.parse(last) : Date.now();
  const start = end - hours * 3600_000;
  const rows = await all<{ ts: string; type: string }>("SELECT ts,type FROM events WHERE ts >= ? AND source <> 'system'", new Date(start).toISOString());
  const buckets = Array.from({ length: hours }, (_, i) => ({ t: new Date(start + (i + 1) * 3600_000).toISOString(), reviews: 0, navigation: 0, auth: 0 }));
  for (const r of rows) {
    const i = Math.min(hours - 1, Math.floor((Date.parse(r.ts) - start) / 3600_000));
    if (i < 0) continue;
    if (r.type.startsWith("review.")) buckets[i].reviews++;
    else if (r.type.startsWith("auth.")) buckets[i].auth++;
    else buckets[i].navigation++;
  }
  return buckets;
}

export async function listAlerts(filter: { level?: string; status?: string; limit?: number } = {}) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.level) { where.push("(a.priority_level = ? OR (a.escalated = 1 AND a.escalation_level = ?))"); params.push(filter.level, filter.level); }
  if (filter.status === "open") where.push("a.status IN ('open','reopened','in_review')");
  else if (filter.status) { where.push("a.status = ?"); params.push(filter.status); }
  params.push(filter.limit ?? 200);
  return all<{
    case_id: string; review_id: string; user_hash: string; business_hash: string; business: string; priority_level: string; ipr: number;
    status: string; human_review_required: number; reinforced_preservation: number; created_at: string; updated_at: string; rating: number; text: string; review_status: string; alias: string;
    business_active: number | null; op_priority: number;
    original_ipr: number | null; original_level: string | null; model_ipr: number | null; priority_version: number | null; priority_source: string | null;
    escalated: number | null; escalation_level: string | null; escalation_reason: string | null; escalated_by: string | null; escalated_at: string | null;
  }>(
    `SELECT a.*, b.name AS business, b.active AS business_active, r.rating, r.text, r.status AS review_status, u.alias,
            ROUND(CAST(a.ipr * CASE WHEN b.active = 0 THEN 0.5 ELSE 1 END AS NUMERIC), 1) AS op_priority
       FROM alerts a JOIN businesses b ON b.business_hash=a.business_hash JOIN reviews r ON r.review_id=a.review_id JOIN users u ON u.user_hash=a.user_hash
      ${where.length ? "WHERE " + where.join(" AND ") : ""}
      ORDER BY CASE a.status WHEN 'closed' THEN 1 ELSE 0 END,
               CASE WHEN a.escalated = 1 AND CASE a.escalation_level WHEN 'critical' THEN 85 WHEN 'high' THEN 60 ELSE 40 END > a.ipr * CASE WHEN b.active = 0 THEN 0.5 ELSE 1 END THEN CASE a.escalation_level WHEN 'critical' THEN 85 WHEN 'high' THEN 60 ELSE 40 END ELSE a.ipr * CASE WHEN b.active = 0 THEN 0.5 ELSE 1 END END DESC, a.ipr * CASE WHEN b.active = 0 THEN 0.5 ELSE 1 END DESC, a.ipr DESC LIMIT ?`, ...params);
}

export async function recentEvents(limit = 100, afterSeq = 0) {
  return await all(`SELECT e.seq,e.event_id,e.ts,e.received_at,e.type,e.source,e.user_hash,e.session_id,e.business_hash,e.review_id,e.payload,e.quality,e.hash,e.prev_hash,
                     b.name AS business
                FROM events e LEFT JOIN businesses b ON b.business_hash=e.business_hash
               WHERE e.seq > ? ORDER BY e.seq DESC LIMIT ?`, afterSeq, limit);
}
