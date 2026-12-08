/**
 * Flujo de la metodología por reseña, tal como lo describe el documento del proyecto:
 *   Reseña en la plataforma → rastreador (captura) → registro seudonimizado y encadenado → acceso de la IA vía MCP
 *   → análisis IA + modelo (IPR) → alerta priorizada → reconstrucción forense (replay) → dictamen IA → revisión humana.
 * Cada etapa se deriva de registros reales (eventos, auditoría MCP, análisis, alertas, custodia, dictámenes y revisiones),
 * nunca de un estado declarado a mano: si el registro no existe, la etapa no está cumplida.
 */
import { all, get } from "./db.ts";

export type StepState = "done" | "current" | "pending" | "skipped" | "blocked";
export interface FlowStep {
  key: string; n: number; title: string; actor: string; state: StepState; at: string | null; detail: string; evidence?: string; href?: string;
}
export interface ReviewFlow {
  review_id: string; user_hash: string; business_hash: string; business: string; case_id: string | null;
  steps: FlowStep[]; current: number; current_title: string; outcome: string; completed: boolean; progress: number;
}

const DECISION_TEXT: Record<string, string> = {
  legitimate: "Legítima — sin acción", suspicious_monitor: "Sospechosa — mantener observación",
  manipulation_confirmed: "Manipulación confirmada", inconclusive: "Inconclusa — evidencia insuficiente",
};
export const FLOW_STEPS = [
  ["publicacion", "Reseña en Huequitas.com", "Usuario de la plataforma"],
  ["captura", "Captura por el rastreador", "Rastreador / conector"],
  ["registro", "Registro seudonimizado y encadenado", "Repositorio de eventos (HMAC + SHA-256)"],
  ["mcp", "Acceso de la IA vía MCP", "Servidor MCP (auditado)"],
  ["analisis", "Análisis IA + modelo (IPR)", "Servicio analítico"],
  ["alerta", "Alerta priorizada", "Motor de priorización"],
  ["reconstruccion", "Reconstrucción forense (replay)", "Analista / agente"],
  ["dictamen", "Dictamen de la IA", "Agente investigador vía MCP"],
  ["revision", "Revisión humana", "Analista forense"],
] as const;

const short = (h: string | null | undefined, n = 12) => (h ? `${h.slice(0, n)}…` : "");

export async function reviewFlow(reviewId: string): Promise<ReviewFlow | null> {
  const r = await get<{ review_id: string; user_hash: string; business_hash: string; session_id: string | null; created_at: string; status: string; business: string }>(
    "SELECT r.review_id, r.user_hash, r.business_hash, r.session_id, r.created_at, r.status, b.name AS business FROM reviews r JOIN businesses b ON b.business_hash=r.business_hash WHERE r.review_id=?", reviewId);
  if (!r) return null;
  const ev = await get<{ seq: number; ts: string; received_at: string; source: string; hash: string }>(
    "SELECT seq, ts, received_at, source, hash FROM events WHERE review_id=? AND type='review.create' ORDER BY seq LIMIT 1", reviewId);
  const an = await get<{ analysis_id: string; case_id: string; created_at: string; ipr: number; priority_level: string; model_version: string; mcp_requests: string }>(
    "SELECT analysis_id, case_id, created_at, ipr, priority_level, model_version, mcp_requests FROM analyses WHERE review_id=? ORDER BY created_at DESC LIMIT 1", reviewId);
  const alert = await get<{ case_id: string; status: string; created_at: string; ipr: number; priority_level: string }>("SELECT case_id, status, created_at, ipr, priority_level FROM alerts WHERE review_id=?", reviewId);
  const caseId = alert?.case_id ?? an?.case_id ?? null;
  const mcpIds: string[] = an ? JSON.parse(an.mcp_requests || "[]") : [];
  const mcp = mcpIds.length
    ? await get<{ n: number; first: string; denied: number }>(`SELECT COUNT(*) AS n, MIN(request_time) AS first, SUM(CASE WHEN status <> 'ok' THEN 1 ELSE 0 END) AS denied FROM mcp_audit WHERE mcp_request_id IN (${mcpIds.map(() => "?").join(",")})`, ...mcpIds)
    : caseId ? await get<{ n: number; first: string; denied: number }>("SELECT COUNT(*) AS n, MIN(request_time) AS first, SUM(CASE WHEN status <> 'ok' THEN 1 ELSE 0 END) AS denied FROM mcp_audit WHERE case_id=?", caseId) : undefined;
  const recon = caseId ? await get<{ at: string; actor: string; action: string }>(
    `SELECT at, actor, action FROM custody WHERE (case_id=? AND action IN ('lectura_paquete_forense','consulta_caso'))
        OR (action='replay_sesion' AND subject=? AND details LIKE ?) ORDER BY at LIMIT 1`, caseId, r.user_hash, `%${r.session_id ?? "__none__"}%`) : undefined;
  const inv = caseId ? await get<{ investigation_id: string; status: string; created_at: string; suggested_priority: string; reviewed_by: string | null }>(
    "SELECT investigation_id, status, created_at, suggested_priority, reviewed_by FROM investigations WHERE case_id=? ORDER BY created_at DESC LIMIT 1", caseId) : undefined;
  const hr = caseId ? await get<{ reviewer: string; decision: string; recorded_at: string; hash: string }>(
    "SELECT reviewer, decision, recorded_at, hash FROM human_reviews WHERE case_id=? ORDER BY recorded_at DESC LIMIT 1", caseId) : undefined;
  const enf = caseId ? await all<{ action_type: string; status: string; mode: string }>("SELECT action_type, status, mode FROM enforcement_actions WHERE case_id=? ORDER BY requested_at", caseId) : [];

  const noAlert = !!an && !alert;
  const ipr = an ? Number(an.ipr) : null;
  const facts: Record<string, Partial<FlowStep> & { ok: boolean; skip?: boolean }> = {
    publicacion: { ok: true, at: r.created_at, detail: `${r.business}${r.status === "deleted" ? " · luego eliminada/oculta" : ""}` },
    captura: { ok: !!ev, at: ev?.ts ?? null, detail: ev ? `Evento review.create · fuente ${ev.source}` : "Aún no capturada", evidence: ev ? `seq ${ev.seq}` : undefined, href: ev ? `/eventos` : undefined },
    registro: { ok: !!ev, at: ev?.received_at ?? null, detail: ev ? `Seudónimo ${short(r.user_hash, 14)} · eslabón SHA-256` : "Sin registro", evidence: ev ? short(ev.hash, 16) : undefined },
    mcp: { ok: !!mcp && Number(mcp.n) > 0, at: mcp?.first ?? null, detail: mcp && Number(mcp.n) > 0 ? `${mcp.n} consulta(s) auditada(s)${Number(mcp.denied) ? ` · ${mcp.denied} denegada(s)` : ""}` : "La IA aún no consultó los datos", href: "/mcp" },
    analisis: { ok: !!an, at: an?.created_at ?? null, detail: an ? `IPR ${ipr!.toFixed(1)} · nivel ${an.priority_level} · ${an.model_version}` : "Pendiente de análisis" },
    alerta: noAlert
      ? { ok: false, skip: true, at: null, detail: `No requiere alerta: IPR ${ipr!.toFixed(1)}, nivel «${an!.priority_level}» bajo el umbral «media»` }
      : { ok: !!alert, at: alert?.created_at ?? null, detail: alert ? `${alert.case_id} · ${alert.priority_level} · IPR ${Number(alert.ipr).toFixed(1)}` : "—", href: alert ? `/alertas/${alert.case_id}` : undefined },
    reconstruccion: noAlert ? { ok: false, skip: true, at: null, detail: "No aplica" }
      : { ok: !!recon, at: recon?.at ?? null, detail: recon ? `${recon.action === "replay_sesion" ? "Replay de la sesión" : recon.action === "lectura_paquete_forense" ? "Paquete forense leído" : "Expediente consultado"} por ${recon.actor}` : r.session_id ? "Replay disponible, sin consultar" : "Sin sesión para reproducir", href: r.session_id ? `/replay/${r.session_id}` : undefined },
    dictamen: noAlert ? { ok: false, skip: true, at: null, detail: "No aplica" }
      : { ok: !!inv, at: inv?.created_at ?? null, detail: inv ? `Prioridad sugerida ${inv.suggested_priority} · ${inv.status === "pending_review" ? "validado (R1–R10), en cola de revisión" : inv.status}` : "Sin dictamen de la IA", href: inv ? `/investigaciones/${inv.investigation_id}` : undefined },
    revision: noAlert ? { ok: false, skip: true, at: null, detail: "No aplica: el caso no se priorizó" }
      : { ok: !!hr, at: hr?.recorded_at ?? null, detail: hr ? `${DECISION_TEXT[hr.decision] ?? hr.decision} · ${hr.reviewer}${enf.length ? ` · moderación: ${enf.map((e) => `${e.action_type} (${e.status})`).join(", ")}` : ""}` : alert?.status === "in_review" ? "En revisión por un analista" : "Pendiente de decisión humana", evidence: hr ? short(hr.hash, 16) : undefined, href: alert ? `/alertas/${alert.case_id}#decision` : undefined },
  };

  let current = -1;
  const steps: FlowStep[] = FLOW_STEPS.map(([key, title, actor], i) => {
    const f = facts[key];
    let state: StepState = f.skip ? "skipped" : f.ok ? "done" : "pending";
    if (state === "pending" && current === -1) { current = i; state = "current"; }
    return { key, n: i + 1, title, actor, state, at: f.at ?? null, detail: f.detail ?? "", evidence: f.evidence, href: f.href };
  });
  // Etapas opcionales (replay, dictamen) no bloquean la revisión humana: si la revisión ya ocurrió, se marcan como omitidas.
  if (hr) for (const s of steps) if (s.state === "current" || s.state === "pending") { s.state = "skipped"; if (s.key !== "revision") s.detail += " (no realizada antes de la decisión)"; }
  if (hr) current = -1;
  const completed = current === -1;
  const outcome = hr ? `Revisión humana: ${DECISION_TEXT[hr.decision] ?? hr.decision}` : noAlert ? `Sin prioridad suficiente (IPR ${ipr!.toFixed(1)}): flujo cerrado sin alerta` : completed ? "Flujo completo" : steps[current].detail;
  const relevant = steps.filter((s) => s.state !== "skipped");
  return {
    review_id: r.review_id, user_hash: r.user_hash, business_hash: r.business_hash, business: r.business, case_id: caseId, steps,
    current: completed ? steps.length : current + 1, current_title: completed ? (hr ? "Revisión humana completada" : "Cerrado sin alerta") : steps[current].title,
    outcome, completed, progress: Math.round((relevant.filter((s) => s.state === "done").length / Math.max(1, relevant.length)) * 100),
  };
}

/** Etapa actual de varias reseñas (para listas). */
export async function reviewStages(reviewIds: string[]): Promise<Map<string, { current: number; title: string; completed: boolean; total: number }>> {
  const flows = await Promise.all(reviewIds.map((id) => reviewFlow(id)));
  return new Map(flows.filter((f): f is ReviewFlow => !!f).map((f) => [f.review_id, { current: f.current, title: f.current_title, completed: f.completed, total: f.steps.length }]));
}

/** Resumen del flujo de todas las reseñas de un usuario. */
export async function userFlow(userHash: string) {
  const ids = (await all<{ review_id: string }>("SELECT review_id FROM reviews WHERE user_hash=? ORDER BY created_at DESC", userHash)).map((x) => x.review_id);
  const flows = (await Promise.all(ids.map((id) => reviewFlow(id)))).filter((f): f is ReviewFlow => !!f);
  const byStep = FLOW_STEPS.map(([key, title], i) => ({ key, title, n: i + 1,
    reached: flows.filter((f) => f.steps[i].state === "done").length, here: flows.filter((f) => !f.completed && f.current === i + 1).length }));
  return { flows, byStep, total: flows.length, completed: flows.filter((f) => f.completed).length };
}
