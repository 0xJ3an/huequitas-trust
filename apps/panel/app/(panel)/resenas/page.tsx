import Link from "next/link";
import { listReviews, reviewTotals, activeEnforcementFor, reviewStages } from "@huequitas/core";
import { FlowStage } from "@/components/flow-timeline";
import { Empty, fmtDate, Hash, LevelBadge, PageHeader, Stat, STATUS_TEXT } from "@/components/ui";
import { OpPriority, Pager, ReviewStatus, StateBadge } from "@/components/entity-ui";

export const metadata = { title: "Reseñas" };
export const dynamic = "force-dynamic";

type SP = { q?: string; level?: string; status?: string; visibility?: string; business?: string; user?: string; page?: string };

const LEVELS = [["", "Todos"], ["critical", "Crítica"], ["high", "Alta"], ["medium", "Media"], ["low", "Baja"], ["none", "Sin prioridad"], ["unanalyzed", "Sin analizar"]];
const STATUSES = [["", "Todos"], ["active", "Publicadas"], ["edited", "Editadas"], ["deleted", "Eliminadas / ocultas"]];
const VIS = [["", "Todas"], ["visible", "Visibles al público"], ["hidden_business", "Negocio no disponible"]];

export default async function ReviewsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = Number(sp.page) || 1;
  const [data, totals] = await Promise.all([
    listReviews({ q: sp.q?.trim() || undefined, level: sp.level || undefined, status: sp.status || undefined, visibility: sp.visibility || undefined, business: sp.business, user: sp.user, page, size: 50 }),
    reviewTotals(),
  ]);
  const acts = await activeEnforcementFor(data.rows.map((r) => r.review_id)).catch(() => []);
  const stages = await reviewStages(data.rows.map((r) => r.review_id));
  const enf = data.rows.map((r) => acts.filter((a) => a.target_pseudonym === r.review_id));
  const params = { q: sp.q, level: sp.level, status: sp.status, visibility: sp.visibility, business: sp.business, user: sp.user };

  return (
    <>
      <PageHeader title="Reseñas" description={<>Todas las reseñas registradas desde Huequitas.com con su análisis. El <b>IPR</b> (Ec. 26) no se altera; la <b>prioridad operativa</b> se reduce ×0,5 cuando el negocio ya no está disponible, porque la reseña dejó de ser visible al público.</>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Reseñas" value={totals.total} />
        <Stat label="Analizadas" value={totals.analyzed} />
        <Stat label="Eliminadas / ocultas" value={totals.by_status.deleted ?? 0} />
        <Stat label="En negocios no disponibles" value={totals.on_unavailable_business} hint="no visibles al público" />
      </div>

      <form className="card mb-4 flex flex-wrap items-end gap-3 p-3 text-sm" action="/resenas">
        <label className="flex min-w-48 flex-1 flex-col gap-1"><span className="label">Buscar</span><input name="q" defaultValue={sp.q} placeholder="Texto o negocio" className="input" /></label>
        <label className="flex flex-col gap-1"><span className="label">Nivel</span><select name="level" defaultValue={sp.level ?? ""} className="input">{LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="flex flex-col gap-1"><span className="label">Estado</span><select name="status" defaultValue={sp.status ?? ""} className="input">{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="flex flex-col gap-1"><span className="label">Visibilidad</span><select name="visibility" defaultValue={sp.visibility ?? ""} className="input">{VIS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {sp.business && <input type="hidden" name="business" value={sp.business} />}
        {sp.user && <input type="hidden" name="user" value={sp.user} />}
        <button className="btn-primary h-9">Filtrar</button>
        <Link href="/resenas" className="btn-ghost h-9">Limpiar</Link>
        <span className="ml-auto self-center text-ink-3">{data.total} resultado(s)</span>
      </form>
      {(sp.business || sp.user) && <p className="mb-3 text-xs text-ink-3">Filtrado por {sp.business ? <>negocio <Hash value={sp.business} n={14} /></> : <>usuario <Hash value={sp.user} n={14} /></>}</p>}

      {data.rows.length === 0 ? <Empty>No hay reseñas con este filtro.</Empty> : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="border-b border-line bg-surface-2 text-left text-xs text-ink-3">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Reseña</th>
                  <th className="px-4 py-2.5 font-medium">Negocio</th>
                  <th className="px-4 py-2.5 font-medium">Usuario</th>
                  <th className="px-4 py-2.5 font-medium">Nivel</th>
                  <th className="px-4 py-2.5 font-medium">Prioridad op.</th>
                  <th className="px-4 py-2.5 font-medium">Estado</th>
                  <th className="px-4 py-2.5 font-medium">Etapa del flujo</th>
                  <th className="px-4 py-2.5 font-medium">Caso / moderación</th>
                  <th className="px-4 py-2.5 font-medium">Fecha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.rows.map((r, i) => (
                  <tr key={r.review_id} className={`hover:bg-surface-2/60 ${r.business_active === 0 || r.status === "deleted" ? "opacity-75" : ""}`}>
                    <td className="max-w-xs px-4 py-2.5">
                      <div className="text-xs"><span className="font-medium">{r.rating}★</span> <Link href={`/resenas/${encodeURIComponent(r.review_id)}`} className="mono text-ink-3 hover:text-accent hover:underline">{r.review_id.slice(0, 18)}</Link>{r.version > 1 && <span className="text-ink-3"> · v{r.version}</span>}</div>
                      <p className="line-clamp-2 text-xs text-ink-2">{r.text}</p>
                    </td>
                    <td className="px-4 py-2.5">
                      <Link href={`/negocios/${r.business_hash}`} className="text-xs font-medium hover:underline">{r.business}</Link>
                      {r.business_active === 0 && <div className="mt-0.5"><StateBadge state="no_disponible" /></div>}
                    </td>
                    <td className="px-4 py-2.5"><Link href={`/usuarios/${r.user_hash}`} className="hover:underline"><Hash value={r.user_hash} n={12} /></Link></td>
                    <td className="px-4 py-2.5">{r.level ? <LevelBadge level={r.level} ipr={r.ipr ?? undefined} /> : <span className="text-xs text-ink-3">—</span>}</td>
                    <td className="px-4 py-2.5"><OpPriority ipr={r.ipr} op={r.op_priority} /></td>
                    <td className="px-4 py-2.5"><ReviewStatus status={r.status} businessActive={r.business_active} /></td>
                    <td className="px-4 py-2.5"><Link href={`/resenas/${encodeURIComponent(r.review_id)}`} className="block hover:opacity-80">{stages.get(r.review_id) ? <FlowStage {...stages.get(r.review_id)!} /> : "—"}</Link></td>
                    <td className="px-4 py-2.5 text-xs">
                      {r.case_id ? <Link href={`/alertas/${r.case_id}`} className="mono text-accent hover:underline">{r.case_id}</Link> : <span className="text-ink-3">—</span>}
                      {r.alert_status && <div className="text-ink-3">{STATUS_TEXT[r.alert_status] ?? r.alert_status}</div>}
                      {enf[i].map((e) => <div key={e.action_id} className="text-[var(--lvl-high)]">{e.action_type === "review.hide" ? "Ocultación" : e.action_type === "review.quarantine" ? "Cuarentena" : e.action_type} · {e.status === "applied" ? "aplicada" : e.status === "simulated" ? "simulada" : "pendiente"}</div>)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-3">{fmtDate(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={data.page} pages={data.pages} base="/resenas" params={params} />
        </div>
      )}
    </>
  );
}
