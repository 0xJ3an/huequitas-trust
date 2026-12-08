import Link from "next/link";
import { listBusinesses, BUSINESS_ACTIVE_DAYS } from "@huequitas/core";
import { Empty, fmtDate, PageHeader, Stat } from "@/components/ui";
import { Pager, StateBadge } from "@/components/entity-ui";

export const metadata = { title: "Negocios" };
export const dynamic = "force-dynamic";

type SP = { q?: string; state?: string; sort?: string; page?: string };
const SORTS = [["risk", "Mayor riesgo"], ["burst", "Mayor ráfaga"], ["reviews", "Más reseñas"], ["recent", "Actividad reciente"], ["name", "Nombre"]];

export default async function BusinessesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const state = ["activo", "sin_actividad", "no_disponible"].includes(sp.state ?? "") ? sp.state : undefined;
  const data = await listBusinesses({ q: sp.q?.trim() || undefined, state, sort: sp.sort, page: Number(sp.page) || 1, size: 50 });
  const all = await listBusinesses({ size: 10 });
  const link = (s?: string) => `/negocios?${new URLSearchParams(Object.entries({ q: sp.q, sort: sp.sort, state: s }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <>
      <PageHeader title="Negocios" description={<>Negocios sincronizados desde Huequitas.com. <b>No disponible</b>: la plataforma lo desactivó (is_active = 0) y ya no es visible, por lo que la prioridad operativa de sus reseñas se reduce ×0,5. <b>Activo</b>: recibió reseñas en los últimos {BUSINESS_ACTIVE_DAYS} días.</>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[[undefined, "Total", all.counts.total], ["activo", "Activos", all.counts.activo], ["sin_actividad", "Sin actividad reciente", all.counts.sin_actividad], ["no_disponible", "No disponibles", all.counts.no_disponible]].map(([k, l, n]) => (
          <Link key={String(l)} href={link(k as string | undefined)} className={`rounded-[4px] ${state === k ? "ring-1 ring-accent" : ""}`}><Stat label={String(l)} value={Number(n)} /></Link>
        ))}
      </div>
      <form className="card mb-4 flex flex-wrap items-end gap-3 p-3 text-sm" action="/negocios">
        <label className="flex min-w-48 flex-1 flex-col gap-1"><span className="label">Buscar</span><input name="q" defaultValue={sp.q} placeholder="Nombre del negocio" className="input" /></label>
        <label className="flex flex-col gap-1"><span className="label">Ordenar</span><select name="sort" defaultValue={sp.sort ?? "risk"} className="input">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {state && <input type="hidden" name="state" value={state} />}
        <button className="btn-primary h-9">Aplicar</button>
        <span className="ml-auto self-center text-ink-3">{data.total} negocio(s)</span>
      </form>

      {data.rows.length === 0 ? <Empty>No hay negocios con este filtro.</Empty> : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="border-b border-line bg-surface-2 text-left text-xs text-ink-3">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Negocio</th>
                  <th className="px-4 py-2.5 font-medium">Estado</th>
                  <th className="px-4 py-2.5 text-right font-medium">Reseñas</th>
                  <th className="px-4 py-2.5 text-right font-medium">Valoración</th>
                  <th className="px-4 py-2.5 text-right font-medium">Alertas</th>
                  <th className="px-4 py-2.5 text-right font-medium">Máx. IPR</th>
                  <th className="px-4 py-2.5 text-right font-medium" title="Máximo de reseñas en 24 h">Ráfaga 24 h</th>
                  <th className="px-4 py-2.5 font-medium">Última reseña</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.rows.map((b) => (
                  <tr key={b.business_hash} className={`hover:bg-surface-2/60 ${b.state === "no_disponible" ? "opacity-75" : ""}`}>
                    <td className="px-4 py-2.5"><Link href={`/negocios/${b.business_hash}`} className="font-medium hover:underline">{b.name}</Link><div className="text-xs text-ink-3">{[b.category, b.zone].filter(Boolean).join(" · ")}</div></td>
                    <td className="px-4 py-2.5"><StateBadge state={b.state} days={b.inactive_days} /></td>
                    <td className="mono px-4 py-2.5 text-right">{b.reviews}{b.visible_reviews !== b.reviews && <span className="text-ink-3"> ({b.visible_reviews} vis.)</span>}</td>
                    <td className="mono px-4 py-2.5 text-right">{b.avg_rating !== null ? `${b.avg_rating.toFixed(2)}★` : "—"}</td>
                    <td className="mono px-4 py-2.5 text-right">{b.alerts}</td>
                    <td className="mono px-4 py-2.5 text-right">{b.max_ipr !== null ? <>{b.max_ipr.toFixed(1)}{b.state === "no_disponible" && <div className="text-[10.5px] text-ink-3">op. {(b.max_ipr * 0.5).toFixed(1)}</div>}</> : "—"}</td>
                    <td className={`mono px-4 py-2.5 text-right ${b.burst.count >= 3 ? "text-[var(--lvl-high)]" : ""}`}>{b.burst.count}</td>
                    <td className="px-4 py-2.5 text-xs text-ink-3">{b.last_review ? fmtDate(b.last_review) : "nunca"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={data.page} pages={data.pages} base="/negocios" params={{ q: sp.q, sort: sp.sort, state }} />
        </div>
      )}
    </>
  );
}
