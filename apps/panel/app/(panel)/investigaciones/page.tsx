import Link from "next/link";
import { Bot } from "lucide-react";
import { listInvestigations } from "@huequitas/core";
import { Empty, fmtDate, LevelBadge, PageHeader, Stat } from "@/components/ui";

export const metadata = { title: "Dictámenes IA" };

const STATUS: Record<string, { t: string; c: string }> = {
  pending_review: { t: "Pendiente de revisión", c: "var(--lvl-medium)" },
  endorsed: { t: "Respaldado por analista", c: "var(--good)" },
  rejected: { t: "Rechazado por analista", c: "var(--lvl-critical)" },
};

export default async function InvestigationsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const all = await listInvestigations();
  const rows = status ? all.filter((i) => i.status === status) : all;
  const n = (s: string) => all.filter((i) => i.status === s).length;
  return (
    <>
      <PageHeader eyebrow="Operaciones · revisión manual" title="Cola de dictámenes de IA"
        description="Hipótesis que el agente investigador construyó con las herramientas MCP y que superaron las reglas R1–R10 del servidor (evidencia citada, proporcionalidad, lenguaje no concluyente). Ninguna tiene efectos hasta que un analista la revisa." />
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Total" value={all.length} icon={<Bot className="size-4" />} />
        <Stat label="Pendientes" value={n("pending_review")} />
        <Stat label="Respaldados" value={n("endorsed")} />
        <Stat label="Rechazados" value={n("rejected")} />
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {[["", "Todos"], ["pending_review", "Pendientes"], ["endorsed", "Respaldados"], ["rejected", "Rechazados"]].map(([k, l]) => (
          <Link key={k} href={k ? `?status=${k}` : "?"} className={`chip px-2.5 py-1 text-[12px] ${(status ?? "") === k ? "border-accent text-ink" : ""}`}>{l}</Link>
        ))}
      </div>
      {rows.length === 0 ? <Empty>Sin dictámenes. Abre un caso y pulsa “Investigar con IA (MCP)”.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[960px] text-[12.5px]">
            <thead className="border-b border-line bg-surface-2 text-left"><tr className="label">
              <th className="px-3 py-2 font-semibold">Dictamen</th><th className="px-3 py-2 font-semibold">Caso</th><th className="px-3 py-2 font-semibold">Hipótesis</th>
              <th className="px-3 py-2 font-semibold">Prioridad sugerida</th><th className="px-3 py-2 text-right font-semibold">Confianza</th><th className="px-3 py-2 text-right font-semibold">Hallazgos</th>
              <th className="px-3 py-2 font-semibold">Agente</th><th className="px-3 py-2 font-semibold">Estado</th><th className="px-3 py-2 font-semibold">Fecha</th>
            </tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((i) => (
                <tr key={i.investigation_id} className="hover:bg-surface-2">
                  <td className="px-3 py-2"><Link className="mono text-accent hover:underline" href={`/investigaciones/${i.investigation_id}`}>{i.investigation_id}</Link></td>
                  <td className="px-3 py-2"><Link className="mono hover:text-accent" href={`/alertas/${i.case_id}`}>{i.case_id}</Link></td>
                  <td className="max-w-sm truncate px-3 py-2 text-ink-2">{i.hypothesis}</td>
                  <td className="px-3 py-2"><LevelBadge level={i.suggested_priority} /></td>
                  <td className="mono px-3 py-2 text-right">{i.confidence.toFixed(2)}</td>
                  <td className="mono px-3 py-2 text-right">{(i.dossier.findings as unknown[]).length}</td>
                  <td className="mono px-3 py-2 text-ink-3">{i.provider}</td>
                  <td className="px-3 py-2"><span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full" style={{ background: STATUS[i.status]?.c }} />{STATUS[i.status]?.t ?? i.status}</span></td>
                  <td className="mono px-3 py-2 text-ink-3">{fmtDate(i.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
