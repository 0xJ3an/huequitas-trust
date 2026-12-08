"use server";
import { revalidatePath } from "next/cache";
import {
  changePassword, discoverSchema, resetConnectorCursor, saveConnectorConfig, syncHuequitas, testConnector, updateAccount,
  type AccountStatus, type PanelRole, type SyncResult, type TestResult,
} from "@huequitas/core";
import { getAccount, requireAdmin, sameOrigin } from "@/lib/auth";
import { runAnalysisInBackground } from "@/lib/jobs";

function formToConfig(fd: FormData) {
  const g = (k: string) => String(fd.get(k) ?? "").trim();
  return {
    engine: g("engine") || "postgres",
    url: g("url") || undefined,
    ssl: g("ssl") || "require",
    schema: g("schema"),
    users: { table: g("u_table"), id: g("u_id"), created_at: g("u_created_at"), name: g("u_name"), email: g("u_email"), ip: g("u_ip"), last_seen: g("u_last_seen"), banned_until: g("u_banned_until") },
    reviews: {
      table: g("r_table"), id: g("r_id"), user_id: g("r_user_id"), business_id: g("r_business_id"), rating: g("r_rating"), text: g("r_text"),
      created_at: g("r_created_at"), updated_at: g("r_updated_at"), deleted_at: g("r_deleted_at"), status: g("r_status"), deleted_value: g("r_deleted_value") || "deleted",
    },
    businesses: { table: g("b_table"), id: g("b_id"), name: g("b_name"), category: g("b_category"), zone: g("b_zone"), category_table: g("b_category_table"), category_label: g("b_category_label"), active: g("b_active") },
    batch_size: Number(g("batch_size") || 500),
    max_rows_per_sync: Number(g("max_rows") || 20000),
    auto_sync_minutes: Number(g("auto_sync") || 0),
    auto_analyze: fd.get("auto_analyze") === "on",
  };
}

export type ActionState =
  | { kind: "idle" }
  | { kind: "saved"; message: string }
  | { kind: "error"; message: string }
  | { kind: "test"; result: TestResult }
  | { kind: "schema"; tables: Record<string, string[]> }
  | { kind: "sync"; result: SyncResult; analysis: string };

export async function connectorAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  if (!(await sameOrigin())) return { kind: "error", message: "Origen no válido" };
  const admin = await requireAdmin();
  const op = String(fd.get("op") ?? "save");
  try {
    if (op === "save") {
      const r = await saveConnectorConfig(formToConfig(fd), admin.username, fd.get("enabled") === "on");
      revalidatePath("/configuracion");
      return r.ok ? { kind: "saved", message: "Configuración guardada y cifrada." } : { kind: "error", message: r.error ?? "Error" };
    }
    if (op === "test") return { kind: "test", result: await testConnector(formToConfig(fd)) };
    if (op === "schema") {
      const r = await discoverSchema(formToConfig(fd));
      return r.ok ? { kind: "schema", tables: r.tables ?? {} } : { kind: "error", message: r.error ?? "Error" };
    }
    if (op === "reset") {
      await resetConnectorCursor(admin.username);
      revalidatePath("/configuracion");
      return { kind: "saved", message: "Cursor reiniciado: la próxima sincronización revisará todo el histórico (sin duplicar eventos)." };
    }
    if (op === "sync") {
      const result = await syncHuequitas(admin.username);
      const imported = result.reviews_created + result.reviews_edited;
      const analysis = imported > 0 ? runAnalysisInBackground(admin.username) : "Sin reseñas nuevas o modificadas que analizar.";
      revalidatePath("/configuracion");
      return { kind: "sync", result, analysis };
    }
  } catch (e) {
    return { kind: "error", message: (e as Error).message.slice(0, 300) };
  }
  return { kind: "idle" };
}

export async function accountAction(fd: FormData) {
  if (!(await sameOrigin())) return;
  const admin = await requireAdmin();
  const username = String(fd.get("username") ?? "");
  const status = (String(fd.get("status") ?? "") || undefined) as AccountStatus | undefined;
  const role = (String(fd.get("role") ?? "") || undefined) as PanelRole | undefined;
  if (status && !["active", "pending", "disabled"].includes(status)) return;
  if (role && !["admin", "analyst"].includes(role)) return;
  await updateAccount(admin, username, { status, role });
  revalidatePath("/configuracion/cuentas");
}

export async function passwordAction(_prev: { ok?: boolean; message?: string }, fd: FormData): Promise<{ ok?: boolean; message?: string }> {
  if (!(await sameOrigin())) return { ok: false, message: "Origen no válido" };
  const a = await getAccount();
  if (!a) return { ok: false, message: "Sesión expirada" };
  const next = String(fd.get("next") ?? "");
  if (next !== String(fd.get("next2") ?? "")) return { ok: false, message: "Las contraseñas nuevas no coinciden." };
  const r = await changePassword(a.username, String(fd.get("current") ?? ""), next);
  return r.ok ? { ok: true, message: "Contraseña actualizada. Vuelva a ingresar." } : { ok: false, message: r.error };
}
