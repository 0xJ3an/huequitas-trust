import { all, mcpAuditLog } from "@huequitas/core";
import { fmtDate, Hash, PageHeader, Section, Stat } from "@/components/ui";

export const metadata = { title: "Auditoría MCP" };

const STATUS: Record<string, string> = { ok: "Permitida", denied: "Denegada", error: "Error", not_found: "No encontrado", rate_limited: "Limitada" };

export default async function McpPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const rows = (status ? await all("SELECT * FROM mcp_audit WHERE status=? ORDER BY request_time DESC LIMIT 300", status) : await mcpAuditLog(300)) as Record<string, string | number | null>[];
  const byStatus = await all<{ status: string; n: number }>("SELECT status, COUNT(*) n FROM mcp_audit GROUP BY status");
  const byComp = await all<{ requesting_component: string; n: number }>("SELECT requesting_component, COUNT(*) n FROM mcp_audit GROUP BY requesting_component ORDER BY n DESC");
  const byOp = (await all<{ operation: string; n: number; ms: number }>("SELECT operation, COUNT(*) n, AVG(duration_ms) ms FROM mcp_audit GROUP BY operation ORDER BY n DESC"))
    .map((o) => ({ ...o, n: Number(o.n), ms: Math.round(Number(o.ms) * 10) / 10 }));
  const n = (s: string) => byStatus.find((b) => b.status === s)?.n ?? 0;

  return (
    <>
      <PageHeader title="Auditoría del servidor MCP" description="Registro de consultas (Tabla 17): identificador, componente solicitante, recursos accedidos, versiones, pᵢ, IPR y hash de la salida. Solo lectura y mínimo privilegio." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Permitidas" value={n("ok").toLocaleString("es-EC")} />
        <Stat label="Denegadas (alcance/token)" value={n("denied")} />
        <Stat label="Limitadas por tasa" value={n("rate_limited")} />
        <Stat label="No encontrado / error" value={n("not_found") + n("error")} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Por componente técnico">
          <ul className="space-y-1.5 text-sm">{byComp.map((c) => <li key={c.requesting_component} className="flex justify-between"><span>{c.requesting_component}</span><span className="mono text-ink-2">{c.n}</span></li>)}</ul>
        </Section>
        <Section title="Por recurso / herramienta" description="Latencia media en ms">
          <ul className="space-y-1.5 text-sm">{byOp.map((c) => <li key={c.operation} className="flex justify-between gap-2"><span className="mono text-xs">{c.operation}</span><span className="mono text-ink-2">{c.n} · {c.ms} ms</span></li>)}</ul>
        </Section>
      </div>
      <div className="mt-4 mb-3 flex flex-wrap gap-2 text-sm">
        {["", "ok", "denied", "rate_limited", "not_found"].map((s) => (
          <a key={s} href={s ? `?status=${s}` : "?"} className={`rounded-lg border border-line px-3 py-1.5 ${(status ?? "") === s ? "bg-surface-2 font-medium" : "bg-surface text-ink-2"}`}>{s ? STATUS[s] : "Todas"}</a>
        ))}
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-xs">
            <thead className="border-b border-line bg-surface-2 text-left text-ink-3">
              <tr>{["mcp_request_id", "request_time", "requesting_component", "operación / recursos", "estado", "case_id", "versiones", "pᵢ", "IPR", "output_hash", "ms"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={String(r.mcp_request_id)}>
                  <td className="mono px-3 py-2">{r.mcp_request_id}</td>
                  <td className="mono px-3 py-2 text-ink-2">{fmtDate(String(r.request_time), true)}</td>
                  <td className="px-3 py-2">{r.requesting_component}<span className="text-ink-3"> · {r.transport}</span></td>
                  <td className="px-3 py-2"><span className="mono">{r.operation}</span></td>
                  <td className="px-3 py-2" title={String(r.error ?? "")}>
                    <span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full" style={{ background: r.status === "ok" ? "var(--good)" : r.status === "denied" ? "var(--lvl-critical)" : "var(--lvl-medium)" }} />{STATUS[String(r.status)] ?? r.status}</span>
                  </td>
                  <td className="mono px-3 py-2 text-ink-2">{r.case_id ?? "—"}</td>
                  <td className="mono px-3 py-2 text-ink-3">{r.model_version ? `${r.preprocessing_version} · ${r.model_version} · ${r.threshold_version}` : "—"}</td>
                  <td className="mono px-3 py-2">{r.probability_suspicious ?? "—"}</td>
                  <td className="mono px-3 py-2">{r.ipr ?? "—"}</td>
                  <td className="px-3 py-2"><Hash value={r.output_hash as string} n={10} /></td>
                  <td className="mono px-3 py-2 text-ink-3">{r.duration_ms}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
