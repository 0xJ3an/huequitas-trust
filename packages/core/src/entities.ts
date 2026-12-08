/**
 * Vistas de entidades para el panel: reseñas, negocios y usuarios con su estado en Huequitas.com.
 *
 * Estado y actividad
 *  - Usuario: «suspendido» si banned_until está en el futuro; «activo» si su última actividad (última conexión en la
 *    plataforma o último evento registrado) es de los últimos USER_ACTIVE_DAYS días; si no, «inactivo» (con días de inactividad).
 *  - Negocio: «no disponible» si la plataforma lo marcó inactivo (is_active = 0, p. ej. plan vencido): ya no es visible
 *    al público; «activo» si recibió reseñas en los últimos BUSINESS_ACTIVE_DAYS días; si no, «sin actividad reciente».
 *
 * Prioridad operativa
 *  - El IPR del modelo (Ec. 26) NO se modifica: es la medida estadística y queda intacta en la evidencia.
 *  - Para ordenar la cola de revisión se usa la prioridad operativa = IPR · fᵥ, con fᵥ = VISIBILITY_FACTOR (0,5) cuando
 *    el negocio no está disponible (la reseña ya no es visible y su impacto sobre los usuarios es menor) y 1 en otro caso.
 */
import { all, get } from "./db.ts";

export const USER_ACTIVE_DAYS = 30;
export const BUSINESS_ACTIVE_DAYS = 90;
export const VISIBILITY_FACTOR = 0.5;
const DAY = 86400e3;

export const operationalPriority = (ipr: number, businessActive: number | null | undefined) =>
  Math.round(ipr * (businessActive === 0 ? VISIBILITY_FACTOR : 1) * 10) / 10;

export type UserState = "suspendido" | "activo" | "inactivo";
export type BusinessState = "no_disponible" | "activo" | "sin_actividad";

export function userState(lastActivity: string | null, bannedUntil: string | null, now = Date.now()): { state: UserState; inactive_days: number | null } {
  if (bannedUntil && Date.parse(bannedUntil) > now) return { state: "suspendido", inactive_days: lastActivity ? Math.floor((now - Date.parse(lastActivity)) / DAY) : null };
  if (!lastActivity) return { state: "inactivo", inactive_days: null };
  const d = Math.floor((now - Date.parse(lastActivity)) / DAY);
  return { state: d <= USER_ACTIVE_DAYS ? "activo" : "inactivo", inactive_days: Math.max(0, d) };
}

export function businessState(active: number | null, lastReview: string | null, now = Date.now()): { state: BusinessState; inactive_days: number | null } {
  const d = lastReview ? Math.max(0, Math.floor((now - Date.parse(lastReview)) / DAY)) : null;
  if (active === 0) return { state: "no_disponible", inactive_days: d };
  return { state: d !== null && d <= BUSINESS_ACTIVE_DAYS ? "activo" : "sin_actividad", inactive_days: d };
}

const maxIso = (...v: (string | null | undefined)[]) => v.filter(Boolean).sort().at(-1) ?? null;

/** Ráfaga máxima: mayor número de reseñas de un negocio dentro de una ventana deslizante de 24 h (cf. x₇). */
export function maxBurst(timestamps: string[], windowMs = DAY): { count: number; start: string | null } {
  const t = timestamps.map((x) => Date.parse(x)).sort((a, b) => a - b);
  let best = 0, start: number | null = null, i = 0;
  for (let j = 0; j < t.length; j++) {
    while (t[j] - t[i] > windowMs) i++;
    if (j - i + 1 > best) { best = j - i + 1; start = t[i]; }
  }
  return { count: best, start: start !== null ? new Date(start).toISOString() : null };
}

// ---------------------------------------------------------------------------
// Reseñas
// ---------------------------------------------------------------------------
export interface ReviewRow {
  review_id: string; user_hash: string; business_hash: string; business: string; category: string; zone: string; business_active: number | null;
  rating: number; text: string; created_at: string; updated_at: string; status: string; version: number;
  ipr: number | null; level: string | null; case_id: string | null; alert_status: string | null; op_priority: number | null; source: string | null;
}

export async function listReviews(f: { q?: string; business?: string; user?: string; level?: string; status?: string; visibility?: string; page?: number; size?: number } = {}) {
  const where: string[] = [], p: unknown[] = [];
  if (f.q) { where.push("(LOWER(r.text) LIKE ? OR LOWER(b.name) LIKE ?)"); p.push(`%${f.q.toLowerCase()}%`, `%${f.q.toLowerCase()}%`); }
  if (f.business) { where.push("r.business_hash = ?"); p.push(f.business); }
  if (f.user) { where.push("r.user_hash = ?"); p.push(f.user); }
  if (f.status) { where.push("r.status = ?"); p.push(f.status); }
  if (f.visibility === "hidden_business") where.push("b.active = 0");
  if (f.visibility === "visible") where.push("(b.active IS NULL OR b.active <> 0) AND r.status <> 'deleted'");
  if (f.level === "unanalyzed") where.push("an.ipr IS NULL");
  else if (f.level) { where.push("an.priority_level = ?"); p.push(f.level); }
  const from = `FROM reviews r JOIN businesses b ON b.business_hash = r.business_hash
    LEFT JOIN analyses an ON an.analysis_id = (SELECT x.analysis_id FROM analyses x WHERE x.review_id = r.review_id ORDER BY x.created_at DESC LIMIT 1)
    LEFT JOIN alerts a ON a.review_id = r.review_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
  const size = Math.min(Math.max(f.size ?? 50, 10), 200), page = Math.max(1, f.page ?? 1);
  const total = Number((await get<{ n: number }>(`SELECT COUNT(*) AS n ${from}`, ...p))?.n ?? 0);
  const rows = await all<Omit<ReviewRow, "op_priority" | "source">>(
    `SELECT r.review_id, r.user_hash, r.business_hash, b.name AS business, b.category, b.zone, b.active AS business_active, r.rating, r.text,
            r.created_at, r.updated_at, r.status, r.version, an.ipr, an.priority_level AS level, COALESCE(a.case_id, an.case_id) AS case_id, a.status AS alert_status
       ${from} ORDER BY r.created_at DESC LIMIT ${size} OFFSET ${(page - 1) * size}`, ...p);
  const src = rows.length ? await all<{ review_id: string; source: string }>(
    `SELECT review_id, source FROM events WHERE type='review.create' AND review_id IN (${rows.map(() => "?").join(",")})`, ...rows.map((r) => r.review_id)) : [];
  const srcMap = new Map(src.map((s) => [s.review_id, s.source]));
  return {
    total, page, size, pages: Math.max(1, Math.ceil(total / size)),
    rows: rows.map((r) => ({ ...r, ipr: r.ipr === null ? null : Number(r.ipr), business_active: r.business_active === null ? null : Number(r.business_active),
      op_priority: r.ipr === null ? null : operationalPriority(Number(r.ipr), r.business_active === null ? null : Number(r.business_active)), source: srcMap.get(r.review_id) ?? null })) as ReviewRow[],
  };
}

export async function reviewTotals() {
  const r = await all<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM reviews GROUP BY status");
  const analyzed = Number((await get<{ n: number }>("SELECT COUNT(DISTINCT review_id) AS n FROM analyses"))?.n ?? 0);
  const hiddenBiz = Number((await get<{ n: number }>("SELECT COUNT(*) AS n FROM reviews r JOIN businesses b ON b.business_hash=r.business_hash WHERE b.active=0"))?.n ?? 0);
  const by = Object.fromEntries(r.map((x) => [x.status, Number(x.n)]));
  return { total: Object.values(by).reduce((a, b) => a + b, 0), by_status: by, analyzed, on_unavailable_business: hiddenBiz };
}

// ---------------------------------------------------------------------------
// Negocios
// ---------------------------------------------------------------------------
export interface BusinessRow {
  business_hash: string; name: string; category: string; zone: string; active: number | null; reviews: number; visible_reviews: number;
  avg_rating: number | null; last_review: string | null; alerts: number; max_ipr: number | null; burst: { count: number; start: string | null };
  state: BusinessState; inactive_days: number | null;
}

async function businessRows(where = "", ...p: unknown[]): Promise<BusinessRow[]> {
  const rows = await all<{ business_hash: string; name: string; category: string; zone: string; active: number | null; reviews: number; visible_reviews: number; avg_rating: number | null; last_review: string | null; alerts: number; max_ipr: number | null }>(
    `SELECT b.business_hash, b.name, b.category, b.zone, b.active,
            COUNT(r.review_id) AS reviews, SUM(CASE WHEN r.status <> 'deleted' THEN 1 ELSE 0 END) AS visible_reviews,
            AVG(CASE WHEN r.status <> 'deleted' THEN r.rating END) AS avg_rating, MAX(r.created_at) AS last_review,
            COUNT(a.case_id) AS alerts, MAX(a.ipr) AS max_ipr
       FROM businesses b LEFT JOIN reviews r ON r.business_hash = b.business_hash LEFT JOIN alerts a ON a.review_id = r.review_id
       ${where} GROUP BY b.business_hash, b.name, b.category, b.zone, b.active`, ...p);
  const ts = await all<{ business_hash: string; created_at: string }>(`SELECT business_hash, created_at FROM reviews ${where ? `WHERE business_hash IN (SELECT b.business_hash FROM businesses b ${where})` : ""}`, ...p);
  const byBiz = new Map<string, string[]>();
  for (const t of ts) { if (!byBiz.has(t.business_hash)) byBiz.set(t.business_hash, []); byBiz.get(t.business_hash)!.push(t.created_at); }
  return rows.map((b) => {
    const active = b.active === null || b.active === undefined ? null : Number(b.active);
    return { ...b, active, reviews: Number(b.reviews), visible_reviews: Number(b.visible_reviews ?? 0), alerts: Number(b.alerts),
      avg_rating: b.avg_rating === null ? null : Math.round(Number(b.avg_rating) * 100) / 100, max_ipr: b.max_ipr === null ? null : Number(b.max_ipr),
      burst: maxBurst(byBiz.get(b.business_hash) ?? []), ...businessState(active, b.last_review) };
  });
}

export async function listBusinesses(f: { q?: string; state?: string; sort?: string; page?: number; size?: number } = {}) {
  let rows = await businessRows(f.q ? "WHERE LOWER(b.name) LIKE ?" : "", ...(f.q ? [`%${f.q.toLowerCase()}%`] : []));
  if (f.state) rows = rows.filter((r) => r.state === f.state);
  const sorters: Record<string, (a: BusinessRow, b: BusinessRow) => number> = {
    risk: (a, b) => (b.max_ipr ?? -1) - (a.max_ipr ?? -1) || b.alerts - a.alerts,
    reviews: (a, b) => b.reviews - a.reviews,
    burst: (a, b) => b.burst.count - a.burst.count,
    recent: (a, b) => String(b.last_review ?? "").localeCompare(String(a.last_review ?? "")),
    name: (a, b) => a.name.localeCompare(b.name, "es"),
  };
  rows.sort(sorters[f.sort ?? "risk"] ?? sorters.risk);
  const size = Math.min(Math.max(f.size ?? 50, 10), 200), page = Math.max(1, f.page ?? 1);
  const counts = { total: rows.length, activo: 0, sin_actividad: 0, no_disponible: 0 } as Record<string, number>;
  for (const r of rows) counts[r.state]++;
  return { total: rows.length, page, size, pages: Math.max(1, Math.ceil(rows.length / size)), counts, rows: rows.slice((page - 1) * size, page * size) };
}

export async function businessDetail(hash: string) {
  const [b] = await businessRows("WHERE b.business_hash = ?", hash);
  if (!b) return null;
  const ratings = await all<{ rating: number; n: number }>("SELECT rating, COUNT(*) AS n FROM reviews WHERE business_hash=? AND status <> 'deleted' GROUP BY rating", hash);
  const ts = (await all<{ created_at: string }>("SELECT created_at FROM reviews WHERE business_hash=? ORDER BY created_at", hash)).map((r) => r.created_at);
  // Ventanas de 24 h con ≥ 3 reseñas (ráfagas, cf. x₇)
  const bursts: { start: string; end: string; count: number }[] = [];
  const t = ts.map((x) => Date.parse(x));
  for (let i = 0, j = 0; i < t.length; i = Math.max(i + 1, j)) {
    j = i; while (j + 1 < t.length && t[j + 1] - t[i] <= DAY) j++;
    if (j - i + 1 >= 3) bursts.push({ start: new Date(t[i]).toISOString(), end: new Date(t[j]).toISOString(), count: j - i + 1 });
    if (j === i) j = i + 1;
  }
  return { ...b, ratings: Object.fromEntries(ratings.map((r) => [r.rating, Number(r.n)])), bursts };
}

// ---------------------------------------------------------------------------
// Usuarios
// ---------------------------------------------------------------------------
export async function userStates(hashes?: string[]): Promise<Map<string, { last_activity: string | null; banned_until: string | null; state: UserState; inactive_days: number | null; external: boolean }>> {
  const filter = hashes?.length ? `WHERE u.user_hash IN (${hashes.map(() => "?").join(",")})` : "";
  const rows = await all<{ user_hash: string; ext_last_seen: string | null; ext_banned_until: string | null; ext_synced_at: string | null; last_event: string | null }>(
    `SELECT u.user_hash, u.ext_last_seen, u.ext_banned_until, u.ext_synced_at, (SELECT MAX(e.ts) FROM events e WHERE e.user_hash = u.user_hash) AS last_event FROM users u ${filter}`, ...(hashes ?? []));
  const m = new Map();
  for (const r of rows) {
    const last = maxIso(r.ext_last_seen, r.last_event);
    m.set(r.user_hash, { last_activity: last, banned_until: r.ext_banned_until, external: !!r.ext_synced_at, ...userState(last, r.ext_banned_until) });
  }
  return m;
}
