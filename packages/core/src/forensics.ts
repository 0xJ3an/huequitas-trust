/**
 * Análisis forense avanzado:
 *  1. Replay de sesión: reconstrucción determinista, paso a paso, de lo que hizo el usuario
 *     (pantalla, acción, tiempos reales entre eventos, anomalías) a partir de los eventos encadenados.
 *  2. Huella conductual y replicación: firma de secuencia + ritmo por usuario y búsqueda de
 *     otras cuentas que replican el mismo patrón (indicador de automatización/coordinación).
 *  3. Grafo de vínculos: usuarios ↔ dispositivos ↔ redes ↔ negocios ↔ reseñas similares.
 */
import { canonicalJson, sha256 } from "./crypto.ts";
import { all, get, parseJson } from "./db.ts";
import { rowToEvent, type StoredEvent } from "./events.ts";
import { mulberry32, round } from "./model.ts";
import { ACTION_LABEL } from "./profile.ts";
import { cosineSimilarity } from "./text.ts";
import type { RelationshipSignal } from "./resources.ts";
import { INSTRUMENTED_SOURCES } from "./telemetry.ts";

// ======================================================================
// 1. REPLAY DE SESIÓN
// ======================================================================

export type Screen = "inicio" | "busqueda" | "negocio" | "formulario" | "publicada" | "auth" | "salida";

export interface ReplayStep {
  i: number;
  seq: number;
  ts: string;
  offset_ms: number;
  delta_ms: number;
  type: string;
  action: string;
  screen: Screen;
  business: string | null;
  detail: string;
  anomalies: string[];
  hash: string;
  prev_hash: string;
}

export interface SessionReplay {
  session_id: string;
  user_hash: string | null;
  alias: string | null;
  account_age_at_start_h: number | null;
  started_at: string;
  duration_ms: number;
  device_hash: string | null;
  net_hash: string | null;
  ua_family: string | null;
  review: { review_id: string; rating: number; text: string; compose_ms: number | null; keystrokes: number | null; pasted: boolean; chars_per_s: number | null } | null;
  steps: ReplayStep[];
  anomaly_count: number;
  verdict: string[];
  replay_hash: string;
}

const SCREEN: Record<string, Screen> = {
  "auth.register": "auth", "auth.login": "auth", "auth.logout": "salida", "page.view": "inicio", search: "busqueda",
  "business.view": "negocio", "review.form_open": "formulario", "review.create": "publicada", "review.edit": "publicada", "review.delete": "publicada",
};

export async function sessionReplay(sessionId: string): Promise<SessionReplay | null> {
  const s = await get<{ session_id: string; user_hash: string | null; started_at: string; device_hash: string | null; net_hash: string | null; ua_family: string | null }>(
    "SELECT * FROM sessions WHERE session_id=?", sessionId);
  if (!s) return null;
  const events = (await all<Record<string, unknown>>("SELECT * FROM events WHERE session_id=? AND source<>'system' ORDER BY ts, seq", sessionId)).map(rowToEvent);
  if (!events.length) return null;
  const user = s.user_hash ? await get<{ alias: string; registered_at: string }>("SELECT alias, registered_at FROM users WHERE user_hash=?", s.user_hash) : undefined;
  const bizNames = new Map((await all<{ business_hash: string; name: string }>("SELECT business_hash,name FROM businesses")).map((b) => [b.business_hash, b.name]));
  const reviewEv = events.find((e) => e.type === "review.create");
  const reviewRow = reviewEv?.review_id ? await get<{ review_id: string; rating: number; text: string; compose_ms: number; keystrokes: number; pasted: number }>(
    "SELECT r.review_id, r.rating, COALESCE((SELECT text FROM review_versions v WHERE v.review_id=r.review_id AND v.version=1), r.text) AS text, r.compose_ms, r.keystrokes, r.pasted FROM reviews r WHERE r.review_id=?", reviewEv.review_id) : undefined;

  const t0 = Date.parse(events[0].ts);
  const viewed = new Set<string>();
  let navBefore = 0;
  const steps: ReplayStep[] = events.map((e, i) => {
    const t = Date.parse(e.ts);
    const delta = i ? t - Date.parse(events[i - 1].ts) : 0;
    const p = e.payload as Record<string, unknown>;
    const biz = e.business_hash ? bizNames.get(e.business_hash) ?? null : null;
    const anomalies: string[] = [];
    let detail = "";
    switch (e.type) {
      case "auth.register": detail = "Alta de cuenta"; break;
      case "auth.login": detail = p.result === "failure" ? "Intento fallido" : "Acceso correcto"; if (p.result === "failure") anomalies.push("Inicio de sesión fallido"); break;
      case "page.view": detail = String(p.path ?? "/"); navBefore++; break;
      case "search": detail = `“${p.term ?? ""}”`; navBefore++; break;
      case "business.view": {
        const d = Number(p.duration_ms ?? 0);
        detail = d ? `${(d / 1000).toFixed(0)} s en el perfil` : "Abre el perfil";
        if (e.business_hash) viewed.add(e.business_hash);
        navBefore++;
        if (d > 0 && d < 3000) anomalies.push("Permanencia < 3 s en el perfil");
        break;
      }
      case "review.form_open": detail = "Abre el formulario de reseña"; break;
      case "review.create": {
        const cms = Number(p.compose_ms ?? -1);
        const len = Number(p.text_length ?? 0);
        detail = `${p.rating}★ · ${len} caracteres · redacción ${cms >= 0 ? (cms / 1000).toFixed(0) + " s" : "n/d"}`;
        // Solo es anomalía si el origen podía observar la navegación (cobertura de telemetría)
        if (INSTRUMENTED_SOURCES.has(e.source)) {
          if (e.business_hash && !viewed.has(e.business_hash)) anomalies.push("Publica sin visitar el perfil del negocio");
          if (navBefore === 0) anomalies.push("Sin navegación previa en la sesión");
        } else detail += " · origen sin telemetría de navegación (ausencia de datos, no anomalía)";
        if (p.pasted) anomalies.push("Texto pegado (no tecleado)");
        if (cms > 0 && len / (cms / 1000) > 15) anomalies.push(`Velocidad de escritura ${(len / (cms / 1000)).toFixed(0)} car/s (> 15)`);
        if (Number(p.keystrokes ?? -1) >= 0 && len > 40 && Number(p.keystrokes) < len * 0.3) anomalies.push(`Solo ${p.keystrokes} pulsaciones para ${len} caracteres`);
        if (user && t - Date.parse(user.registered_at) < 3600_000) anomalies.push(`Cuenta creada hace ${Math.round((t - Date.parse(user.registered_at)) / 60000)} min`);
        break;
      }
      case "review.edit": detail = `Edita la reseña (v${p.version ?? "?"})`; anomalies.push("Modificación posterior"); break;
      case "review.delete": detail = "Elimina la reseña"; anomalies.push("Supresión de contenido"); break;
      case "auth.logout": detail = "Cierra la sesión"; break;
    }
    if (p.automation_flag) anomalies.push("Navegador automatizado (navigator.webdriver)");
    if (i > 0 && delta < 1000 && e.type !== "auth.logout" && e.type !== events[i - 1].type) anomalies.push(`Acción a ${delta} ms de la anterior`);
    return {
      i, seq: e.seq, ts: e.ts, offset_ms: t - t0, delta_ms: delta, type: e.type, action: ACTION_LABEL[e.type] ?? e.type,
      screen: SCREEN[e.type] ?? "inicio", business: biz, detail, anomalies, hash: e.hash, prev_hash: e.prev_hash,
    };
  });

  const comp = reviewRow ? {
    review_id: reviewRow.review_id, rating: reviewRow.rating, text: reviewRow.text,
    compose_ms: reviewRow.compose_ms >= 0 ? reviewRow.compose_ms : null, keystrokes: reviewRow.keystrokes >= 0 ? reviewRow.keystrokes : null,
    pasted: reviewRow.pasted === 1,
    chars_per_s: reviewRow.compose_ms > 0 ? round(reviewRow.text.length / (reviewRow.compose_ms / 1000), 1) : null,
  } : null;
  const anomaly_count = steps.reduce((a, s) => a + s.anomalies.length, 0);
  const verdict: string[] = [];
  if (steps.some((s) => s.anomalies.some((a) => a.startsWith("Publica sin visitar")))) verdict.push("La reseña se publicó sin interacción previa con el negocio.");
  if (comp?.pasted || (comp?.chars_per_s ?? 0) > 15) verdict.push("La composición del texto no es compatible con escritura humana en el formulario.");
  if (steps.some((s) => s.anomalies.some((a) => a.startsWith("Navegador automatizado")))) verdict.push("La sesión declara un navegador controlado por automatización.");
  if (!verdict.length) verdict.push("La secuencia es compatible con uso habitual de la plataforma.");

  const core = { session_id: sessionId, steps: steps.map((s) => [s.seq, s.type, s.offset_ms, s.hash]), review: comp?.review_id ?? null };
  return {
    session_id: sessionId, user_hash: s.user_hash, alias: user?.alias ?? null,
    account_age_at_start_h: user ? round((t0 - Date.parse(user.registered_at)) / 3600_000, 2) : null,
    started_at: events[0].ts, duration_ms: Date.parse(events.at(-1)!.ts) - t0, device_hash: s.device_hash, net_hash: s.net_hash, ua_family: s.ua_family,
    review: comp, steps, anomaly_count, verdict, replay_hash: sha256(canonicalJson(core)),
  };
}

export async function sessionsForUser(userHash: string) {
  return await all<{ session_id: string; started_at: string; events: number; reviews: number }>(
    `SELECT s.session_id, s.started_at,
            (SELECT COUNT(*) FROM events e WHERE e.session_id=s.session_id AND e.source<>'system') AS events,
            (SELECT COUNT(*) FROM events e WHERE e.session_id=s.session_id AND e.type='review.create') AS reviews
       FROM sessions s WHERE s.user_hash=? ORDER BY s.started_at`, userHash);
}

// ======================================================================
// 2. HUELLA CONDUCTUAL Y REPLICACIÓN DE PATRONES
// ======================================================================

/** Alfabeto de acciones para codificar secuencias (cada sesión → cadena). */
const SYMBOL: Record<string, string> = {
  "auth.register": "R", "auth.login": "L", "auth.logout": "O", "page.view": "P", search: "S", "business.view": "B",
  "review.form_open": "F", "review.create": "C", "review.edit": "E", "review.delete": "D",
};
/** Intervalos entre acciones en 6 bandas logarítmicas: <2 s, <10 s, <30 s, <2 min, <10 min, ≥10 min. */
const BANDS = [2000, 10000, 30000, 120000, 600000];
const band = (ms: number) => { const i = BANDS.findIndex((b) => ms < b); return i < 0 ? BANDS.length : i; };

export interface BehaviorSignature {
  user_hash: string;
  sequences: string[];
  review_sequence: string | null;
  timing: number[];
  hour_profile: number[];
  compose: { pasted_ratio: number; mean_cps: number | null };
  signature_hash: string;
}

function signatureFromEvents(userHash: string, events: StoredEvent[]): BehaviorSignature | null {
  if (!events.length) return null;
  const bySes = new Map<string, StoredEvent[]>();
  for (const e of events) { const k = e.session_id ?? "-"; if (!bySes.has(k)) bySes.set(k, []); bySes.get(k)!.push(e); }
  const sequences = [...bySes.values()].map((evs) => evs.map((e) => SYMBOL[e.type] ?? "?").join(""));
  const reviewSeq = sequences.find((s) => s.includes("C")) ?? null;
  const timing = new Array(BANDS.length + 1).fill(0);
  for (const evs of bySes.values()) for (let i = 1; i < evs.length; i++) timing[band(Date.parse(evs[i].ts) - Date.parse(evs[i - 1].ts))]++;
  const tot = timing.reduce((a, b) => a + b, 0) || 1;
  const hour = new Array(6).fill(0); // franjas de 4 h
  for (const e of events) hour[Math.floor(((new Date(e.ts).getUTCHours() + 19) % 24) / 4)]++;
  const htot = hour.reduce((a, b) => a + b, 0) || 1;
  const creates = events.filter((e) => e.type === "review.create").map((e) => e.payload as Record<string, number | boolean>);
  const cps = creates.filter((p) => Number(p.compose_ms) > 0).map((p) => Number(p.text_length) / (Number(p.compose_ms) / 1000));
  const sig = {
    user_hash: userHash, sequences, review_sequence: reviewSeq,
    timing: timing.map((v) => round(v / tot, 3)), hour_profile: hour.map((v) => round(v / htot, 3)),
    compose: { pasted_ratio: creates.length ? round(creates.filter((p) => p.pasted).length / creates.length, 2) : 0, mean_cps: cps.length ? round(cps.reduce((a, b) => a + b, 0) / cps.length, 1) : null },
  };
  return { ...sig, signature_hash: sha256(canonicalJson(sig)) };
}

/** Carga en bloque las huellas (una sola consulta por lote), opcionalmente con tiempo de corte. */
async function loadSignatures(userHashes: string[], cutoff?: string): Promise<Map<string, BehaviorSignature>> {
  const out = new Map<string, BehaviorSignature>();
  for (let i = 0; i < userHashes.length; i += 200) {
    const chunk = userHashes.slice(i, i + 200);
    const params: unknown[] = [...chunk];
    let sql = `SELECT * FROM events WHERE user_hash IN (${chunk.map(() => "?").join(",")}) AND source<>'system'`;
    if (cutoff) { sql += " AND ts <= ?"; params.push(cutoff); }
    const rows = (await all<Record<string, unknown>>(sql + " ORDER BY ts, seq", ...params)).map(rowToEvent);
    const by = new Map<string, StoredEvent[]>();
    for (const e of rows) { if (!by.has(e.user_hash!)) by.set(e.user_hash!, []); by.get(e.user_hash!)!.push(e); }
    for (const [u, evs] of by) { const sig = signatureFromEvents(u, evs); if (sig) out.set(u, sig); }
  }
  return out;
}

async function loadTexts(userHashes: string[], cutoff?: string): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (let i = 0; i < userHashes.length; i += 300) {
    const chunk = userHashes.slice(i, i + 300);
    const params: unknown[] = [...chunk];
    let sql = `SELECT user_hash, text FROM reviews WHERE user_hash IN (${chunk.map(() => "?").join(",")})`;
    if (cutoff) { sql += " AND created_at <= ?"; params.push(cutoff); }
    for (const r of await all<{ user_hash: string; text: string }>(sql, ...params)) {
      if (!out.has(r.user_hash)) out.set(r.user_hash, []);
      out.get(r.user_hash)!.push(r.text);
    }
  }
  return out;
}

export async function behaviorSignature(userHash: string, cutoff?: string): Promise<BehaviorSignature | null> {
  return (await loadSignatures([userHash], cutoff)).get(userHash) ?? null;
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
/** Ecuación (21): S_s = 1 − d_L(A_u, A_v) / max(|A_u|, |A_v|). Ej.: LFCO vs LFBO ⇒ 0,75. */
export const sequenceSimilarity = (a: string, b: string) => (a.length || b.length ? 1 - levenshtein(a, b) / Math.max(a.length, b.length) : 0);
function vecCos(a: number[], b: number[]) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}

export interface ReplicaMatch {
  user_hash: string;
  score: number;
  sequence_similarity: number;
  timing_similarity: number;
  composition_similarity: number;
  text_similarity: number;
  shared_device: boolean;
  shared_network: boolean;
  shared_business: boolean;
  review_sequence: string | null;
}

/** Ecuación (20): S(u,v) = 0,40·S_s + 0,25·S_r + 0,15·S_c + 0,20·S_t (componentes en [0,1]). */
function pairScore(t: BehaviorSignature, s: BehaviorSignature, tTexts: string[], sTexts: string[]) {
  const seq = t.review_sequence && s.review_sequence ? sequenceSimilarity(t.review_sequence, s.review_sequence)
    : Math.max(0, ...t.sequences.flatMap((a) => s.sequences.map((b) => sequenceSimilarity(a, b))));
  const tim = vecCos(t.timing, s.timing);
  const compo = 1 - Math.min(1, Math.abs(t.compose.pasted_ratio - s.compose.pasted_ratio) * 0.6 +
    (t.compose.mean_cps !== null && s.compose.mean_cps !== null ? Math.min(1, Math.abs(t.compose.mean_cps - s.compose.mean_cps) / 20) * 0.4 : 0.2));
  const txt = tTexts.length && sTexts.length ? Math.max(...tTexts.flatMap((a) => sTexts.map((b) => cosineSimilarity(a, b)))) : 0;
  return { seq, tim, compo, txt, score: 0.4 * seq + 0.25 * tim + 0.15 * compo + 0.2 * txt };
}

async function linkSets(userHash: string) {
  const dev = new Set((await all<{ d: string }>("SELECT DISTINCT device_hash d FROM sessions WHERE user_hash=? AND device_hash IS NOT NULL", userHash)).map((r) => r.d));
  const net = new Set((await all<{ n: string }>("SELECT DISTINCT net_hash n FROM sessions WHERE user_hash=? AND net_hash IS NOT NULL", userHash)).map((r) => r.n));
  const biz = new Set((await all<{ b: string }>("SELECT DISTINCT business_hash b FROM reviews WHERE user_hash=?", userHash)).map((r) => r.b));
  return { dev, net, biz };
}

/**
 * Busca cuentas cuyo patrón de movimientos replica el del usuario objetivo.
 * score = 0,40·secuencia + 0,25·ritmo + 0,15·composición + 0,20·texto (similitud de reseñas)
 */
export async function findBehavioralReplicas(userHash: string, limit = 10, minScore = 0.6) {
  const target = await behaviorSignature(userHash);
  if (!target) return null;
  const candidates = (await all<{ user_hash: string }>("SELECT user_hash FROM users WHERE user_hash<>? ORDER BY registered_at DESC LIMIT 2000", userHash)).map((c) => c.user_hash);
  const sigs = await loadSignatures(candidates);
  const texts = await loadTexts([userHash, ...candidates]);
  const tTexts = texts.get(userHash) ?? [];
  const links = await linkSets(userHash);
  const sessRows = await all<{ user_hash: string; device_hash: string | null; net_hash: string | null }>("SELECT user_hash, device_hash, net_hash FROM sessions WHERE user_hash IS NOT NULL");
  const bizRows = await all<{ user_hash: string; business_hash: string }>("SELECT DISTINCT user_hash, business_hash FROM reviews");
  const matches: ReplicaMatch[] = [];
  for (const [u, s] of sigs) {
    const p = pairScore(target, s, tTexts, texts.get(u) ?? []);
    if (p.score < minScore) continue;
    matches.push({
      user_hash: u, score: round(p.score, 3), sequence_similarity: round(p.seq, 3), timing_similarity: round(p.tim, 3),
      composition_similarity: round(p.compo, 3), text_similarity: round(p.txt, 3),
      shared_device: sessRows.some((r) => r.user_hash === u && r.device_hash !== null && links.dev.has(r.device_hash)),
      shared_network: sessRows.some((r) => r.user_hash === u && r.net_hash !== null && links.net.has(r.net_hash)),
      shared_business: bizRows.some((r) => r.user_hash === u && links.biz.has(r.business_hash)),
      review_sequence: s.review_sequence,
    });
  }
  matches.sort((a, b) => b.score - a.score);
  const strong = matches.filter((m) => m.score >= 0.8);
  return {
    target,
    method: "S(u,v) = 0,40·S_s (Levenshtein, Ec. 21) + 0,25·S_r (coseno de bandas temporales) + 0,15·S_c (composición) + 0,20·S_t (coseno de texto) — Ec. (20)",
    replicas: matches.slice(0, limit),
    strong_replicas: strong.length,
    replicated_pattern: strong.length >= 2,
    interpretation: strong.length >= 2
      ? `${strong.length} cuentas replican el patrón de movimientos con similitud ≥ 0,80: indicio de guion automatizado u operación coordinada.`
      : strong.length === 1 ? "Una cuenta replica el patrón; requiere verificación." : "No se encontraron réplicas fuertes del patrón.",
  };
}

/**
 * Señal relacional x₈ (Ec. 22): x₈ = max_{v∈Uᵢ} S(uᵢ, v), con Uᵢ = cuentas elegibles distintas de uᵢ y
 * actividad hasta tᵢ: comparten dispositivo o red, reseñaron el mismo negocio o publicaron en ±7 días.
 * Solo se usan eventos con ts ≤ tᵢ (reproducibilidad histórica).
 */
export async function relationshipSignal(userHash: string, cutoff: string, maxCandidates = 300): Promise<RelationshipSignal> {
  const links = await linkSets(userHash);
  const t = Date.parse(cutoff);
  const lo = new Date(t - 7 * 86400_000).toISOString();
  const cands = new Set<string>();
  const add = (rows: { u: string | null }[]) => { for (const r of rows) if (r.u && r.u !== userHash) cands.add(r.u); };
  const inList = (n: number) => new Array(n).fill("?").join(",");
  if (links.dev.size) add(await all<{ u: string }>(`SELECT DISTINCT user_hash u FROM sessions WHERE device_hash IN (${inList(links.dev.size)}) AND started_at <= ?`, ...links.dev, cutoff));
  const sharedDev = cands.size;
  const before = new Set(cands);
  if (links.net.size) add(await all<{ u: string }>(`SELECT DISTINCT user_hash u FROM sessions WHERE net_hash IN (${inList(links.net.size)}) AND started_at <= ?`, ...links.net, cutoff));
  const sharedNet = [...cands].filter((c) => !before.has(c)).length;
  if (links.biz.size) add(await all<{ u: string }>(`SELECT DISTINCT user_hash u FROM reviews WHERE business_hash IN (${inList(links.biz.size)}) AND created_at <= ?`, ...links.biz, cutoff));
  add(await all<{ u: string }>("SELECT DISTINCT user_hash u FROM reviews WHERE created_at > ? AND created_at <= ? ORDER BY u LIMIT ?", lo, cutoff, maxCandidates));
  const list = [...cands].sort().slice(0, maxCandidates);
  const empty: RelationshipSignal = { user_hash: userHash, cutoff, candidates: 0, max_score: 0, components: null, top_account: null, shared_device_accounts: sharedDev, shared_network_accounts: sharedNet, method: "S(u,v) Ec. (20)–(22)" };
  const target = (await loadSignatures([userHash], cutoff)).get(userHash);
  if (!target || !list.length) return empty;
  const sigs = await loadSignatures(list, cutoff);
  const texts = await loadTexts([userHash, ...list], cutoff);
  const tTexts = texts.get(userHash) ?? [];
  let best: { u: string; p: ReturnType<typeof pairScore> } | null = null;
  for (const [u, s] of sigs) {
    const p = pairScore(target, s, tTexts, texts.get(u) ?? []);
    if (!best || p.score > best.p.score) best = { u, p };
  }
  if (!best) return { ...empty, candidates: 0 };
  return {
    ...empty, candidates: sigs.size, max_score: round(best.p.score, 4), top_account: best.u,
    components: { sequence: round(best.p.seq, 4), rhythm: round(best.p.tim, 4), composition: round(best.p.compo, 4), text: round(best.p.txt, 4) },
  };
}

// ======================================================================
// 3. GRAFO DE VÍNCULOS
// ======================================================================

export type NodeKind = "user" | "device" | "network" | "business" | "review";
export interface GraphNode { id: string; kind: NodeKind; label: string; level: string | null; score: number | null; x: number; y: number; degree: number }
export interface GraphEdge { source: string; target: string; kind: "usa_dispositivo" | "usa_red" | "reseña" | "sobre" | "similar"; weight: number; label?: string }
export interface EntityGraph { nodes: GraphNode[]; edges: GraphEdge[]; focus: string | null; stats: Record<string, number> }

/**
 * Construye el grafo a partir de usuarios semilla (por defecto: autores de alertas alta/crítica)
 * expandiendo a sus dispositivos, redes, reseñas y negocios, más las cuentas que comparten esos nodos.
 */
export async function entityGraph(opts: { focusUser?: string; levels?: string[]; maxUsers?: number } = {}): Promise<EntityGraph> {
  const levels = opts.levels ?? ["critical", "high"];
  let seeds: string[];
  if (opts.focusUser) seeds = [opts.focusUser];
  else seeds = (await all<{ user_hash: string }>(`SELECT DISTINCT user_hash FROM alerts WHERE priority_level IN (${levels.map(() => "?").join(",")})`, ...levels)).map((r) => r.user_hash);

  const users = new Set(seeds);
  // expansión de un salto por dispositivo/red compartidos
  for (const u of seeds) {
    for (const r of await all<{ user_hash: string }>(`SELECT DISTINCT s2.user_hash FROM sessions s1 JOIN sessions s2 ON (s1.device_hash=s2.device_hash OR s1.net_hash=s2.net_hash)
       WHERE s1.user_hash=? AND s2.user_hash IS NOT NULL`, u)) users.add(r.user_hash);
  }
  const userList = [...users].slice(0, opts.maxUsers ?? 80);
  const nodes = new Map<string, Omit<GraphNode, "x" | "y" | "degree">>();
  const edges: GraphEdge[] = [];
  const latest = new Map((await all<{ user_hash: string; review_id: string; ipr: number; priority_level: string; case_id: string }>(
    `SELECT a.user_hash, a.review_id, a.ipr, a.priority_level, a.case_id FROM analyses a JOIN (SELECT review_id, MAX(created_at) m FROM analyses GROUP BY review_id) l
      ON l.review_id=a.review_id AND l.m=a.created_at`)).map((r) => [r.review_id, r]));
  const userMax = new Map<string, { ipr: number; level: string }>();
  for (const r of latest.values()) { const m = userMax.get(r.user_hash); if (!m || r.ipr > m.ipr) userMax.set(r.user_hash, { ipr: r.ipr, level: r.priority_level }); }

  const placeholders = userList.map(() => "?").join(",");
  for (const u of userList) {
    const m = userMax.get(u);
    nodes.set(u, { id: u, kind: "user", label: u.slice(0, 12), level: m?.level ?? null, score: m?.ipr ?? null });
  }
  if (userList.length) {
    const ses = await all<{ user_hash: string; device_hash: string | null; net_hash: string | null; n: number }>(
      `SELECT user_hash, device_hash, net_hash, COUNT(*) n FROM sessions WHERE user_hash IN (${placeholders}) GROUP BY user_hash, device_hash, net_hash`, ...userList);
    const devUsers = new Map<string, Set<string>>(), netUsers = new Map<string, Set<string>>();
    for (const s of ses) {
      if (s.device_hash) { if (!devUsers.has(s.device_hash)) devUsers.set(s.device_hash, new Set()); devUsers.get(s.device_hash)!.add(s.user_hash); }
      if (s.net_hash) { if (!netUsers.has(s.net_hash)) netUsers.set(s.net_hash, new Set()); netUsers.get(s.net_hash)!.add(s.user_hash); }
    }
    // Solo se dibujan dispositivos/redes compartidos (son los que revelan vínculos)
    for (const [d, us] of devUsers) if (us.size > 1 || opts.focusUser) {
      nodes.set(d, { id: d, kind: "device", label: d.slice(0, 10), level: null, score: us.size });
      for (const u of us) edges.push({ source: u, target: d, kind: "usa_dispositivo", weight: 1 });
    }
    for (const [n, us] of netUsers) if (us.size > 1 || opts.focusUser) {
      nodes.set(n, { id: n, kind: "network", label: n.slice(0, 10), level: null, score: us.size });
      for (const u of us) edges.push({ source: u, target: n, kind: "usa_red", weight: 1 });
    }
    const revs = await all<{ review_id: string; user_hash: string; business_hash: string; rating: number; text: string; name: string }>(
      `SELECT r.review_id, r.user_hash, r.business_hash, r.rating, r.text, b.name FROM reviews r JOIN businesses b ON b.business_hash=r.business_hash WHERE r.user_hash IN (${placeholders})`, ...userList);
    for (const r of revs) {
      const a = latest.get(r.review_id);
      nodes.set(r.review_id, { id: r.review_id, kind: "review", label: `${r.rating}★`, level: a?.priority_level ?? null, score: a?.ipr ?? null });
      if (!nodes.has(r.business_hash)) nodes.set(r.business_hash, { id: r.business_hash, kind: "business", label: r.name, level: null, score: null });
      edges.push({ source: r.user_hash, target: r.review_id, kind: "reseña", weight: 1 });
      edges.push({ source: r.review_id, target: r.business_hash, kind: "sobre", weight: 1, label: `${r.rating}★` });
    }
    // aristas de similitud textual entre reseñas del grafo
    for (let i = 0; i < revs.length; i++) for (let j = i + 1; j < revs.length; j++) {
      if (revs[i].user_hash === revs[j].user_hash) continue;
      const sim = cosineSimilarity(revs[i].text, revs[j].text);
      if (sim >= 0.82) edges.push({ source: revs[i].review_id, target: revs[j].review_id, kind: "similar", weight: round(sim, 2), label: sim.toFixed(2) });
    }
  }
  const laid = layout([...nodes.values()], edges);
  const degree = new Map<string, number>();
  for (const e of edges) { degree.set(e.source, (degree.get(e.source) ?? 0) + 1); degree.set(e.target, (degree.get(e.target) ?? 0) + 1); }
  const outNodes = laid.map((n) => ({ ...n, degree: degree.get(n.id) ?? 0 }));
  const count = (k: NodeKind) => outNodes.filter((n) => n.kind === k).length;
  return {
    nodes: outNodes, edges, focus: opts.focusUser ?? null,
    stats: { usuarios: count("user"), dispositivos_compartidos: count("device"), redes_compartidas: count("network"), negocios: count("business"), resenas: count("review"), similitudes: edges.filter((e) => e.kind === "similar").length },
  };
}

/** Disposición Fruchterman–Reingold determinista (semilla fija ⇒ mismo dibujo). */
function layout(nodes: Omit<GraphNode, "x" | "y" | "degree">[], edges: GraphEdge[]): (Omit<GraphNode, "degree">)[] {
  const W = 1000, H = 700, n = nodes.length || 1;
  const rnd = mulberry32(1337);
  const idx = new Map(nodes.map((nd, i) => [nd.id, i]));
  const pos = nodes.map(() => ({ x: rnd() * W, y: rnd() * H, dx: 0, dy: 0 }));
  const k = Math.sqrt((W * H) / n) * 0.5;
  let t = W / 8;
  for (let it = 0; it < 320; it++) {
    for (const p of pos) { p.dx = 0; p.dy = 0; }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = pos[i].x - pos[j].x, dy = pos[i].y - pos[j].y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = (k * k) / d;
      pos[i].dx += (dx / d) * f; pos[i].dy += (dy / d) * f; pos[j].dx -= (dx / d) * f; pos[j].dy -= (dy / d) * f;
    }
    for (const e of edges) {
      const a = idx.get(e.source), b = idx.get(e.target);
      if (a === undefined || b === undefined) continue;
      const dx = pos[a].x - pos[b].x, dy = pos[a].y - pos[b].y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = (d * d) / k;
      pos[a].dx -= (dx / d) * f; pos[a].dy -= (dy / d) * f; pos[b].dx += (dx / d) * f; pos[b].dy += (dy / d) * f;
    }
    for (const p of pos) {
      // gravedad hacia el centro para que los componentes aislados no se dispersen
      p.dx += (W / 2 - p.x) * 0.12; p.dy += (H / 2 - p.y) * 0.16;
      const d = Math.max(0.01, Math.hypot(p.dx, p.dy));
      p.x = Math.min(W - 40, Math.max(40, p.x + (p.dx / d) * Math.min(d, t)));
      p.y = Math.min(H - 40, Math.max(30, p.y + (p.dy / d) * Math.min(d, t)));
    }
    t *= 0.975;
  }
  return nodes.map((nd, i) => ({ ...nd, x: round(pos[i].x, 1), y: round(pos[i].y, 1) }));
}

// ======================================================================
// 4. INVESTIGACIONES DE IA (cola de revisión humana)
// ======================================================================

export interface InvestigationRow {
  investigation_id: string; case_id: string; agent: string; provider: string; model: string | null; status: string;
  hypothesis: string; suggested_priority: string; confidence: number; dossier: Record<string, unknown>; validation: Record<string, unknown>;
  trace: unknown[]; created_at: string; reviewed_by: string | null; reviewed_at: string | null; review_note: string | null; hash: string;
}

export async function listInvestigations(status?: string) {
  const rows = status
    ? await all<Record<string, unknown>>("SELECT * FROM investigations WHERE status=? ORDER BY created_at DESC", status)
    : await all<Record<string, unknown>>("SELECT * FROM investigations ORDER BY created_at DESC LIMIT 200");
  return rows.map(rowToInvestigation);
}

export async function getInvestigation(id: string) {
  const r = await get<Record<string, unknown>>("SELECT * FROM investigations WHERE investigation_id=?", id);
  return r ? rowToInvestigation(r) : null;
}

export async function investigationsForCase(caseId: string) {
  return (await all<Record<string, unknown>>("SELECT * FROM investigations WHERE case_id=? ORDER BY created_at DESC", caseId)).map(rowToInvestigation);
}

function rowToInvestigation(r: Record<string, unknown>): InvestigationRow {
  return {
    ...(r as unknown as InvestigationRow),
    confidence: Number(r.confidence), dossier: parseJson(r.dossier, {}), validation: parseJson(r.validation, {}), trace: parseJson(r.trace, []),
  };
}
