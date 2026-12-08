import { Search } from "lucide-react";
import { Clocks } from "./clocks";

export interface SystemStatus { mcp: boolean; chainOk: boolean; events: number; model: string; pending: number }

function Pill({ ok, label, value }: { ok?: boolean; label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {ok !== undefined && <span className="size-1.5 rounded-full" style={{ background: ok ? "var(--good)" : "var(--lvl-critical)", boxShadow: `0 0 6px ${ok ? "var(--good)" : "var(--lvl-critical)"}` }} />}
      <span className="text-ink-3">{label}</span>
      <span className="mono text-ink">{value}</span>
    </span>
  );
}

export function Topbar({ status }: { status: SystemStatus }) {
  return (
    <div className="sticky top-0 z-20 no-print">
      <div className="flex items-center justify-center gap-3 px-3 py-0.5 text-center text-[10px] font-semibold uppercase tracking-[0.14em] text-white" style={{ background: "var(--banner)" }}>
        {process.env.PANEL_ENV === "production" ? "Producción · Datos reales seudonimizados (LOPDP) · Uso restringido a revisión de integridad" : "Entorno controlado · Datos seudonimizados (LOPDP) · Uso restringido a revisión de integridad"}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-surface/95 px-4 py-2 backdrop-blur sm:px-6">
        <form action="/buscar" className="relative w-full max-w-sm sm:w-72">
          <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
          <input name="q" className="input py-1 pl-8 text-[12.5px]" placeholder="Buscar CASE-…, usr_…, ses_…, rev_…" aria-label="Búsqueda global de entidades" />
        </form>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11.5px]">
          <Pill ok={status.mcp} label="MCP" value={status.mcp ? "en línea" : "sin conexión"} />
          <Pill ok={status.chainOk} label="Cadena" value={`${status.events.toLocaleString("es-EC")} eslabones`} />
          <Pill label="Modelo" value={status.model} />
          <Pill label="Dictámenes pendientes" value={String(status.pending)} />
        </div>
        <div className="ml-auto"><Clocks /></div>
      </div>
    </div>
  );
}
