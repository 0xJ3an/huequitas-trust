import Link from "next/link";
import { driftReport, evidenceOverview, falsePositiveReport, FEATURES, monitoringHistory, telemetryOverview } from "@huequitas/core";
import { fmtDate, PageHeader, Section, Stat } from "@/components/ui";
import { DistBars, DriftBadge, EvidenceGrade, fx } from "@/components/model-ui";
import { getSession } from "@/lib/auth";
import { snapshotAction } from "./actions";

export const metadata = { title: "Deriva y falsos positivos" };
export const dynamic = "force-dynamic";

const WINDOWS = [7, 30, 90, 365];

function GroupTable({ title, rows }: { title: string; rows: { group: string; decided: number; fp: number; fp_rate: number }[] }) {
  return (
    <div>
      <div className="label mb-1">{title}</div>
      {rows.length === 0 ? <p className="text-xs text-ink-3">Sin decisiones humanas aún.</p> : (
        <table className="w-full text-xs">
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.group}><td className="py-1 pr-2">{r.group}</td><td className="mono py-1 text-right">{r.fp}/{r.decided}</td>
                <td className="w-24 py-1 pl-2"><div className="h-1.5 rounded bg-surface-3"><div className="h-1.5 rounded" style={{ width: `${r.fp_rate * 100}%`, background: "var(--lvl-high)" }} /></div></td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default async function MonitoringPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const sp = await searchParams;
  const w = WINDOWS.includes(Number(sp.w)) ? Number(sp.w) : 30;
  const [drift, fp, ev, hist, s, tel] = await Promise.all([driftReport(w), falsePositiveReport(), evidenceOverview(), monitoringHistory(30), getSession(), telemetryOverview()]);
  return (
    <>
      <PageHeader eyebrow={`Modelo activo ${drift.model_version} · mejora continua`} title="Deriva del modelo y falsos positivos"
        description={<>PSI entre la distribución de entrenamiento y los análisis recientes (&lt; 0,10 estable · 0,10–0,25 moderada · ≥ 0,25 significativa: reentrenar o recalibrar). Los falsos positivos son casos alertados que la revisión humana declaró legítimos. <Link href="/modelo/validacion" className="text-accent hover:underline">Validación del modelo →</Link></>}
        actions={<>
          <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-xs">
            {WINDOWS.map((d) => <Link key={d} href={`/modelo/monitoreo?w=${d}`} className={`rounded-md px-2.5 py-1 ${d === w ? "bg-surface-2 font-medium" : "text-ink-2"}`}>{d} d</Link>)}
          </div>
          {s?.role === "admin" && <form action={snapshotAction}><button className="btn-ghost">Guardar instantánea</button></form>}
        </>} />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Estado de deriva" value={<DriftBadge status={drift.status} />} hint={`PSI máx. ${fx(drift.max_psi)}`} />
        <Stat label="Análisis en ventana" value={drift.n} hint={`referencia: ${drift.reference_n}`} />
        <Stat label="Falsos positivos (humano)" value={fp.human.fp_rate === null ? "—" : `${Math.round(fp.human.fp_rate * 100)} %`} hint={`${fp.human.false_positives} de ${fp.human.decided} decididos`} />
        <Stat label="FP en referencia controlada" value={fp.labeled.fp_rate_at_60 === null ? "—" : `${(fp.labeled.fp_rate_at_60 * 100).toFixed(1)} %`} hint={`${fp.labeled.false_positives_at_60} de ${fp.labeled.negatives} negativos con IPR ≥ 60`} />
        <Stat label="Evidencia A/B/C/D" value={`${ev.by_grade.A}/${ev.by_grade.B}/${ev.by_grade.C}/${ev.by_grade.D}`} hint={`cobertura media ${Math.round(ev.mean_coverage * 100)} %`} />
      </div>
      {drift.warnings.length > 0 && <div className="card mb-4 space-y-1 border-[var(--lvl-high)] p-3 text-xs">{drift.warnings.map((x) => <p key={x}>⚠ {x}</p>)}</div>}

      <Section title={`Deriva por señal (últimos ${w} días)`} description="Barras rellenas: distribución actual · contorno: distribución de entrenamiento" className="mb-4" flush>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-xs">
            <thead className="border-b border-line text-left text-ink-3"><tr>{["Señal", "PSI", "Estado", "Distribución (0 → 1)", "Faltantes (ref → actual)"].map((h) => <th key={h} className="px-3 py-1.5 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {drift.features.map((f, j) => (
                <tr key={f.key}>
                  <td className="px-3 py-2"><span className="mono">x{j + 1}</span> {FEATURES[j].label}</td>
                  <td className="mono px-3 py-2">{fx(f.psi)}</td>
                  <td className="px-3 py-2"><DriftBadge status={f.status} /></td>
                  <td className="w-64 px-3 py-2"><DistBars reference={f.reference} current={f.current} height={28} /></td>
                  <td className={`mono px-3 py-2 ${Math.abs(f.missing_delta) >= 0.2 ? "text-[var(--lvl-high)]" : ""}`}>{Math.round(f.missing_rate_ref * 100)} % → {Math.round(f.missing_rate * 100)} %</td>
                </tr>
              ))}
              {drift.ipr && (
                <tr className="bg-surface-2/60">
                  <td className="px-3 py-2 font-medium">Predicción (pᵢ del modelo activo)</td><td className="mono px-3 py-2">{fx(drift.ipr.psi)}</td>
                  <td className="px-3 py-2"><DriftBadge status={drift.ipr.status} /></td><td className="px-3 py-2"><DistBars reference={drift.ipr.reference} current={drift.ipr.current} height={28} /></td><td />
                </tr>
              )}
              {!drift.features.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-ink-3">{drift.status === "sin referencia" ? "El modelo activo no guarda distribución de referencia." : "Sin análisis en la ventana."}</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Section title="Distribución de falsos positivos (revisión humana)" description="Casos alertados declarados «legítimos» / casos decididos">
          <div className="grid gap-4 sm:grid-cols-2">
            <GroupTable title="Por nivel" rows={fp.human.by_level} />
            <GroupTable title="Por señal dominante" rows={fp.human.by_signal} />
            <GroupTable title="Por versión del modelo" rows={fp.human.by_model} />
            <GroupTable title="Por fuente de datos" rows={fp.human.by_source} />
            <GroupTable title="Por semana" rows={fp.human.by_week} />
            <GroupTable title="Por negocio (top 10)" rows={fp.human.by_business} />
          </div>
        </Section>
        <Section title="Referencia controlada (etiquetas)" description="Negativos etiquetados: IPR del último análisis">
          <div className="space-y-1.5">
            {fp.labeled.negatives_ipr_histogram.map((b) => (
              <div key={b.bin} className="grid grid-cols-[64px_1fr_40px] items-center gap-2 text-xs">
                <span className="mono text-ink-3">{b.bin}</span>
                <div className="h-2 rounded bg-surface-3"><div className="h-2 rounded" style={{ width: `${(b.n / Math.max(1, fp.labeled.negatives)) * 100}%`, background: Number(b.bin.split("–")[0]) >= 60 ? "var(--lvl-high)" : "var(--accent)" }} /></div>
                <span className="mono text-right">{b.n}</span>
              </div>
            ))}
          </div>
          {fp.labeled.by_scenario.length > 0 && <p className="mt-3 text-xs text-ink-2">Falsos positivos por escenario: {fp.labeled.by_scenario.map((x) => `${x.group.replaceAll("_", " ")} (${x.n})`).join(", ")}</p>}
          <div className="mt-4 border-t border-line pt-3">
            <div className="label mb-1">Calidad de la evidencia</div>
            <div className="flex flex-wrap gap-2">{(["A", "B", "C", "D"] as const).map((g) => <span key={g} className="flex items-center gap-1 text-xs"><EvidenceGrade grade={g} compact /> {ev.by_grade[g]}</span>)}</div>
            <p className="mt-2 text-xs text-ink-3">Ancho medio del intervalo del IPR por faltantes: {fx(ev.mean_interval_width, 1)} puntos · señal más faltante: {Object.entries(ev.missing_rate).sort((a, b) => b[1] - a[1])[0]?.[0]} ({Math.round((Object.entries(ev.missing_rate).sort((a, b) => b[1] - a[1])[0]?.[1] ?? 0) * 100)} %)</p>
          </div>
        </Section>
      </div>

      <Section title="Cobertura de telemetría" description="Proporción de reseñas cuyas señales conductuales se pueden interpretar; «sin datos» no se cuenta como anomalía" className="mb-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            {(["completa", "parcial", "minima", "ausente"] as const).map((k) => (
              <div key={k} className="grid grid-cols-[72px_1fr_40px] items-center gap-2 text-xs">
                <span className="text-ink-2">{k}</span>
                <div className="h-2 rounded bg-surface-3"><div className="h-2 rounded" style={{ width: `${(tel.levels[k] / Math.max(1, tel.n)) * 100}%`, background: k === "completa" ? "var(--good)" : k === "parcial" ? "var(--lvl-medium)" : "var(--lvl-high)" }} /></div>
                <span className="mono text-right">{tel.levels[k]}</span>
              </div>
            ))}
            <p className="pt-1 text-[11px] text-ink-3">{tel.readings_without_data} lectura(s) de señales quedaron «sin datos» en vez de anómalas.</p>
          </div>
          <table className="w-full text-xs">
            <thead className="text-left text-ink-3"><tr><th className="py-1 font-medium">Origen</th><th className="py-1 font-medium">Reseñas</th><th className="py-1 font-medium">Cobertura media</th></tr></thead>
            <tbody className="divide-y divide-line">{tel.origins.map((o) => <tr key={o.origin}><td className="py-1">{o.origin}</td><td className="mono py-1">{o.n}</td><td className="mono py-1">{Math.round(o.mean_coverage * 100)} %</td></tr>)}</tbody>
          </table>
        </div>
      </Section>

      <Section title="Historial de instantáneas" description="Una por día (planificador) o manual" flush>
        <table className="w-full text-xs">
          <thead className="border-b border-line text-left text-ink-3"><tr>{["Fecha", "Modelo", "n", "PSI máx.", "Estado", "FP humano"].map((h) => <th key={h} className="px-3 py-1.5 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {hist.map((h) => {
              const r = h.report as { fp?: { human?: { decided: number; fp: number } } };
              return <tr key={h.snapshot_id}><td className="px-3 py-1.5">{fmtDate(h.created_at)}</td><td className="mono px-3 py-1.5">{h.model_version}</td><td className="mono px-3 py-1.5">{h.n}</td><td className="mono px-3 py-1.5">{fx(h.max_psi)}</td><td className="px-3 py-1.5"><DriftBadge status={h.status} /></td><td className="mono px-3 py-1.5">{r.fp?.human ? `${r.fp.human.fp}/${r.fp.human.decided}` : "—"}</td></tr>;
            })}
            {!hist.length && <tr><td colSpan={6} className="px-3 py-4 text-center text-ink-3">Sin instantáneas todavía (el planificador guarda una al día).</td></tr>}
          </tbody>
        </table>
      </Section>
    </>
  );
}
