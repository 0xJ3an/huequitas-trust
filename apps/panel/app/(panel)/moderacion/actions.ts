"use server";
import { revalidatePath } from "next/cache";
import { approveEnforcement, rejectEnforcement, requestEnforcement, revertEnforcement, saveEnforcementSettings } from "@huequitas/core";
import { requireAdmin, requireSession, sameOrigin } from "@/lib/auth";

export type ModState = { kind: "idle" } | { kind: "ok"; message: string } | { kind: "error"; message: string };

function refresh(caseId?: string | null) {
  revalidatePath("/moderacion");
  if (caseId) revalidatePath(`/alertas/${caseId}`);
}

export async function requestAction(_p: ModState, fd: FormData): Promise<ModState> {
  if (!(await sameOrigin())) return { kind: "error", message: "Origen no válido" };
  const s = await requireSession();
  const caseId = String(fd.get("case_id") ?? "");
  const r = await requestEnforcement({
    case_id: caseId, action_type: String(fd.get("action_type") ?? ""), days: fd.get("days") ? Number(fd.get("days")) : undefined,
    scope: fd.get("campaign") === "on" ? "campaign" : "single", reason: String(fd.get("reason") ?? ""),
  }, s.user, { role: s.role === "admin" ? "admin" : "analyst" });
  refresh(caseId);
  return r.ok ? { kind: "ok", message: r.message } : { kind: "error", message: r.error };
}

export async function approveAction(fd: FormData) {
  if (!(await sameOrigin())) return;
  const a = await requireAdmin();
  await approveEnforcement(String(fd.get("action_id")), a.username);
  refresh(String(fd.get("case_id") ?? ""));
}

export async function rejectAction(fd: FormData) {
  if (!(await sameOrigin())) return;
  const a = await requireAdmin();
  await rejectEnforcement(String(fd.get("action_id")), a.username, String(fd.get("why") ?? "Rechazada por el administrador"));
  refresh(String(fd.get("case_id") ?? ""));
}

export async function revertAction(fd: FormData) {
  if (!(await sameOrigin())) return;
  const a = await requireAdmin();
  await revertEnforcement(String(fd.get("action_id")), a.username, String(fd.get("why") || "Reversión manual desde el panel"));
  refresh(String(fd.get("case_id") ?? ""));
}

export async function settingsAction(_p: ModState, fd: FormData): Promise<ModState> {
  if (!(await sameOrigin())) return { kind: "error", message: "Origen no válido" };
  const a = await requireAdmin();
  const g = (k: string) => String(fd.get(k) ?? "").trim();
  const r = await saveEnforcementSettings({
    mode: g("mode"), use_connector_credentials: fd.get("use_connector_credentials") === "on", dual_control: fd.get("dual_control") === "on",
    quarantine_max_days: g("quarantine_max_days"), suspend_max_days: g("suspend_max_days"), dual_control_days: g("dual_control_days"),
    users: { banned_until: g("u_banned_until"), can_report: g("u_can_report") },
    reviews: { hidden: g("r_hidden"), notes: g("r_notes"), updated_at: g("r_updated_at") },
  }, a.username);
  refresh();
  return r.ok ? { kind: "ok", message: "Configuración de moderación guardada." } : { kind: "error", message: r.error ?? "Error" };
}
