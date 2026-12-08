/**
 * Perfil conductual reproducible del usuario e Índice de Riesgo de Usuario (IRU).
 *  - Patrón de movimientos: cadena de Markov de acciones, secuencias frecuentes (n-gramas),
 *    ritmo horario, ráfagas (burstiness) y entropía de navegación.
 *  - El perfil se calcula de forma determinista a partir de los eventos encadenados; su hash
 *    (profile_hash) permite comprobar que el mismo conjunto de eventos reproduce el mismo perfil.
 *
 *  IRU = 0,5·máx(IPR) + 0,3·media(IPR) + 0,2·AC     (AC = anomalía conductual 0–100)
 */
import { userEvidence } from "./evidence.ts";
import { canonicalJson, sha256 } from "./crypto.ts";
import { all, get } from "./db.ts";
import { analysesForUser } from "./analysis.ts";
import { rowToEvent } from "./events.ts";
import { levelFor, round, type PriorityLevel } from "./model.ts";
import { userActivitySummary } from "./resources.ts";

export const PROFILE_VERSION = "profile-v1";
export const IRU_WEIGHTS = { max_ipr: 0.5, mean_ipr: 0.3, anomaly: 0.2 } as const;

export const ACTION_LABEL: Record<string, string> = {
  "auth.register": "Registro", "auth.login": "Login", "auth.logout": "Logout", "page.view": "Página", search: "Búsqueda",
  "business.view": "Ver negocio", "review.form_open": "Abrir formulario", "review.create": "Publicar reseña",
  "review.edit": "Editar reseña", "review.delete": "Eliminar reseña",
};

const USER_ACTIONS = Object.keys(ACTION_LABEL);
const localHour = (iso: string) => (new Date(iso).getUTCHours() + 19) % 24; // UTC−5
const localDow = (iso: string) => new Date(Date.parse(iso) - 5 * 3600_000).getUTCDay();

export interface AnomalyFactor { factor: string; points: number; detail: string }

export interface UserProfile {
  profile_version: string;
  user_hash: string;
  alias: string;
  registered_at: string;
  first_seen: string | null;
  last_seen: string | null;
  totals: { events: number; sessions: number; reviews: number; deleted: number; edited: number };
  hourly: number[];
  weekday: number[];
  transitions: { from: string; to: string; count: number; probability: number }[];
  top_sequences: { sequence: string[]; count: number }[];
  navigation_entropy: number;
  burstiness: number;
  median_gap_s: number | null;
  sessions: { session_id: string; started_at: string; duration_s: number; events: number; device_hash: string | null; net_hash: string | null; ua_family: string | null; reviews: number; path: string[] }[];
  devices: string[];
  networks: string[];
  shared_device_accounts: number;
  shared_network_accounts: number;
  reviews: { review_id: string; business: string; rating: number; created_at: string; status: string; version: number; ipr: number | null; level: PriorityLevel | null; case_id: string | null }[];
  anomaly: { score: number; factors: AnomalyFactor[] };
  risk: { iru: number; level: PriorityLevel; max_ipr: number; mean_ipr: number; anomaly: number; analyzed_reviews: number; formula: string; evidence: Awaited<ReturnType<typeof userEvidence>> };
  profile_hash: string;
}

export async function buildUserProfile(userHash: string): Promise<UserProfile | null> {
  const u = await get<{ user_hash: string; alias: string; registered_at: string }>("SELECT * FROM users WHERE user_hash=?", userHash);
  if (!u) return null;
  const events = (await all<Record<string, unknown>>("SELECT * FROM events WHERE user_hash=? ORDER BY ts, seq", userHash)).map(rowToEvent)
    .filter((e) => USER_ACTIONS.includes(e.type));
  const summary = (await userActivitySummary(userHash))!;

  const hourly = new Array(24).fill(0);
  const weekday = new Array(7).fill(0);
  for (const e of events) { hourly[localHour(e.ts)]++; weekday[localDow(e.ts)]++; }

  // Agrupar por sesión para transiciones y secuencias
  const bySession = new Map<string, typeof events>();
  for (const e of events) {
    const k = e.session_id ?? "sin_sesion";
    if (!bySession.has(k)) bySession.set(k, []);
    bySession.get(k)!.push(e);
  }
  const trans = new Map<string, number>();
  const fromTotals = new Map<string, number>();
  const ngrams = new Map<string, number>();
  for (const evs of bySession.values()) {
    const seq = ["INICIO", ...evs.map((e) => ACTION_LABEL[e.type] ?? e.type), "FIN"];
    for (let i = 0; i < seq.length - 1; i++) {
      const k = `${seq[i]}→${seq[i + 1]}`;
      trans.set(k, (trans.get(k) ?? 0) + 1);
      fromTotals.set(seq[i], (fromTotals.get(seq[i]) ?? 0) + 1);
    }
    const core = seq.slice(1, -1);
    for (let i = 0; i + 3 <= core.length; i++) {
      const k = core.slice(i, i + 3).join("|");
      ngrams.set(k, (ngrams.get(k) ?? 0) + 1);
    }
  }
  const transitions = [...trans.entries()]
    .map(([k, count]) => { const [from, to] = k.split("→"); return { from, to, count, probability: round(count / (fromTotals.get(from) ?? 1), 3) }; })
    .sort((a, b) => a.from.localeCompare(b.from) || b.count - a.count || a.to.localeCompare(b.to));
  const top_sequences = [...ngrams.entries()].map(([k, count]) => ({ sequence: k.split("|"), count }))
    .sort((a, b) => b.count - a.count || a.sequence.join().localeCompare(b.sequence.join())).slice(0, 6);

  // Entropía normalizada de las transiciones (≈0 ⇒ comportamiento guionizado/repetitivo)
  const totalT = [...trans.values()].reduce((a, b) => a + b, 0);
  const H = totalT ? -[...trans.values()].reduce((a, c) => a + (c / totalT) * Math.log2(c / totalT), 0) : 0;
  const navigation_entropy = trans.size > 1 ? round(H / Math.log2(trans.size), 3) : 0;

  // Burstiness B = (σ−μ)/(σ+μ) sobre intervalos entre eventos
  const gaps: number[] = [];
  for (let i = 1; i < events.length; i++) gaps.push((Date.parse(events[i].ts) - Date.parse(events[i - 1].ts)) / 1000);
  const mu = gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length);
  const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - mu) ** 2, 0) / Math.max(1, gaps.length));
  const burstiness = gaps.length > 2 && sd + mu > 0 ? round((sd - mu) / (sd + mu), 3) : 0;
  const sorted = [...gaps].sort((a, b) => a - b);
  const median_gap_s = sorted.length ? round(sorted[Math.floor(sorted.length / 2)], 1) : null;

  const sessRows = await all<{ session_id: string; started_at: string; device_hash: string | null; net_hash: string | null; ua_family: string | null }>(
    "SELECT session_id,started_at,device_hash,net_hash,ua_family FROM sessions WHERE user_hash=? ORDER BY started_at", userHash);
  const sessions = sessRows.map((s) => {
    const evs = bySession.get(s.session_id) ?? [];
    return {
      ...s,
      duration_s: evs.length > 1 ? Math.round((Date.parse(evs.at(-1)!.ts) - Date.parse(evs[0].ts)) / 1000) : 0,
      events: evs.length,
      reviews: evs.filter((e) => e.type === "review.create").length,
      path: evs.map((e) => ACTION_LABEL[e.type] ?? e.type),
    };
  });

  const analyses = await analysesForUser(userHash);
  const byReview = new Map(analyses.map((a) => [a.review_id, a]));
  const reviews = (await all<{ review_id: string; name: string; rating: number; created_at: string; status: string; version: number }>(
    "SELECT r.review_id,b.name,r.rating,r.created_at,r.status,r.version FROM reviews r JOIN businesses b ON b.business_hash=r.business_hash WHERE r.user_hash=? ORDER BY r.created_at", userHash))
    .map((r) => {
      const a = byReview.get(r.review_id);
      return { review_id: r.review_id, business: r.name, rating: r.rating, created_at: r.created_at, status: r.status, version: r.version, ipr: a?.ipr ?? null, level: a?.priority_level ?? null, case_id: a?.case_id ?? null };
    });

  // ---- Anomalía conductual (AC) ----
  const factors: AnomalyFactor[] = [];
  const add = (factor: string, points: number, detail: string) => { if (points > 0) factors.push({ factor, points: round(points, 1), detail }); };
  add("Dispositivo compartido", Math.min(25, summary.shared_device_accounts * 12.5), `${summary.shared_device_accounts} otra(s) cuenta(s) usan el mismo dispositivo seudonimizado`);
  add("Red compartida", Math.min(10, summary.shared_network_accounts * 2.5), `${summary.shared_network_accounts} cuenta(s) en el mismo prefijo de red`);
  add("Automatización", summary.automation_flags ? 20 : 0, `${summary.automation_flags} evento(s) con indicador de navegador automatizado`);
  add("Ráfagas de actividad", burstiness > 0.4 ? 15 * burstiness : 0, `burstiness B = ${burstiness}`);
  add("Navegación guionizada", events.length >= 8 && navigation_entropy < 0.45 ? 15 * (1 - navigation_entropy) : 0, `entropía normalizada = ${navigation_entropy}`);
  add("Actividad nocturna", summary.nocturnal_ratio > 0.4 ? 10 : 0, `${Math.round(summary.nocturnal_ratio * 100)} % de eventos entre 00:00 y 06:00`);
  add("Accesos fallidos", summary.failed_logins >= 3 ? 10 : 0, `${summary.failed_logins} inicios de sesión fallidos`);
  const noPrior = reviews.filter((r) => {
    const ev = events.find((e) => e.type === "review.create" && e.review_id === r.review_id);
    if (!ev) return false;
    return !events.some((e) => e.type === "business.view" && e.session_id === ev.session_id && e.ts <= ev.ts);
  }).length;
  add("Reseñas sin visita previa", reviews.length ? 15 * (noPrior / reviews.length) : 0, `${noPrior}/${reviews.length} reseñas sin ver el perfil del negocio en la sesión`);
  add("Eliminación posterior", summary.deleted_reviews ? Math.min(10, summary.deleted_reviews * 5) : 0, `${summary.deleted_reviews} reseña(s) eliminada(s)`);
  const anomaly = round(Math.min(100, factors.reduce((a, f) => a + f.points, 0)), 1);

  const iprs = analyses.map((a) => a.ipr);
  const max_ipr = iprs.length ? Math.max(...iprs) : 0;
  const mean_ipr = iprs.length ? iprs.reduce((a, b) => a + b, 0) / iprs.length : 0;
  const iru = round(IRU_WEIGHTS.max_ipr * max_ipr + IRU_WEIGHTS.mean_ipr * mean_ipr + IRU_WEIGHTS.anomaly * anomaly, 1);
  const evidence = await userEvidence(analyses, anomaly);

  const profile: Omit<UserProfile, "profile_hash"> = {
    profile_version: PROFILE_VERSION,
    user_hash: userHash, alias: u.alias, registered_at: u.registered_at,
    first_seen: events[0]?.ts ?? null, last_seen: events.at(-1)?.ts ?? null,
    totals: { events: events.length, sessions: sessions.length, reviews: reviews.length, deleted: summary.deleted_reviews, edited: summary.edited_reviews },
    hourly, weekday, transitions, top_sequences, navigation_entropy, burstiness, median_gap_s, sessions,
    devices: summary.devices, networks: summary.networks,
    shared_device_accounts: summary.shared_device_accounts, shared_network_accounts: summary.shared_network_accounts,
    reviews,
    anomaly: { score: anomaly, factors: factors.sort((a, b) => b.points - a.points) },
    risk: {
      iru, level: levelFor(iru), max_ipr: round(max_ipr, 1), mean_ipr: round(mean_ipr, 1), anomaly, analyzed_reviews: iprs.length,
      formula: "IRU = 0,5·máx(IPR) + 0,3·media(IPR) + 0,2·AC", evidence,
    },
  };
  return { ...profile, profile_hash: sha256(canonicalJson(profile)) };
}

/** Ranking de usuarios por IRU (para el panel y el recurso MCP de perfiles). */
export async function riskRanking(limit = 100) {
  const users = await all<{ user_hash: string }>("SELECT user_hash FROM users");
  const profiles = await Promise.all(users.map((u) => buildUserProfile(u.user_hash)));
  return profiles
    .filter((p): p is UserProfile => !!p)
    .map((p) => ({ user_hash: p.user_hash, alias: p.alias, registered_at: p.registered_at, last_seen: p.last_seen, reviews: p.totals.reviews, sessions: p.totals.sessions, devices: p.devices.length, ...p.risk }))
    .sort((a, b) => b.iru - a.iru)
    .slice(0, limit);
}
