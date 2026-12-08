import Link from "next/link";
import { PlayCircle } from "lucide-react";
import { all, sessionReplay } from "@huequitas/core";
import { Empty, fmtDate, Hash, LevelBadge, PageHeader } from "@/components/ui";

export const metadata = { title: "Replay forense" };

export default async function ReplayIndex({ searchParams }: { searchParams: Promise<{ user?: string }> }) {
  const { user } = await searchParams;
  const valid = user && /^usr_[a-f0-9]{16}$/.test(user) ? user : null;
  const sessions = valid
    ? await all<{ session_id: string }>("SELECT session_id FROM sessions WHERE user_hash=? ORDER BY started_at", valid)
    : await all<{ session_id: string }>("SELECT DISTINCT session_id FROM events WHERE type='review.create'");
  const alertsByReview = new Map((await all<{ review_id: string; case_id: string; priority_level: string; ipr: number }>("SELECT review_id, case_id, priority_level, ipr FROM alerts")).map((a) => [a.review_id, a]));
  const rows = (await Promise.all(sessions.map((s) => sessionReplay(s.session_id)))).filter((r): r is NonNullable<typeof r> => !!r)
    .map((r) => ({ r, alert: r.review ? alertsByReview.get(r.review.review_id) : undefined }))
    .sort((a, b) => b.r.anomaly_count - a.r.anomaly_count || (b.alert?.ipr ?? 0) - (a.alert?.ipr ?? 0));

  return (
    <>
      <PageHeader eyebrow="Investigación · replay forense" title={valid ? "Sesiones de la cuenta" : "Sesiones con publicación de reseñas"}
        description="Cada sesión puede reproducirse paso a paso con sus tiempos reales. Ordenadas por número de anomalías detectadas en el replay." />
      {rows.length === 0 ? <Empty>No hay sesiones.</Empty> : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-[12.5px]">
              <thead className="border-b border-line bg-surface-2 text-left"><tr className="label">
                <th className="px-3 py-2 font-semibold">Sesión</th><th className="px-3 py-2 font-semibold">Cuenta</th><th className="px-3 py-2 font-semibold">Inicio</th>
                <th className="px-3 py-2 text-right font-semibold">Pasos</th><th className="px-3 py-2 text-right font-semibold">Duración</th><th className="px-3 py-2 text-right font-semibold">Anomalías</th>
                <th className="px-3 py-2 font-semibold">Dictamen del replay</th><th className="px-3 py-2 font-semibold">Caso</th><th className="px-3 py-2" />
              </tr></thead>
              <tbody className="divide-y divide-line">
                {rows.slice(0, 200).map(({ r, alert }) => (
                  <tr key={r.session_id} className="hover:bg-surface-2">
                    <td className="px-3 py-2"><Hash value={r.session_id} n={14} /></td>
                    <td className="px-3 py-2"><Link className="hover:text-accent" href={`/usuarios/${r.user_hash}`}><Hash value={r.user_hash} n={14} /></Link></td>
                    <td className="mono px-3 py-2 text-ink-2">{fmtDate(r.started_at, true)}</td>
                    <td className="mono px-3 py-2 text-right">{r.steps.length}</td>
                    <td className="mono px-3 py-2 text-right">{Math.round(r.duration_ms / 1000)} s</td>
                    <td className="mono px-3 py-2 text-right" style={{ color: r.anomaly_count ? "var(--lvl-high)" : undefined }}>{r.anomaly_count}</td>
                    <td className="max-w-xs truncate px-3 py-2 text-ink-2">{r.verdict[0]}</td>
                    <td className="px-3 py-2">{alert ? <Link href={`/alertas/${alert.case_id}`}><LevelBadge level={alert.priority_level} ipr={alert.ipr} /></Link> : <span className="text-ink-3">—</span>}</td>
                    <td className="px-3 py-2"><Link href={`/replay/${r.session_id}`} className="btn-ghost py-1 text-[12px]"><PlayCircle className="size-3.5" />Reproducir</Link></td>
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
