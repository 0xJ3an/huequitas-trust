import Link from "next/link";
import { notFound } from "next/navigation";
import { analyzeEcuadorian, get, reviewConsistency, reviewFlow, telemetryCoverage } from "@huequitas/core";
import { ConsistencyPanel, EscalationForm, LanguagePanel, TelemetryPanel } from "@/components/case-controls";
import { Hash, PageHeader, Section } from "@/components/ui";
import { FlowTimeline } from "@/components/flow-timeline";
import { StateBadge } from "@/components/entity-ui";

export const metadata = { title: "Reseña · flujo" };
export const dynamic = "force-dynamic";

export default async function ReviewFlowPage({ params, searchParams }: { params: Promise<{ reviewId: string }>; searchParams: Promise<{ esc_e?: string }> }) {
  const sp = await searchParams;
  const { reviewId } = await params;
  const id = decodeURIComponent(reviewId);
  const flow = await reviewFlow(id);
  if (!flow) notFound();
  const r = await get<{ rating: number; text: string; status: string; active: number | null }>(
    "SELECT r.rating, r.text, r.status, b.active FROM reviews r JOIN businesses b ON b.business_hash=r.business_hash WHERE r.review_id=?", id);
  const [telemetry, consistency, al, an] = await Promise.all([
    telemetryCoverage(id), reviewConsistency(id, flow.user_hash),
    get<{ escalated: number | null; ipr: number }>("SELECT escalated, ipr FROM alerts WHERE review_id=?", id),
    get<{ ipr: number }>("SELECT ipr FROM analyses WHERE review_id=? ORDER BY created_at DESC LIMIT 1", id),
  ]);
  return (
    <>
      <PageHeader eyebrow="Reseña · flujo de la metodología" title={flow.business}
        description={<>Reseña <Hash value={flow.review_id} n={20} /> · usuario <Link href={`/usuarios/${flow.user_hash}`} className="hover:underline"><Hash value={flow.user_hash} n={16} /></Link></>}
        actions={<>
          {r?.active === 0 && <StateBadge state="no_disponible" />}
          {flow.case_id && <Link href={`/alertas/${flow.case_id}`} className="btn-ghost">Expediente {flow.case_id}</Link>}
          <Link href={`/negocios/${flow.business_hash}`} className="btn-ghost">Negocio</Link>
        </>} />
      {r && <blockquote className="card mb-4 px-4 py-3 text-sm"><span className="font-medium">{r.rating}★</span> {r.text}{r.status === "deleted" && <span className="ml-2 text-xs text-ink-3">(eliminada / oculta)</span>}</blockquote>}
      <Section title="Línea de tiempo del flujo" description="Reseña → rastreador → registro encadenado → MCP → análisis (IPR) → alerta → reconstrucción → dictamen IA → revisión humana">
        <FlowTimeline flow={flow} />
      </Section>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <ConsistencyPanel contradictions={consistency.contradictions} groups={consistency.same_business ? [consistency.same_business] : []} focus={id} />
          <LanguagePanel ec={analyzeEcuadorian(r?.text ?? "")} />
        </div>
        <div className="min-w-0 space-y-4">
          <EscalationForm reviewId={id} caseId={flow.case_id ?? null} back={`/resenas/${id}`} escalated={!!al?.escalated} error={sp.esc_e ?? null}
            iprNote={an ? `IPR del modelo: ${Number(an.ipr).toFixed(1)}${al ? "" : " (sin alerta: el modelo no priorizó esta reseña)"}.` : "La reseña aún no tiene análisis del modelo."} />
          {telemetry && <TelemetryPanel cov={telemetry} />}
        </div>
      </div>
    </>
  );
}
