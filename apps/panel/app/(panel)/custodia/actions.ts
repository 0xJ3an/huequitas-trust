"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { anchorNow, verifyAnchor } from "@huequitas/core";
import { requireAdmin, requireSession, sameOrigin } from "@/lib/auth";

export async function anchorNowAction() {
  const a = await requireAdmin();
  if (!(await sameOrigin())) redirect("/custodia?e=origen");
  const r = await anchorNow(`panel:${a.username}`);
  revalidatePath("/custodia");
  redirect(r.ok ? `/custodia?anclado=${r.anchors.length}` : `/custodia?e=${encodeURIComponent(r.error ?? "No se pudo anclar")}`);
}

export async function verifyAnchorAction(form: FormData) {
  const s = await requireSession();
  if (!(await sameOrigin())) redirect("/custodia?e=origen");
  const id = String(form.get("anchor_id") ?? "").slice(0, 80);
  await verifyAnchor(id, `panel:${s.user}`);
  redirect(`/custodia?v=${encodeURIComponent(id)}#anclajes`);
}
