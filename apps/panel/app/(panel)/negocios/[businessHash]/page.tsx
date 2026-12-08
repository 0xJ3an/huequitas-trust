import Link from "next/link";
import { notFound } from "next/navigation";
import { businessDetail, listReviews, VISIBILITY_FACTOR } from "@huequitas/core";
import { fmtDate, Hash, LevelBadge, PageHeader, Section, Stat } from "@/components/ui";
import { OpPriority, Pager, ReviewStatus, StateBadge } from "@/components/entity-ui";

export const metadata = { title: "Negocio" };
export const dynamic = "force-dynamic";

export default async function BusinessPage({ params, searchParams }: { params: Promise<{ businessHash: string }>; searchParams: Promise<{ page?: string }> }) {
  const { businessHash } = await params;
  const sp = await searchParams;
  const b = await businessDetail(decodeURIComponent(businessHash));
  if (!b) notFound();
  const reviews = await listReviews({ business: b.business_hash, page: Number(sp.page) || 1, size: 25 });
  const totalRated = Object.values(b.ratings).reduce((a, n) => a + n, 0);

  return (
    <>
      <PageHeader eyebrow="Entidad · negocio" title={b.name}
        description={<><Hash value={b.business_hash} n={20} /> · {[b.category, b.zone].filter(Boolean).join(" · ")}</>}
        actions={<><StateBadge state={b.state} days={b.inactive_days} /><Link href={`/resenas?business=${b.business_hash}`} className="btn-ghost">Ver en Reseñas</Link></>} />

      {b.state === "no_disponible" && (
        <div className="card mb-4 border-[var(--lvl-high)] p-3 text-sm">
          <b>Negocio no disponible en Huequitas.com.</b> Sus reseñas ya no son visibles al público, así que la prioridad operativa de sus casos se multiplica por {String(VISIBILITY_FACTOR).replace(".", ",")}. El IPR del modelo y la evidencia se conservan sin cambios.
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Reseñas" value={b.reviews} hint={`${b.visible_reviews} publicadas`} />
        <Stat label="Valoración media" value={b.avg_rating !== null ? `${b.avg_rating.toFixed(2)}★` : "—"} />
        <Stat label="Alertas" value={b.alerts} />
        <Stat label="Máx. IPR" value={b.max_ipr !== null ? b.max_ipr.toFixed(1) : "—"} hint={b.max_ipr !== null && b.state === "no_disponible" ? `operativa ${(b.max_ipr * VISIBILITY_FACTOR).toFixed(1)}` : undefined} />
        <Stat label="Última reseña" value={b.last_review ? fmtDate(b.last_review) : "nunca"} hint={b.inactive_days !== null ? `hace ${b.inactive_days} d` : undefined} />
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Section title="Distribución de valoraciones" description="Reseñas publicadas">
          <div className="space-y-1.5 p-4">
            {[5, 4, 3, 2, 1].map((s) => {
              const n = b.ratings[s] ?? 0;
              return (
                <div key={s} className="flex items-center gap-3 text-xs">
                  <span className="mono w-6">{s}★</span>
                  <div className="h-2 flex-1 rounded bg-surface-3"><div className="h-2 rounded bg-accent" style={{ width: `${totalRated ? (n / totalRated) * 100 : 0}%` }} /></div>
                  <span className="mono w-8 text-right">{n}</span>
                </div>
              );
            })}
          </div>
        </Section>
        <Section title="Ráfagas detectadas" description="Ventanas de 24 h con 3 o más reseñas (cf. x₇)">
          {b.bursts.length === 0 ? <p className="p-4 text-sm text-ink-3">Sin ráfagas. Máximo en 24 h: {b.burst.count}.</p> : (
            <ul className="divide-y divide-line text-sm">
              {b.bursts.map((x) => <li key={x.start} className="flex justify-between px-4 py-2"><span>{fmtDate(x.start)} → {fmtDate(x.end)}</span><span className="mono text-[var(--lvl-high)]">{x.count} reseñas</span></li>)}
            </ul>
          )}
        </Section>
      </div>

      <Section title="Reseñas del negocio" flush>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-line bg-surface-2 text-left text-xs text-ink-3">
              <tr><th className="px-4 py-2.5 font-medium">Reseña</th><th className="px-4 py-2.5 font-medium">Usuario</th><th className="px-4 py-2.5 font-medium">Nivel</th><th className="px-4 py-2.5 font-medium">Prioridad op.</th><th className="px-4 py-2.5 font-medium">Estado</th><th className="px-4 py-2.5 font-medium">Caso</th><th className="px-4 py-2.5 font-medium">Fecha</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {reviews.rows.map((r) => (
                <tr key={r.review_id} className="hover:bg-surface-2/60">
                  <td className="max-w-xs px-4 py-2.5"><span className="text-xs font-medium">{r.rating}★</span><p className="line-clamp-2 text-xs text-ink-2">{r.text}</p></td>
                  <td className="px-4 py-2.5"><Link href={`/usuarios/${r.user_hash}`} className="hover:underline"><Hash value={r.user_hash} n={12} /></Link></td>
                  <td className="px-4 py-2.5">{r.level ? <LevelBadge level={r.level} ipr={r.ipr ?? undefined} /> : <span className="text-xs text-ink-3">—</span>}</td>
                  <td className="px-4 py-2.5"><OpPriority ipr={r.ipr} op={r.op_priority} /></td>
                  <td className="px-4 py-2.5"><ReviewStatus status={r.status} businessActive={r.business_active} /></td>
                  <td className="px-4 py-2.5 text-xs">{r.case_id ? <Link href={`/alertas/${r.case_id}`} className="mono text-accent hover:underline">{r.case_id}</Link> : "—"}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-3">{fmtDate(r.created_at)}</td>
                </tr>
              ))}
              {reviews.rows.length === 0 && <tr><td colSpan={7} className="px-4 py-6 text-center text-sm text-ink-3">Este negocio aún no tiene reseñas.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager page={reviews.page} pages={reviews.pages} base={`/negocios/${b.business_hash}`} params={{}} />
      </Section>
    </>
  );
}
