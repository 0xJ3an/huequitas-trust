/**
 * Informes forenses con marca temporal e integridad verificable.
 * Cada informe incluye: generated_at (UTC e hora de Ecuador), versión del generador,
 * cabeza de la cadena de eventos verificada y hash SHA-256 del contenido.
 */
import { canonicalJson, sha256 } from "./crypto.ts";
import { get } from "./db.ts";
import { forensicCasePackage } from "./analysis.ts";
import { recordCustody, verifyEventChain } from "./events.ts";
import { buildUserProfile } from "./profile.ts";
import { activeModel, activeThresholds } from "./model.ts";

export const REPORT_GENERATOR = "huequitas-trust/report-v1";

export function ecuadorTime(iso: string): string {
  return new Date(iso).toLocaleString("es-EC", { timeZone: "America/Guayaquil", dateStyle: "medium", timeStyle: "medium" });
}

async function seal<T extends object>(kind: string, body: T, actor: string) {
  const chain = await verifyEventChain();
  const generated_at = new Date().toISOString();
  const header = {
    report_type: kind,
    generator: REPORT_GENERATOR,
    generated_at,
    generated_at_local: ecuadorTime(generated_at),
    generated_by: actor,
    chain_verification: { ok: chain.ok, events_checked: chain.checked, head_hash: chain.head_hash },
    model: { model_version: (await activeModel()).model_version, threshold_version: (await activeThresholds()).threshold_version },
    notice: "Documento de apoyo a la revisión humana. El IPR/IRU prioriza revisión; no constituye confirmación de fraude.",
  };
  const content = { header, body };
  return { ...content, integrity: { algorithm: "SHA-256", content_hash: sha256(canonicalJson(content)) } };
}

export async function userReport(userHash: string, actor: string, purpose = "Generación de informe de usuario") {
  const profile = await buildUserProfile(userHash);
  if (!profile) return null;
  const alerts = profile.reviews.filter((r) => r.case_id).map((r) => ({ case_id: r.case_id, ipr: r.ipr, level: r.level, business: r.business, created_at: r.created_at }));
  const timeline = (await get<{ n: number }>("SELECT COUNT(*) n FROM events WHERE user_hash=?", userHash))?.n ?? 0;
  await recordCustody(null, userHash, actor, "informe_usuario", purpose, { profile_hash: profile.profile_hash });
  return seal("user_risk_report", { profile, alerts, timeline_events: timeline }, actor);
}

export async function caseReport(caseId: string, actor: string, purpose = "Generación de informe de caso") {
  const pkg = await forensicCasePackage(caseId);
  if (!pkg) return null;
  await recordCustody(caseId, pkg.analysis.user_hash, actor, "informe_caso", purpose, { package_hash: pkg.package_hash });
  return seal("forensic_case_report", pkg, actor);
}

export function verifyReport(report: { header: unknown; body: unknown; integrity: { content_hash: string } }): boolean {
  return sha256(canonicalJson({ header: report.header, body: report.body })) === report.integrity.content_hash;
}
