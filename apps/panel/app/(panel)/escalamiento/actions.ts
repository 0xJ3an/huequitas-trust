"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { deescalateCase, escalateCase, reevaluateCase, type EscalationEvidence } from "@huequitas/core";
import { requireSession, sameOrigin } from "@/lib/auth";

const KINDS = new Set(["evento", "caso", "resena", "cuenta", "externa"]);
const back = (form: FormData) => {
  const b = String(form.get("back") ?? "/alertas");
  return /^\/(alertas|resenas)\/[\w-]+$/.test(b) ? b : "/alertas";
};

export async function escalateAction(form: FormData) {
  const s = await requireSession();
  const to = back(form);
  if (!(await sameOrigin())) redirect(`${to}?esc_e=${encodeURIComponent("Origen no válido")}`);
  const evidence: EscalationEvidence[] = [0, 1, 2].map((i) => ({
    kind: String(form.get(`ev_kind_${i}`) ?? "externa") as EscalationEvidence["kind"],
    ref: String(form.get(`ev_ref_${i}`) ?? "").slice(0, 200), note: String(form.get(`ev_note_${i}`) ?? "").slice(0, 500),
  })).filter((e) => KINDS.has(e.kind) && (e.ref.trim() || e.note.trim()));
  let r: { case_id: string } | null = null, err = "";
  try {
    r = await escalateCase({ review_id: String(form.get("review_id") ?? ""), level: String(form.get("level")) as never, justification: String(form.get("justification") ?? ""), evidence, actor: s.user });
  } catch (e) { err = (e as Error).message; }
  if (err || !r) redirect(`${to}?esc_e=${encodeURIComponent(err)}#escalamiento`);
  revalidatePath("/alertas");
  redirect(`/alertas/${r.case_id}?esc_ok=1#prioridad`);
}

export async function deescalateAction(form: FormData) {
  const s = await requireSession();
  const caseId = String(form.get("case_id") ?? "");
  if (!(await sameOrigin()) || !/^CASE-[A-F0-9]{10}$/.test(caseId)) redirect("/alertas");
  let err = "";
  try { await deescalateCase(caseId, s.user, String(form.get("justification") ?? "")); } catch (e) { err = (e as Error).message; }
  redirect(`/alertas/${caseId}${err ? `?esc_e=${encodeURIComponent(err)}#escalamiento` : "?esc_ok=0#prioridad"}`);
}

export async function reevaluateAction(form: FormData) {
  await requireSession();
  const reviewId = String(form.get("review_id") ?? "");
  const caseId = String(form.get("case_id") ?? "");
  if (!(await sameOrigin()) || !/^rev_[a-f0-9]{16}$/.test(reviewId)) redirect("/alertas");
  await reevaluateCase(reviewId, "panel:reevaluacion_manual");
  redirect(`/alertas/${caseId}?reev=1#prioridad`);
}
