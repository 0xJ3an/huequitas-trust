/**
 * Moderación sobre Huequitas.com (acciones reales: ocultar reseñas, suspender cuentas, retirar permisos).
 *
 * Principios (alineados con la metodología: la IA prioriza, el humano decide):
 *  - Política por evidencia: cada acción exige un nivel de prioridad (IPR, Ec. 26) y/o una decisión humana registrada.
 *    La IA solo puede PROPONER (estado "proposed"); ninguna acción se ejecuta sin un humano.
 *  - Control dual (cuatro ojos): suspensiones largas y acciones de campaña requieren la aprobación de un segundo administrador.
 *  - Modo simulación (por defecto) vs. ejecución real: en simulación se resuelve el objetivo y se lee su estado real
 *    (sesión READ ONLY) pero no se escribe; en ejecución se usan sentencias en lista blanca, parametrizadas, que deben
 *    afectar exactamente a una fila.
 *  - Reversibilidad: se guarda cifrado el estado previo de cada fila; cualquier acción aplicada puede revertirse.
 *    Las cuarentenas caducan solas (el planificador del panel las revierte al vencer).
 *  - Trazabilidad: toda transición queda en la cadena de custodia (hash encadenado) con el caso, el actor y el motivo.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { decrypt, encrypt, pseudonymize } from "./crypto.ts";
import { all, get, run, vaultRead } from "./db.ts";
import { recordCustody } from "./events.ts";
import { loadConnector, openExternal, safeRef, type ConnectorConfig, type Ext } from "./connector.ts";

// ---------------------------------------------------------------------------
// Catálogo y configuración
// ---------------------------------------------------------------------------
const LEVELS_ASC = ["none", "low", "medium", "high", "critical"] as const;
type Level = (typeof LEVELS_ASC)[number];
const lv = (l: string) => Math.max(0, LEVELS_ASC.indexOf(l as Level));

export const ENFORCEMENT_TYPES = {
  "review.quarantine": { label: "Cuarentena de la reseña", target: "review", hint: "La oculta de forma temporal y la restaura sola al vencer", days: true },
  "review.hide": { label: "Ocultar reseña", target: "review", hint: "La oculta hasta que alguien la restaure (reversible)", days: false },
  "user.suspend": { label: "Suspender cuenta", target: "user", hint: "Bloquea el inicio de sesión hasta la fecha (banned_until)", days: true },
  "user.revoke_reports": { label: "Retirar permiso de reportar", target: "user", hint: "La cuenta deja de poder reportar contenido (can_report)", days: false },
} as const;
export type EnforcementType = keyof typeof ENFORCEMENT_TYPES;
export type EnforcementStatus = "proposed" | "pending_approval" | "applied" | "simulated" | "failed" | "rejected" | "reverted" | "expired";

const IDENT = z.string().trim().regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/);
const OPT = z.union([IDENT, z.literal(""), z.null()]).optional().transform((v) => v || null);
const SettingsSchema = z.object({
  mode: z.enum(["dry_run", "live"]).default("dry_run"),
  use_connector_credentials: z.boolean().default(false),
  dual_control: z.boolean().default(true),
  quarantine_max_days: z.coerce.number().int().min(1).max(30).default(7),
  suspend_max_days: z.coerce.number().int().min(1).max(365).default(30),
  dual_control_days: z.coerce.number().int().min(1).max(365).default(7),
  users: z.object({ banned_until: OPT, can_report: OPT }).default({ banned_until: "banned_until", can_report: "can_report" }),
  reviews: z.object({ hidden: OPT, notes: OPT, updated_at: OPT }).default({ hidden: "is_hidden", notes: "admin_notes", updated_at: "updated_at" }),
});
export type EnforcementSettings = z.infer<typeof SettingsSchema>;

export async function enforcementSettings(): Promise<EnforcementSettings> {
  const r = await get<{ value: string }>("SELECT value FROM settings WHERE key='enforcement_config'").catch(() => undefined);
  return SettingsSchema.parse(r?.value ? JSON.parse(r.value) : {});
}

export async function saveEnforcementSettings(input: unknown, actor: string): Promise<{ ok: boolean; error?: string }> {
  const p = SettingsSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  if (p.data.mode === "live" && !(await writeUrl(p.data))) return { ok: false, error: "Para ejecutar en real defina HUEQUITAS_DB_WRITE_URL o autorice usar las credenciales del conector." };
  await run("INSERT INTO settings(key,value) VALUES ('enforcement_config',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(p.data));
  await recordCustody(null, null, actor, "configuracion_moderacion",
    `Moderación en modo ${p.data.mode === "live" ? "EJECUCIÓN REAL" : "simulación"}; control dual ${p.data.dual_control ? "activo" : "desactivado"}`, p.data);
  return { ok: true };
}

async function writeUrl(s: EnforcementSettings): Promise<string | null> {
  if (process.env.HUEQUITAS_DB_WRITE_URL?.trim()) return process.env.HUEQUITAS_DB_WRITE_URL.trim();
  if (s.use_connector_credentials) return (await loadConnector())?.cfg.url ?? null;
  return null;
}

export async function enforcementReadiness() {
  const s = await enforcementSettings();
  const conn = await loadConnector();
  return {
    settings: s,
    connector: !!conn,
    write_source: process.env.HUEQUITAS_DB_WRITE_URL?.trim() ? "HUEQUITAS_DB_WRITE_URL" : s.use_connector_credentials ? "credenciales del conector" : null,
    can_go_live: !!(await writeUrl(s)),
    admins: Number((await get<{ n: number }>("SELECT COUNT(*) AS n FROM panel_accounts WHERE role='admin' AND status='active'"))?.n ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Contexto del caso y política
// ---------------------------------------------------------------------------
export interface CaseContext {
  case_id: string; review_id: string; user_hash: string; business_hash: string; level: string; ipr: number;
  review_created_at: string | null; decision: string | null; decided_by: string | null;
}

export async function caseContext(caseId: string): Promise<CaseContext | null> {
  const a = await get<{ case_id: string; review_id: string; user_hash: string; business_hash: string; priority_level: string; ipr: number }>(
    "SELECT case_id, review_id, user_hash, business_hash, priority_level, ipr FROM alerts WHERE case_id=?", caseId);
  if (!a) return null;
  const rv = await get<{ created_at: string }>("SELECT created_at FROM reviews WHERE review_id=?", a.review_id);
  const hr = await get<{ decision: string; reviewer: string }>("SELECT decision, reviewer FROM human_reviews WHERE case_id=? ORDER BY recorded_at DESC LIMIT 1", caseId);
  return { case_id: a.case_id, review_id: a.review_id, user_hash: a.user_hash, business_hash: a.business_hash, level: a.priority_level, ipr: Number(a.ipr),
    review_created_at: rv?.created_at ?? null, decision: hr?.decision ?? null, decided_by: hr?.reviewer ?? null };
}

export interface PolicyResult { allowed: boolean; reasons: string[]; dual_control: boolean; basis: string }

/** Política de proporcionalidad: evidencia mínima por tipo de acción. */
export function evaluatePolicy(ctx: CaseContext, type: EnforcementType, params: { days?: number; scope?: "single" | "campaign" }, s: EnforcementSettings): PolicyResult {
  const reasons: string[] = [];
  const confirmed = ctx.decision === "manipulation_confirmed";
  const suspicious = ctx.decision === "suspicious_monitor" || confirmed;
  let basis = "";
  if (ctx.decision === "legitimate") reasons.push("La revisión humana calificó el caso como legítimo.");
  switch (type) {
    case "review.quarantine":
      if (!(lv(ctx.level) >= lv("high") || suspicious)) reasons.push("Requiere prioridad alta/crítica o una decisión humana de sospecha o manipulación.");
      if (!params.days || params.days < 1 || params.days > s.quarantine_max_days) reasons.push(`Duración entre 1 y ${s.quarantine_max_days} días.`);
      basis = `Medida cautelar temporal · nivel ${ctx.level} (IPR ${ctx.ipr})${ctx.decision ? ` · decisión ${ctx.decision}` : ""}`;
      break;
    case "review.hide":
    case "user.revoke_reports":
      if (!confirmed) reasons.push("Requiere la decisión humana «Manipulación confirmada» registrada en el caso.");
      basis = `Decisión humana: manipulación confirmada${ctx.decided_by ? ` por ${ctx.decided_by}` : ""}`;
      break;
    case "user.suspend":
      if (!confirmed) reasons.push("Requiere la decisión humana «Manipulación confirmada» registrada en el caso.");
      if (!params.days || params.days < 1 || params.days > s.suspend_max_days) reasons.push(`Duración entre 1 y ${s.suspend_max_days} días.`);
      basis = `Decisión humana: manipulación confirmada · suspensión de ${params.days ?? "?"} día(s)`;
      break;
  }
  const dual = s.dual_control && (params.scope === "campaign" || (type === "user.suspend" && (params.days ?? 0) > s.dual_control_days));
  return { allowed: reasons.length === 0, reasons, dual_control: dual, basis };
}

/** Cuentas/reseñas de la misma campaña: alertas abiertas (≥ media) sobre el mismo negocio en la ventana W = 24 h (x₇). */
export async function campaignMembers(ctx: CaseContext): Promise<{ case_id: string; review_id: string; user_hash: string; level: string; ipr: number }[]> {
  const t = ctx.review_created_at ? Date.parse(ctx.review_created_at) : Date.now();
  const from = new Date(t - 24 * 3600e3).toISOString(), to = new Date(t + 24 * 3600e3).toISOString();
  return all(`SELECT a.case_id, a.review_id, a.user_hash, a.priority_level AS level, a.ipr FROM alerts a JOIN reviews r ON r.review_id=a.review_id
    WHERE a.business_hash=? AND a.status IN ('open','reopened','in_review') AND a.priority_level IN ('medium','high','critical')
      AND r.created_at BETWEEN ? AND ? ORDER BY a.ipr DESC LIMIT 100`, ctx.business_hash, from, to);
}

export async function availableActions(caseId: string) {
  const ctx = await caseContext(caseId);
  if (!ctx) return null;
  const s = await enforcementSettings();
  const campaign = await campaignMembers(ctx);
  const options = (Object.keys(ENFORCEMENT_TYPES) as EnforcementType[]).map((type) => {
    const d = type === "user.suspend" ? 7 : type === "review.quarantine" ? 3 : undefined;
    return { type, ...ENFORCEMENT_TYPES[type], default_days: d, policy: evaluatePolicy(ctx, type, { days: d, scope: "single" }, s) };
  });
  return { ctx, settings: s, options, campaign };
}

// ---------------------------------------------------------------------------
// Solicitud, aprobación, ejecución y reversión
// ---------------------------------------------------------------------------
const RequestSchema = z.object({
  case_id: z.string().min(3).max(80),
  action_type: z.enum(Object.keys(ENFORCEMENT_TYPES) as [EnforcementType, ...EnforcementType[]]),
  days: z.coerce.number().int().min(1).max(365).optional(),
  scope: z.enum(["single", "campaign"]).default("single"),
  reason: z.string().trim().min(15, "Motivo: mínimo 15 caracteres").max(600),
});

export interface EnforcementAction {
  action_id: string; case_id: string | null; target_kind: "review" | "user"; target_pseudonym: string; action_type: EnforcementType;
  params: { days?: number; scope?: string }; reason: string; policy: string; status: EnforcementStatus; mode: "dry_run" | "live";
  requested_by: string; requested_at: string; approved_by: string | null; approved_at: string | null; applied_at: string | null;
  expires_at: string | null; reverted_at: string | null; reverted_by: string | null; result: string | null; batch_id: string | null;
}

function rowToAction(r: Record<string, unknown>): EnforcementAction {
  const { previous_state: _p, ...rest } = r;
  return { ...(rest as unknown as EnforcementAction), params: JSON.parse(String(r.params)) };
}

export async function listEnforcement(filter: { case_id?: string; status?: string[]; limit?: number } = {}): Promise<EnforcementAction[]> {
  const where: string[] = [], p: unknown[] = [];
  if (filter.case_id) { where.push("case_id=?"); p.push(filter.case_id); }
  if (filter.status?.length) { where.push(`status IN (${filter.status.map(() => "?").join(",")})`); p.push(...filter.status); }
  const rows = await all<Record<string, unknown>>(`SELECT * FROM enforcement_actions ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY requested_at DESC LIMIT ${Math.min(filter.limit ?? 200, 500)}`, ...p);
  return rows.map(rowToAction);
}

export async function enforcementStats() {
  const rows = await all<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM enforcement_actions GROUP BY status");
  const m = Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
  const active = await all<{ action_type: string; n: number }>("SELECT action_type, COUNT(*) AS n FROM enforcement_actions WHERE status='applied' GROUP BY action_type");
  return { by_status: m, active: Object.fromEntries(active.map((a) => [a.action_type, Number(a.n)])) };
}

type Origin = "human" | "ai";

export async function requestEnforcement(input: unknown, actor: string, opts: { role: "admin" | "analyst"; origin?: Origin } = { role: "admin" }):
  Promise<{ ok: true; actions: EnforcementAction[]; message: string } | { ok: false; error: string }> {
  const p = RequestSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues.map((i) => i.message).join("; ") };
  const req = p.data;
  const ctx = await caseContext(req.case_id);
  if (!ctx) return { ok: false, error: "Caso no encontrado." };
  const s = await enforcementSettings();
  const def = ENFORCEMENT_TYPES[req.action_type];
  const days = def.days ? req.days : undefined;
  const pol = evaluatePolicy(ctx, req.action_type, { days, scope: req.scope }, s);
  if (!pol.allowed) return { ok: false, error: `La política no permite esta acción: ${pol.reasons.join(" ")}` };

  // Objetivos: el caso o toda la campaña (misma ventana y negocio)
  let targets: { case_id: string; pseudonym: string }[];
  if (req.scope === "campaign") {
    const members = await campaignMembers(ctx);
    const seen = new Set<string>();
    targets = members.map((m) => ({ case_id: m.case_id, pseudonym: def.target === "review" ? m.review_id : m.user_hash }))
      .filter((t) => (seen.has(t.pseudonym) ? false : (seen.add(t.pseudonym), true)));
    // El caso de origen siempre forma parte de la campaña (aunque ya esté cerrado por la decisión humana)
    const own = def.target === "review" ? ctx.review_id : ctx.user_hash;
    if (!seen.has(own)) targets.unshift({ case_id: ctx.case_id, pseudonym: own });
  } else {
    targets = [{ case_id: ctx.case_id, pseudonym: def.target === "review" ? ctx.review_id : ctx.user_hash }];
  }

  const origin = opts.origin ?? "human";
  const status: EnforcementStatus = origin === "ai" ? "proposed" : pol.dual_control || opts.role !== "admin" ? "pending_approval" : "applied";
  const batch = targets.length > 1 ? `bat_${randomUUID().slice(0, 8)}` : null;
  const now = new Date().toISOString();
  const created: EnforcementAction[] = [];
  for (const t of targets) {
    const dup = await get("SELECT 1 AS x FROM enforcement_actions WHERE target_pseudonym=? AND action_type=? AND status IN ('applied','pending_approval','proposed')", t.pseudonym, req.action_type);
    if (dup) continue;
    const id = `enf_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await run(`INSERT INTO enforcement_actions(action_id,case_id,target_kind,target_pseudonym,action_type,params,reason,policy,status,mode,requested_by,requested_at,batch_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, t.case_id, def.target, t.pseudonym, req.action_type, JSON.stringify({ days, scope: req.scope }),
      req.reason, pol.basis + (pol.dual_control ? " · requiere control dual" : ""), status === "applied" ? "pending_approval" : status, s.mode, `${origin === "ai" ? "ia:" : ""}${actor}`, now, batch);
    await recordCustody(t.case_id, t.pseudonym, actor, origin === "ai" ? "moderacion_propuesta_ia" : "moderacion_solicitud",
      `${def.label}${days ? ` (${days} día/s)` : ""}: ${req.reason}`, { action_id: id, scope: req.scope, policy: pol.basis });
    if (status === "applied") await executeAction(id, actor);
    const row = await get<Record<string, unknown>>("SELECT * FROM enforcement_actions WHERE action_id=?", id);
    created.push(rowToAction(row!));
  }
  if (!created.length) return { ok: false, error: "Ya existe una acción igual activa o pendiente sobre ese objetivo." };
  const msg = status === "proposed" ? "Propuesta registrada: un administrador debe aprobarla."
    : status === "pending_approval" ? (opts.role !== "admin" ? "Solicitud registrada: requiere la aprobación de un administrador." : "Requiere control dual: otro administrador debe aprobarla.")
    : summarize(created);
  return { ok: true, actions: created, message: msg };
}

function summarize(a: EnforcementAction[]): string {
  const c = (s: EnforcementStatus) => a.filter((x) => x.status === s).length;
  return [c("applied") && `${c("applied")} aplicada(s) en Huequitas.com`, c("simulated") && `${c("simulated")} simulada(s)`, c("failed") && `${c("failed")} con error`].filter(Boolean).join(" · ") || "Sin cambios";
}

export async function approveEnforcement(actionId: string, actor: string): Promise<{ ok: boolean; error?: string; status?: EnforcementStatus }> {
  const a = await get<Record<string, unknown>>("SELECT * FROM enforcement_actions WHERE action_id=?", actionId);
  if (!a) return { ok: false, error: "Acción no encontrada." };
  const act = rowToAction(a);
  const s = await enforcementSettings();
  if (act.status === "proposed") {
    const ctx = act.case_id ? await caseContext(act.case_id) : null;
    const pol = ctx ? evaluatePolicy(ctx, act.action_type, act.params as { days?: number; scope?: "single" | "campaign" }, s) : null;
    if (!pol?.allowed) return { ok: false, error: `La política ya no lo permite: ${pol?.reasons.join(" ") ?? "caso inexistente"}` };
    await recordCustody(act.case_id, act.target_pseudonym, actor, "moderacion_aprobacion", "Propuesta de la IA aceptada por un humano", { action_id: actionId });
    if (pol.dual_control) {
      await run("UPDATE enforcement_actions SET status='pending_approval', requested_by=? WHERE action_id=?", actor, actionId);
      return { ok: true, status: "pending_approval" };
    }
  } else if (act.status === "pending_approval") {
    if (act.requested_by === actor && act.policy.includes("control dual")) return { ok: false, error: "Control dual: la aprobación debe hacerla un administrador distinto del solicitante." };
    await recordCustody(act.case_id, act.target_pseudonym, actor, "moderacion_aprobacion", "Aprobación de la acción", { action_id: actionId });
  } else {
    return { ok: false, error: `La acción está en estado ${act.status}.` };
  }
  await run("UPDATE enforcement_actions SET approved_by=?, approved_at=?, mode=? WHERE action_id=?", actor, new Date().toISOString(), s.mode, actionId);
  const st = await executeAction(actionId, actor);
  return { ok: st !== "failed", status: st, error: st === "failed" ? "La ejecución falló (vea el detalle)." : undefined };
}

export async function rejectEnforcement(actionId: string, actor: string, reason: string): Promise<boolean> {
  const a = await get<{ status: string; case_id: string; target_pseudonym: string }>("SELECT status, case_id, target_pseudonym FROM enforcement_actions WHERE action_id=?", actionId);
  if (!a || !["proposed", "pending_approval"].includes(a.status)) return false;
  await run("UPDATE enforcement_actions SET status='rejected', result=? WHERE action_id=?", `Rechazada: ${reason.slice(0, 300)}`, actionId);
  await recordCustody(a.case_id, a.target_pseudonym, actor, "moderacion_rechazo", reason.slice(0, 300) || "Rechazada", { action_id: actionId });
  return true;
}

// ---- Resolución de identificadores reales (solo en el servidor; nunca se exponen) ----
async function externalUserId(userHash: string): Promise<string | null> {
  const c = await vaultRead(userHash);
  if (!c) return null;
  const ref = String((JSON.parse(decrypt(c)) as { ref?: string }).ref ?? "");
  return ref.startsWith("hq:u:") && !ref.startsWith("hq:u:h") ? ref.slice(5) : null;
}

async function externalReviewId(ext: Ext, cfg: ConnectorConfig, reviewId: string): Promise<{ id: string; user_id: string } | null> {
  const r = await get<{ user_hash: string }>("SELECT user_hash FROM reviews WHERE review_id=?", reviewId);
  if (!r) return null;
  const uid = await externalUserId(r.user_hash);
  if (!uid) return null;
  const R = cfg.reviews;
  const rows = await ext.q(`SELECT ${ext.asText(ext.id(R.id))} AS id FROM ${ext.table(R.table)} WHERE ${ext.asText(ext.id(R.user_id))} = ${ext.ph(1)}`, [uid]);
  for (const row of rows) if (pseudonymize("rev", safeRef("hq:r:", row.id)) === reviewId) return { id: String(row.id), user_id: uid };
  return null;
}

interface Plan { table: string; idCol: string; id: string; set: Record<string, unknown>; read: string[] }

async function planFor(act: EnforcementAction, ext: Ext, cfg: ConnectorConfig, s: EnforcementSettings, now: Date): Promise<Plan> {
  const caseTag = `[Huequitas Trust ${act.case_id ?? ""} · ${act.action_id}]`;
  if (act.target_kind === "review") {
    if (!s.reviews.hidden) throw new Error("Falta la columna de ocultación de reseñas en la configuración.");
    const target = await externalReviewId(ext, cfg, act.target_pseudonym);
    if (!target) throw new Error("No se pudo resolver la reseña en Huequitas.com (¿fue eliminada?).");
    const read = [s.reviews.hidden, s.reviews.notes].filter(Boolean) as string[];
    const set: Record<string, unknown> = { [s.reviews.hidden]: true };
    if (s.reviews.notes) set[s.reviews.notes] = { append: `${caseTag} ${ENFORCEMENT_TYPES[act.action_type].label}${act.expires_at ? ` hasta ${act.expires_at.slice(0, 16)}Z` : ""}: ${act.reason}` };
    if (s.reviews.updated_at) set[s.reviews.updated_at] = now;
    return { table: cfg.reviews.table, idCol: cfg.reviews.id, id: target.id, set, read };
  }
  const uid = await externalUserId(act.target_pseudonym);
  if (!uid) throw new Error("No se pudo resolver la cuenta en Huequitas.com.");
  if (act.action_type === "user.suspend") {
    if (!s.users.banned_until) throw new Error("Falta la columna banned_until en la configuración.");
    return { table: cfg.users.table, idCol: cfg.users.id, id: uid, set: { [s.users.banned_until]: new Date(now.getTime() + (act.params.days ?? 1) * 86400e3) }, read: [s.users.banned_until] };
  }
  if (!s.users.can_report) throw new Error("Falta la columna can_report en la configuración.");
  return { table: cfg.users.table, idCol: cfg.users.id, id: uid, set: { [s.users.can_report]: false }, read: [s.users.can_report] };
}

function describe(plan: Plan, prev: Record<string, unknown> | null): string {
  const show = (v: unknown) => (v instanceof Date ? v.toISOString() : v && typeof v === "object" && "append" in v ? "«…nota de moderación»" : JSON.stringify(v));
  return `UPDATE ${plan.table} SET ${Object.entries(plan.set).map(([k, v]) => `${k}=${show(v)}`).join(", ")} WHERE ${plan.idCol}=<id real>` +
    (prev ? ` · estado actual: ${Object.entries(prev).map(([k, v]) => `${k}=${v instanceof Date ? v.toISOString() : JSON.stringify(v)?.slice(0, 40)}`).join(", ")}` : "");
}

async function applyPlan(ext: Ext, plan: Plan, values: Record<string, unknown>): Promise<number> {
  const cols = Object.keys(values);
  const sql = `UPDATE ${ext.table(plan.table)} SET ${cols.map((c, i) => `${ext.id(c)} = ${ext.ph(i + 1)}`).join(", ")} WHERE ${ext.asText(ext.id(plan.idCol))} = ${ext.ph(cols.length + 1)}`;
  return ext.exec(sql, [...cols.map((c) => values[c]), plan.id]);
}

async function readState(ext: Ext, plan: Plan): Promise<Record<string, unknown> | null> {
  const rows = await ext.q(`SELECT ${plan.read.map((c) => ext.id(c)).join(", ")} FROM ${ext.table(plan.table)} WHERE ${ext.asText(ext.id(plan.idCol))} = ${ext.ph(1)}`, [plan.id]);
  return rows[0] ?? null;
}

const sanitize = (e: unknown) => String((e as Error)?.message ?? e).replace(/(postgres(ql)?|mysql):\/\/[^\s]+/gi, "[url]").slice(0, 300);

async function executeAction(actionId: string, actor: string): Promise<EnforcementStatus> {
  const row = await get<Record<string, unknown>>("SELECT * FROM enforcement_actions WHERE action_id=?", actionId);
  const act = rowToAction(row!);
  const s = await enforcementSettings();
  const conn = await loadConnector();
  const now = new Date();
  const expires = act.action_type === "review.quarantine" || act.action_type === "user.suspend" ? new Date(now.getTime() + (act.params.days ?? 1) * 86400e3).toISOString() : null;
  act.expires_at = expires;
  let ext: Ext | null = null;
  let status: EnforcementStatus;
  let result: string;
  let prevEnc: string | null = null;
  try {
    if (!conn) throw new Error("No hay conexión configurada con Huequitas.com.");
    const live = s.mode === "live";
    const url = live ? await writeUrl(s) : conn.cfg.url;
    if (!url) throw new Error("Modo real sin credenciales de escritura.");
    ext = await openExternal({ ...conn.cfg, url }, live);
    const plan = await planFor(act, ext, conn.cfg, s, now);
    const prev = await readState(ext, plan);
    if (!prev) throw new Error("La fila objetivo no existe en Huequitas.com.");
    const values: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(plan.set)) values[k] = v && typeof v === "object" && "append" in v ? `${prev[k] ? `${String(prev[k])}\n` : ""}${(v as { append: string }).append}`.slice(-4000) : v;
    if (!live) {
      status = "simulated";
      result = `Simulación (sin escribir): ${describe(plan, prev)}`;
    } else {
      const n = await applyPlan(ext, plan, values);
      if (n !== 1) throw new Error(`Se esperaba 1 fila afectada y fueron ${n}.`);
      prevEnc = encrypt(JSON.stringify({ table: plan.table, idCol: plan.idCol, id: plan.id, prev, updated_at: s.reviews.updated_at && act.target_kind === "review" ? s.reviews.updated_at : null }));
      status = "applied";
      result = `Aplicada en Huequitas.com: ${describe(plan, null)}`;
    }
  } catch (e) {
    status = "failed";
    result = `Error: ${sanitize(e)}`;
  } finally {
    await ext?.close();
  }
  await run("UPDATE enforcement_actions SET status=?, applied_at=?, expires_at=?, previous_state=?, result=?, approved_by=COALESCE(approved_by, ?), approved_at=COALESCE(approved_at, ?) WHERE action_id=?",
    status, now.toISOString(), status === "applied" || status === "simulated" ? expires : null, prevEnc, result, actor, now.toISOString(), actionId);
  await recordCustody(act.case_id, act.target_pseudonym, actor, `moderacion_${status === "applied" ? "aplicada" : status === "simulated" ? "simulada" : "error"}`,
    `${ENFORCEMENT_TYPES[act.action_type].label}: ${result}`.slice(0, 500), { action_id: actionId, mode: s.mode, expires_at: expires });
  return status;
}

/** Revierte una acción aplicada restaurando el estado previo guardado (o cierra una simulación). */
export async function revertEnforcement(actionId: string, actor: string, why = "Reversión manual"): Promise<{ ok: boolean; error?: string }> {
  const row = await get<Record<string, unknown>>("SELECT * FROM enforcement_actions WHERE action_id=?", actionId);
  if (!row) return { ok: false, error: "Acción no encontrada." };
  const act = rowToAction(row);
  const finalStatus: EnforcementStatus = why.startsWith("Vencimiento") ? "expired" : "reverted";
  if (act.status === "simulated") {
    await run("UPDATE enforcement_actions SET status=?, reverted_at=?, reverted_by=? WHERE action_id=?", finalStatus, new Date().toISOString(), actor, actionId);
    return { ok: true };
  }
  if (act.status !== "applied" || !row.previous_state) return { ok: false, error: `No se puede revertir una acción en estado ${act.status}.` };
  const st = JSON.parse(decrypt(String(row.previous_state))) as { table: string; idCol: string; id: string; prev: Record<string, unknown>; updated_at: string | null };
  const s = await enforcementSettings();
  const conn = await loadConnector();
  const url = conn ? await writeUrl(s) : null;
  if (!conn || !url) return { ok: false, error: "No hay credenciales de escritura para revertir." };
  let ext: Ext | null = null;
  try {
    ext = await openExternal({ ...conn.cfg, url }, true);
    const values: Record<string, unknown> = { ...st.prev };
    if (st.updated_at) values[st.updated_at] = new Date();
    const n = await applyPlan(ext, { table: st.table, idCol: st.idCol, id: st.id, set: {}, read: [] }, values);
    if (n !== 1) throw new Error(`Se esperaba 1 fila afectada y fueron ${n}.`);
  } catch (e) {
    await recordCustody(act.case_id, act.target_pseudonym, actor, "moderacion_error", `Reversión fallida: ${sanitize(e)}`, { action_id: actionId });
    return { ok: false, error: sanitize(e) };
  } finally {
    await ext?.close();
  }
  await run("UPDATE enforcement_actions SET status=?, reverted_at=?, reverted_by=? WHERE action_id=?", finalStatus, new Date().toISOString(), actor, actionId);
  await recordCustody(act.case_id, act.target_pseudonym, actor, finalStatus === "expired" ? "moderacion_vencida" : "moderacion_revertida", why, { action_id: actionId });
  return { ok: true };
}

/** Vencimiento de cuarentenas: restaura las reseñas al expirar (las suspensiones vencen solas por banned_until). */
export async function expireEnforcements(): Promise<number> {
  const due = await all<{ action_id: string }>("SELECT action_id FROM enforcement_actions WHERE action_type='review.quarantine' AND status IN ('applied','simulated') AND expires_at IS NOT NULL AND expires_at < ?", new Date().toISOString());
  let n = 0;
  for (const d of due) if ((await revertEnforcement(d.action_id, "sistema:vencimiento", "Vencimiento de la cuarentena")).ok) n++;
  const sus = await all<{ action_id: string }>("SELECT action_id FROM enforcement_actions WHERE action_type='user.suspend' AND status IN ('applied','simulated') AND expires_at IS NOT NULL AND expires_at < ?", new Date().toISOString());
  for (const d of sus) { await run("UPDATE enforcement_actions SET status='expired', reverted_at=?, reverted_by='sistema:vencimiento' WHERE action_id=?", new Date().toISOString(), d.action_id); n++; }
  return n;
}

/** Estado de moderación activo de una cuenta o reseña (para mostrar en el panel). */
export async function activeEnforcementFor(pseudonyms: string[]): Promise<EnforcementAction[]> {
  if (!pseudonyms.length) return [];
  const rows = await all<Record<string, unknown>>(`SELECT * FROM enforcement_actions WHERE target_pseudonym IN (${pseudonyms.map(() => "?").join(",")}) AND status IN ('applied','simulated','pending_approval','proposed') ORDER BY requested_at DESC`, ...pseudonyms);
  return rows.map(rowToAction);
}
