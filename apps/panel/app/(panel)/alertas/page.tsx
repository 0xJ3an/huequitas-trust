import Link from "next/link";
import { StateBadge } from "@/components/entity-ui";
import { ShieldAlert } from "lucide-react";
import { coverageForCases, listAlerts } from "@huequitas/core";
import { Empty, fmtDate, Hash, LevelBadge, PageHeader, STATUS_TEXT } from "@/components/ui";

const LEVEL_SHORT: Record<string, string> = { medium: "media", high: "alta", critical: "crítica" };

export const metadata = { title: "Alertas" };

const FILTERS = [
  { key: "", label: "Todas" }, { key: "critical", label: "Crítica" }, { key: "high", label: "Alta" }, { key: "medium", label: "Media" },
];

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ level?: string; status?: string }> }) {
  const sp = await searchParams;
  const level = ["critical", "high", "medium"].includes(sp.level ?? "") ? sp.level : undefined;
  const status = sp.status === "closed" ? "closed" : sp.status === "all" ? undefined : "open";
  const alerts = await listAlerts({ level, status, limit: 300 });
  const cov = await coverageForCases(alerts.map((a) => a.case_id));
  const q = (o: Record<string, string | undefined>) => "?" + new URLSearchParams(Object.entries({ level, status: sp.status, ...o }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <>
      <PageHeader title="Alertas priorizadas" description="Casos con IPR ≥ 40 vinculados a evidencia. Ningún caso se sanciona automáticamente: toda acción requiere revisión humana documentada." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
          {FILTERS.map((f) => (
            <Link key={f.key} href={q({ level: f.key || undefined })} className={`rounded-md px-3 py-1.5 text-sm ${(level ?? "") === f.key ? "bg-surface-2 font-medium" : "text-ink-2"}`}>{f.label}</Link>
          ))}
        </div>
        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
          {[{ k: undefined, l: "Abiertas" }, { k: "closed", l: "Cerradas" }, { k: "all", l: "Todas" }].map((f) => (
            <Link key={f.l} href={q({ status: f.k })} className={`rounded-md px-3 py-1.5 text-sm ${sp.status === f.k ? "bg-surface-2 font-medium" : "text-ink-2"}`}>{f.l}</Link>
          ))}
        </div>
        <span className="ml-auto text-sm text-ink-3">{alerts.length} caso(s)</span>
      </div>

      {alerts.length === 0 ? <Empty>No hay casos con este filtro.</Empty> : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-line bg-surface-2 text-left text-xs text-ink-3">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Caso</th>
                  <th className="px-4 py-2.5 font-medium">Negocio y reseña</th>
                  <th className="px-4 py-2.5 font-medium">Usuario</th>
                  <th className="px-4 py-2.5 font-medium">Prioridad</th>
                  <th className="px-4 py-2.5 font-medium">Estado</th>
                  <th className="px-4 py-2.5 font-medium">Detectado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {alerts.map((a) => (
                  <tr key={a.case_id} className="hover:bg-surface-2/60">
                    <td className="px-4 py-3"><Link href={`/alertas/${a.case_id}`} className="mono whitespace-nowrap text-xs font-medium text-accent hover:underline">{a.case_id}</Link></td>
                    <td className="max-w-sm px-4 py-3">
                      <div className="font-medium"><Link href={`/negocios/${a.business_hash}`} className="hover:underline">{a.business}</Link> <span className="font-normal text-ink-3">· {a.rating}★</span>{a.business_active === 0 && <span className="ml-1.5"><StateBadge state="no_disponible" /></span>}</div>
                      <p className="truncate text-xs text-ink-3">{a.text}</p>
                    </td>
                    <td className="px-4 py-3"><Link href={`/usuarios/${a.user_hash}`} className="hover:underline"><Hash value={a.user_hash} n={14} /></Link></td>
                    <td className="px-4 py-3"><LevelBadge level={a.priority_level} ipr={a.ipr} />{Number(a.op_priority) !== Number(a.ipr) && <div className="mt-1 text-[10.5px] text-ink-3" title="IPR × 0,5: el negocio no está visible">operativa {Number(a.op_priority).toFixed(1)}</div>}
                      {a.escalated ? <div className="mt-1 inline-flex items-center gap-1 rounded-[2px] px-1 text-[10.5px] font-medium" style={{ color: "var(--lvl-high)", border: "1px solid var(--lvl-high)" }} title={a.escalation_reason ?? ""}>escalado · {LEVEL_SHORT[a.escalation_level ?? ""] ?? a.escalation_level}</div> : null}
                      {a.original_ipr != null && Math.abs(Number(a.original_ipr) - Number(a.ipr)) >= 0.5 && <div className="mono mt-1 text-[10.5px] text-ink-3" title={`Versión ${a.priority_version} · ${a.priority_source}`}>original {Number(a.original_ipr).toFixed(1)} → v{a.priority_version}</div>}
                      {cov[a.case_id] && <div className={`mono mt-1 text-[10.5px] ${cov[a.case_id].observed < 6 ? "text-[var(--lvl-high)]" : "text-ink-3"}`} title="Señales observadas (no imputadas) del IPR">evidencia {cov[a.case_id].observed}/{cov[a.case_id].total}</div>}</td>
                    <td className="px-4 py-3 text-xs">
                      <span className="text-ink-2">{STATUS_TEXT[a.status] ?? a.status}</span>
                      {a.reinforced_preservation ? <span className="ml-2 inline-flex items-center gap-1 text-ink-3" title="Edición/eliminación posterior a la alerta"><ShieldAlert className="size-3.5" />preservación</span> : null}
                      {a.review_status === "deleted" && <span className="ml-2 text-ink-3">· eliminada</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-3">{fmtDate(a.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
