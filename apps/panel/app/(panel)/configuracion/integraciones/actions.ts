"use server";
import { revalidatePath } from "next/cache";
import { createMcpClient, revokeMcpClient, saveAiConfig } from "@huequitas/core";
import { requireAdmin, sameOrigin } from "@/lib/auth";

export type IntegrationState = { kind: "idle" } | { kind: "error"; message: string } | { kind: "ok"; message: string } | { kind: "token"; name: string; provider: string; token: string };

export async function aiAction(_p: IntegrationState, fd: FormData): Promise<IntegrationState> {
  if (!(await sameOrigin())) return { kind: "error", message: "Origen no válido" };
  const admin = await requireAdmin();
  const r = await saveAiConfig({ provider: String(fd.get("provider") ?? "local"), model: String(fd.get("model") ?? ""), api_key: String(fd.get("api_key") ?? "") || undefined }, admin.username);
  revalidatePath("/configuracion/integraciones");
  return r.ok ? { kind: "ok", message: "Proveedor de IA guardado. Se aplica en el próximo análisis." } : { kind: "error", message: r.error ?? "Error" };
}

export async function createClientAction(_p: IntegrationState, fd: FormData): Promise<IntegrationState> {
  if (!(await sameOrigin())) return { kind: "error", message: "Origen no válido" };
  const admin = await requireAdmin();
  const r = await createMcpClient({ name: String(fd.get("name") ?? ""), provider: String(fd.get("provider") ?? "claude"), scopes: fd.getAll("scopes").map(String) }, admin.username);
  revalidatePath("/configuracion/integraciones");
  return r.ok ? { kind: "token", name: r.client.name, provider: r.client.provider, token: r.token } : { kind: "error", message: r.error };
}

export async function revokeClientAction(fd: FormData): Promise<void> {
  if (!(await sameOrigin())) return;
  const admin = await requireAdmin();
  await revokeMcpClient(String(fd.get("client_id") ?? ""), admin.username);
  revalidatePath("/configuracion/integraciones");
}
