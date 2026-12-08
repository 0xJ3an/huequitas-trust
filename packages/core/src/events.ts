/**
 * Fase 1–2: catálogo de eventos, captura, normalización, seudonimización y registro
 * append-only con encadenamiento SHA-256 (cada evento referencia el hash del anterior).
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { canonicalJson, encrypt, networkPrefixHash, pseudonymize, sha256 } from "./crypto.ts";
import { all, get, lockChain, run, tx, vaultInsert } from "./db.ts";

export const SCHEMA_VERSION = "evt-v1";
export const GENESIS = "0".repeat(64);

/** Catálogo versionado de eventos (Tabla 21 de la tesis). */
export const EVENT_CATALOG = {
  "auth.register": { fuente: "Autenticación", finalidad: "Antigüedad de cuenta (x₄)", forense: "Origen de la identidad seudónima" },
  "auth.login": { fuente: "Autenticación", finalidad: "Detectar accesos atípicos", forense: "Origen temporal de la actividad" },
  "auth.logout": { fuente: "Autenticación", finalidad: "Delimitar actividad", forense: "Cerrar línea temporal" },
  "page.view": { fuente: "Plataforma web", finalidad: "Navegación previa (x₆)", forense: "Reconstruir recorrido" },
  "search": { fuente: "Plataforma web", finalidad: "Evaluar navegación natural", forense: "Reconstruir intención previa" },
  "business.view": { fuente: "Perfil de negocio", finalidad: "Verificar interacción previa", forense: "Relacionar usuario con negocio" },
  "review.form_open": { fuente: "Módulo de reseñas", finalidad: "Tiempo de redacción (x₆, x₉)", forense: "Inicio de la acción principal" },
  "review.create": { fuente: "Módulo de reseñas", finalidad: "Evaluar contenido y contexto", forense: "Evidencia principal del caso" },
  "review.edit": { fuente: "Módulo de reseñas", finalidad: "Detectar modificación posterior", forense: "Preservar cambios" },
  "review.delete": { fuente: "Módulo de reseñas", finalidad: "Detectar ocultamiento", forense: "Registrar supresión del contenido" },
  "correlation.concentrated": { fuente: "Motor de correlación", finalidad: "Detectar coordinación", forense: "Relacionar eventos grupales" },
  "ai.alert": { fuente: "Modelo de análisis", finalidad: "Priorizar revisión", forense: "Sustentar clasificación" },
  "ai.investigation": { fuente: "Agente IA vía MCP", finalidad: "Dictamen con evidencia citada", forense: "Hipótesis sujeta a revisión manual" },
  "ai.reevaluation": { fuente: "Reevaluación retrospectiva", finalidad: "Actualizar la prioridad con evidencia nueva", forense: "Versionar la prioridad sin alterar el IPR original" },
  "human.review": { fuente: "Panel administrativo", finalidad: "Cerrar caso", forense: "Documentar decisión final" },
  "human.escalation": { fuente: "Panel administrativo", finalidad: "Investigación humana independiente del IPR", forense: "Justificación y evidencias del escalamiento" },
  "evidence.preservation": { fuente: "Módulo forense", finalidad: "Preservación reforzada", forense: "Congelar versión previa" },
} as const;

export type EventType = keyof typeof EVENT_CATALOG;
export const EVENT_TYPES = Object.keys(EVENT_CATALOG) as [EventType, ...EventType[]];
const CLIENT_TYPES = EVENT_TYPES.filter((t) => !t.startsWith("correlation") && !t.startsWith("ai.") && !t.startsWith("human") && !t.startsWith("evidence")) as [EventType, ...EventType[]];

const ref = z.string().trim().min(1).max(128).regex(/^[\w@.\-:]+$/, "referencia con caracteres no permitidos");

/** Esquema de entrada del rastreador (validación estricta, OWASP: input validation). */
export const RawEventSchema = z.object({
  event_id: z.uuid().optional(),
  type: z.enum(CLIENT_TYPES),
  ts: z.iso.datetime({ offset: true }),
  session_token: z.string().min(8).max(128).regex(/^[\w-]+$/),
  user_ref: ref.optional(),
  business_ref: ref.optional(),
  review_ref: ref.optional(),
  device: z
    .object({
      ua: z.string().max(400).optional(),
      tz: z.string().max(64).optional(),
      screen: z.string().max(32).optional(),
      lang: z.string().max(32).optional(),
      automation: z.boolean().optional(),
    })
    .optional(),
  data: z.record(z.string(), z.union([z.string().max(4000), z.number(), z.boolean(), z.null()])).default({}),
}).strict();

export type RawEvent = z.input<typeof RawEventSchema>;

export interface StoredEvent {
  seq: number;
  event_id: string;
  ts: string;
  received_at: string;
  type: EventType;
  source: string;
  user_hash: string | null;
  session_id: string | null;
  business_hash: string | null;
  review_id: string | null;
  payload: Record<string, unknown>;
  schema_version: string;
  quality: string;
  prev_hash: string;
  hash: string;
}

function uaFamily(ua?: string): string {
  if (!ua) return "desconocido";
  if (/bot|crawl|spider|headless|puppeteer|playwright|selenium/i.test(ua)) return "automatizado";
  if (/edg\//i.test(ua)) return "Edge";
  if (/chrome\//i.test(ua)) return "Chrome";
  if (/firefox\//i.test(ua)) return "Firefox";
  if (/safari\//i.test(ua)) return "Safari";
  return "otro";
}

function eventHash(prev: string, e: Omit<StoredEvent, "seq" | "hash" | "prev_hash" | "received_at" | "quality">): string {
  return sha256(prev + canonicalJson(e));
}

/** Inserta un evento normalizado en la cadena. Debe ejecutarse dentro de tx(). */
async function appendEvent(e: Omit<StoredEvent, "seq" | "hash" | "prev_hash">): Promise<StoredEvent> {
  await lockChain("events");
  const last = await get<{ hash: string }>("SELECT hash FROM events ORDER BY seq DESC LIMIT 1");
  const prev = last?.hash ?? GENESIS;
  const core = {
    event_id: e.event_id, ts: e.ts, type: e.type, source: e.source, user_hash: e.user_hash,
    session_id: e.session_id, business_hash: e.business_hash, review_id: e.review_id,
    payload: e.payload, schema_version: e.schema_version,
  };
  const hash = eventHash(prev, core);
  const r = await get<{ seq: number }>(
    `INSERT INTO events(event_id,ts,received_at,type,source,user_hash,session_id,business_hash,review_id,payload,schema_version,quality,prev_hash,hash)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING seq`,
    e.event_id, e.ts, e.received_at, e.type, e.source, e.user_hash, e.session_id, e.business_hash, e.review_id,
    canonicalJson(e.payload), e.schema_version, e.quality, prev, hash,
  );
  return { ...e, seq: Number(r?.seq), prev_hash: prev, hash };
}

export interface IngestContext {
  ip?: string | null;
  source?: "tracker" | "simulator" | "system" | "huequitas-db";
  receivedAt?: Date;
}

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * Normaliza y registra un evento del rastreador:
 *  1. valida esquema y calidad (desfase de reloj, campos obligatorios)
 *  2. seudonimiza identificadores (HMAC) y guarda la identidad real cifrada en la bóveda
 *  3. actualiza las entidades de dominio (sesión, usuario, reseña) y preserva versiones
 *  4. encadena el evento en el registro append-only
 */
export async function ingestEvent(input: RawEvent, ctx: IngestContext = {}): Promise<StoredEvent> {
  const ev = RawEventSchema.parse(input);
  const receivedAt = ctx.receivedAt ?? new Date();
  const source = ctx.source ?? "tracker";
  const ts = new Date(ev.ts).toISOString();

  const issues: string[] = [];
  if (source === "tracker" && Math.abs(receivedAt.getTime() - new Date(ts).getTime()) > 15 * 60_000) issues.push("clock_skew");
  if (ev.type.startsWith("review.") && ev.type !== "review.form_open" && !ev.review_ref) issues.push("missing_review_ref");
  if ((ev.type === "review.create" || ev.type === "business.view" || ev.type === "review.form_open") && !ev.business_ref) issues.push("missing_business_ref");
  if (ev.type === "review.create" && !ev.user_ref) issues.push("missing_user_ref");

  const user_hash = ev.user_ref ? pseudonymize("usr", ev.user_ref) : null;
  const session_id = pseudonymize("ses", ev.session_token);
  const business_hash = ev.business_ref ? pseudonymize("biz", ev.business_ref) : null;
  const review_id = ev.review_ref ? pseudonymize("rev", ev.review_ref) : null;
  const deviceKey = ev.device ? [ev.device.ua, ev.device.screen, ev.device.tz, ev.device.lang].join("|") : null;
  const device_hash = deviceKey ? pseudonymize("dev", deviceKey) : null;
  const net_hash = networkPrefixHash(ctx.ip);
  const d = ev.data;

  // Minimización: el payload solo conserva lo necesario para el análisis y la evidencia.
  const payload: Record<string, unknown> = {};
  switch (ev.type) {
    case "auth.login": payload.result = str(d.result) || "success"; break;
    case "page.view": payload.path = str(d.path).slice(0, 200); break;
    case "search": payload.term = str(d.term).slice(0, 120); payload.category = str(d.category) || null; break;
    case "business.view": payload.duration_ms = num(d.duration_ms); break;
    case "review.create":
    case "review.edit": {
      const text = str(d.text);
      payload.rating = num(d.rating);
      payload.text_sha256 = sha256(text);
      payload.text_length = text.length;
      payload.compose_ms = num(d.compose_ms, -1);
      payload.keystrokes = num(d.keystrokes, -1);
      payload.pasted = d.pasted === true;
      payload.pasted_chars = num(d.pasted_chars, -1);
      const rating = num(d.rating);
      if (rating < 1 || rating > 5) issues.push("invalid_rating");
      break;
    }
    case "review.delete": payload.reason = str(d.reason) || null; break;
  }
  if (ev.device?.automation) payload.automation_flag = true;
  if (device_hash) payload.device_hash = device_hash;
  if (net_hash) payload.net_hash = net_hash;

  const quality = issues.length ? `flagged:${issues.join(",")}` : "valid";

  return tx(async () => {
    // Sesión
    const ses = await get<{ session_id: string; user_hash: string | null }>("SELECT session_id,user_hash FROM sessions WHERE session_id=?", session_id);
    if (!ses) {
      await run("INSERT INTO sessions(session_id,user_hash,started_at,device_hash,net_hash,ua_family) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING",
        session_id, user_hash, ts, device_hash, net_hash, uaFamily(ev.device?.ua));
    } else if (!ses.user_hash && user_hash) {
      await run("UPDATE sessions SET user_hash=? WHERE session_id=?", user_hash, session_id);
    }
    if (ev.type === "auth.logout") await run("UPDATE sessions SET ended_at=? WHERE session_id=?", ts, session_id);

    // Usuario (alta) — la identidad real va cifrada a la bóveda, separada del repositorio.
    if (user_hash && !(await get("SELECT 1 AS x FROM users WHERE user_hash=?", user_hash))) {
      await run("INSERT INTO users(user_hash,alias,registered_at) VALUES (?,?,?) ON CONFLICT DO NOTHING", user_hash, `Usuario ${user_hash.slice(4, 10)}`, ts);
      await vaultInsert(user_hash, "user", encrypt(JSON.stringify({ ref: ev.user_ref, name: str(d.name) || null, email: str(d.email) || null })), ts);
    }
    if (ev.type === "auth.register" && user_hash) {
      await run("UPDATE users SET registered_at = CASE WHEN ? < registered_at THEN ? ELSE registered_at END WHERE user_hash=?", ts, ts, user_hash);
    }

    // Negocio
    if (business_hash && !(await get("SELECT 1 AS x FROM businesses WHERE business_hash=?", business_hash))) {
      await run("INSERT INTO businesses(business_hash,name,category,zone) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
        business_hash, str(d.business_name) || ev.business_ref!, str(d.category) || "general", str(d.zone) || "Quito");
    }

    // Reseñas y versiones preservadas
    if (ev.type === "review.create" && review_id && user_hash && business_hash) {
      const text = str(d.text);
      await run(`INSERT INTO reviews(review_id,user_hash,business_hash,session_id,rating,text,created_at,updated_at,compose_ms,keystrokes,pasted,pasted_chars)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
        review_id, user_hash, business_hash, session_id, num(d.rating, 3), text, ts, ts,
        num(d.compose_ms, -1), num(d.keystrokes, -1), d.pasted === true ? 1 : 0, num(d.pasted_chars, -1));
      await run("INSERT INTO review_versions(review_id,version,rating,text,recorded_at) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING", review_id, 1, num(d.rating, 3), text, ts);
    }
    if (ev.type === "review.edit" && review_id) {
      const cur = await get<{ version: number }>("SELECT version FROM reviews WHERE review_id=?", review_id);
      if (cur) {
        const v = cur.version + 1;
        await run("UPDATE reviews SET text=?, rating=?, version=?, updated_at=?, status='edited' WHERE review_id=?", str(d.text), num(d.rating, 3), v, ts, review_id);
        await run("INSERT INTO review_versions(review_id,version,rating,text,recorded_at) VALUES (?,?,?,?,?)", review_id, v, num(d.rating, 3), str(d.text), ts);
        payload.version = v;
      }
    }
    if (ev.type === "review.delete" && review_id) await run("UPDATE reviews SET status='deleted', updated_at=? WHERE review_id=?", ts, review_id);

    const stored = await appendEvent({
      event_id: ev.event_id ?? randomUUID(), ts, received_at: receivedAt.toISOString(), type: ev.type, source,
      user_hash, session_id, business_hash, review_id, payload, schema_version: SCHEMA_VERSION, quality,
    });

    // Preservación reforzada: edición/eliminación sobre una reseña con alerta abierta (Tabla 20).
    if ((ev.type === "review.edit" || ev.type === "review.delete") && review_id) {
      const alert = await get<{ case_id: string }>("SELECT case_id FROM alerts WHERE review_id=?", review_id);
      if (alert) {
        await run("UPDATE alerts SET reinforced_preservation=1, updated_at=? WHERE case_id=?", receivedAt.toISOString(), alert.case_id);
        await appendSystemEvent("evidence.preservation", { review_id, user_hash, business_hash, session_id },
          { case_id: alert.case_id, trigger: ev.type, trigger_event: stored.event_id }, ts);
        await appendCustodyInTx(alert.case_id, null, "sistema", "preservacion_reforzada", `Evento ${ev.type} posterior a la alerta`, { trigger_event: stored.event_id });
      }
    }
    return stored;
  });
}

/** Evento interno (correlación, alerta IA, revisión humana). Debe llamarse dentro de tx(). */
export async function appendSystemEvent(
  type: Extract<EventType, "correlation.concentrated" | "ai.alert" | "ai.investigation" | "ai.reevaluation" | "human.review" | "human.escalation" | "evidence.preservation">,
  refs: { user_hash?: string | null; session_id?: string | null; business_hash?: string | null; review_id?: string | null },
  payload: Record<string, unknown>,
  ts = new Date().toISOString(),
): Promise<StoredEvent> {
  return appendEvent({
    event_id: randomUUID(), ts, received_at: new Date().toISOString(), type, source: "system",
    user_hash: refs.user_hash ?? null, session_id: refs.session_id ?? null, business_hash: refs.business_hash ?? null,
    review_id: refs.review_id ?? null, payload, schema_version: SCHEMA_VERSION, quality: "valid",
  });
}

export async function recordSystemEvent(...args: Parameters<typeof appendSystemEvent>): Promise<StoredEvent> {
  return tx(() => appendSystemEvent(...args));
}

export function rowToEvent(r: Record<string, unknown>): StoredEvent {
  return { ...(r as unknown as StoredEvent), seq: Number(r.seq), payload: JSON.parse(String(r.payload)) };
}

export interface ChainVerification {
  ok: boolean;
  checked: number;
  first_broken_seq: number | null;
  head_hash: string;
  verified_at: string;
}

/** Recalcula toda la cadena: cualquier alteración de un evento rompe los hashes posteriores. */
export async function verifyEventChain(): Promise<ChainVerification> {
  let prev = GENESIS;
  let checked = 0;
  let after = 0;
  // Lectura por bloques para no cargar toda la cadena en memoria
  for (;;) {
    const rows = await all<Record<string, unknown>>("SELECT * FROM events WHERE seq > ? ORDER BY seq LIMIT 2000", after);
    if (!rows.length) break;
    for (const r of rows) {
      const e = rowToEvent(r);
      const expected = eventHash(prev, {
        event_id: e.event_id, ts: e.ts, type: e.type, source: e.source, user_hash: e.user_hash,
        session_id: e.session_id, business_hash: e.business_hash, review_id: e.review_id,
        payload: e.payload, schema_version: e.schema_version,
      });
      if (e.prev_hash !== prev || e.hash !== expected) {
        return { ok: false, checked, first_broken_seq: e.seq, head_hash: prev, verified_at: new Date().toISOString() };
      }
      prev = e.hash;
      checked++;
      after = e.seq;
    }
  }
  return { ok: true, checked, first_broken_seq: null, head_hash: prev, verified_at: new Date().toISOString() };
}

// ---- Cadena de custodia ----
export async function appendCustodyInTx(caseId: string | null, subject: string | null, actor: string, action: string, purpose: string, details?: unknown) {
  await lockChain("custody");
  const last = await get<{ hash: string }>("SELECT hash FROM custody ORDER BY seq DESC LIMIT 1");
  const prev = last?.hash ?? GENESIS;
  const at = new Date().toISOString();
  const body = { case_id: caseId, subject, actor, action, purpose, at, details: details ?? null };
  const hash = sha256(prev + canonicalJson(body));
  await run("INSERT INTO custody(case_id,subject,actor,action,purpose,at,details,prev_hash,hash) VALUES (?,?,?,?,?,?,?,?,?)",
    caseId, subject, actor, action, purpose, at, details ? canonicalJson(details) : null, prev, hash);
}

export async function recordCustody(caseId: string | null, subject: string | null, actor: string, action: string, purpose: string, details?: unknown): Promise<void> {
  await tx(() => appendCustodyInTx(caseId, subject, actor, action, purpose, details));
}

export async function custodyLog(filter: { case_id?: string; subject?: string } = {}) {
  if (filter.case_id) return all("SELECT * FROM custody WHERE case_id=? ORDER BY seq", filter.case_id);
  if (filter.subject) return all("SELECT * FROM custody WHERE subject=? ORDER BY seq", filter.subject);
  return all("SELECT * FROM custody ORDER BY seq DESC LIMIT 200");
}

/** Verificación de la cadena con caché breve (la consola la muestra en cada página; evita recorrerla en cada solicitud). */
let chainCache: { at: number; value: Awaited<ReturnType<typeof verifyEventChain>> } | null = null;
export async function verifyEventChainCached(ttlMs = 30_000) {
  if (chainCache && Date.now() - chainCache.at < ttlMs) return chainCache.value;
  const value = await verifyEventChain();
  chainCache = { at: Date.now(), value };
  return value;
}
