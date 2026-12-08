import { notFound } from "next/navigation";
import { userReport, type UserProfile } from "@huequitas/core";
import { requireSession } from "@/lib/auth";
import { ReportShell, RSection, type ReportHeader } from "@/components/report-shell";
import { fmtDate, LevelBadge, ScoreBar } from "@/components/ui";
import { ACTION_TEXT } from "@/lib/labels";
import { all } from "@huequitas/core";

export const metadata = { title: "Informe de usuario" };

export default async function UserReportPage({ params }: { params: Promise<{ userHash: string }> }) {
  const s = await requireSession();
  const { userHash } = await params;
  if (!/^usr_[a-f0-9]{16}$/.test(userHash)) notFound();
  const report = await userReport(userHash, s.user, "Consulta de informe de usuario en el panel");
  if (!report) notFound();
  const p = report.body.profile as UserProfile;
  const timeline = await all<{ seq: number; ts: string; type: string; business: string | null; hash: string }>(
    "SELECT e.seq,e.ts,e.type,b.name business,e.hash FROM events e LEFT JOIN businesses b ON b.business_hash=e.business_hash WHERE e.user_hash=? ORDER BY e.ts, e.seq LIMIT 400", userHash);

  return (
    <ReportShell back={`/usuarios/${userHash}`} title="Informe de riesgo de usuario" header={report.header as ReportHeader} hash={report.integrity.content_hash}
      subtitle={<>Usuario seudonimizado <span className="mono">{p.user_hash}</span> · perfil <span className="mono">{p.profile_version}</span></>}>
      <RSection title="1. Índice de Riesgo de Usuario">
        <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
          <div><div className="text-5xl font-semibold tnum">{p.risk.iru.toFixed(1)}</div><div className="mt-2"><LevelBadge level={p.risk.level} size="md" /></div></div>
          <div className="space-y-2 text-sm">
            <ScoreBar value={p.risk.iru} />
            <p className="text-ink-2">{p.risk.formula} = 0,5·{p.risk.max_ipr} + 0,3·{p.risk.mean_ipr} + 0,2·{p.risk.anomaly}</p>
            <p className="text-ink-2">Reseñas analizadas: {p.risk.analyzed_reviews}. Registro: {fmtDate(p.registered_at, true)}. Actividad: {fmtDate(p.first_seen, true)} → {fmtDate(p.last_seen, true)}.</p>
          </div>
        </div>
      </RSection>

      <RSection title="2. Anomalía conductual">
        {p.anomaly.factors.length ? (
          <table className="w-full text-sm"><tbody className="divide-y divide-line">{p.anomaly.factors.map((f) => <tr key={f.factor}><td className="py-1.5 font-medium">{f.factor}</td><td className="text-ink-2">{f.detail}</td><td className="mono text-right">+{f.points}</td></tr>)}</tbody></table>
        ) : <p className="text-sm text-ink-3">Sin factores de anomalía.</p>}
      </RSection>

      <RSection title="3. Patrón de movimientos reproducible">
        <p className="mb-2 text-sm text-ink-2">Entropía de navegación {p.navigation_entropy} · burstiness {p.burstiness} · mediana entre eventos {p.median_gap_s ?? "—"} s · hash del perfil <span className="mono text-xs">{p.profile_hash}</span>.</p>
        <table className="w-full text-xs"><thead className="text-left text-ink-3"><tr><th className="py-1">Desde</th><th>Hacia</th><th className="text-right">n</th><th className="text-right">P</th></tr></thead>
          <tbody className="divide-y divide-line">{p.transitions.map((t, i) => <tr key={i}><td className="py-1">{t.from}</td><td>{t.to}</td><td className="mono text-right">{t.count}</td><td className="mono text-right">{t.probability}</td></tr>)}</tbody></table>
      </RSection>

      <RSection title="4. Reseñas y prioridad">
        <table className="w-full text-xs"><thead className="text-left text-ink-3"><tr><th className="py-1">Fecha</th><th>Negocio</th><th>★</th><th>Estado</th><th className="text-right">IPR</th><th>Caso</th></tr></thead>
          <tbody className="divide-y divide-line">{p.reviews.map((r) => <tr key={r.review_id}><td className="mono py-1">{fmtDate(r.created_at, true)}</td><td>{r.business}</td><td>{r.rating}</td><td>{r.status}</td><td className="mono text-right">{r.ipr?.toFixed(1) ?? "—"}</td><td className="mono">{r.case_id ?? "—"}</td></tr>)}</tbody></table>
      </RSection>

      <RSection title="5. Dispositivos y redes (seudonimizados)">
        <p className="text-sm text-ink-2">Dispositivos: <span className="mono text-xs">{p.devices.join(", ") || "—"}</span></p>
        <p className="text-sm text-ink-2">Redes (/24): <span className="mono text-xs">{p.networks.join(", ") || "—"}</span></p>
        <p className="text-sm text-ink-2">Cuentas que comparten dispositivo: {p.shared_device_accounts} · red: {p.shared_network_accounts}</p>
      </RSection>

      <RSection title={`6. Línea de tiempo con marca temporal (${timeline.length} eventos)`}>
        <table className="w-full text-xs"><thead className="text-left text-ink-3"><tr><th className="py-1">seq</th><th>Marca temporal (UTC−5)</th><th>Evento</th><th>Negocio</th><th>hash</th></tr></thead>
          <tbody className="divide-y divide-line">{timeline.map((e) => <tr key={e.seq}><td className="mono py-1 text-ink-3">{e.seq}</td><td className="mono">{fmtDate(e.ts, true)}</td><td>{ACTION_TEXT[e.type] ?? e.type}</td><td>{e.business ?? "—"}</td><td className="mono text-ink-3">{e.hash.slice(0, 16)}</td></tr>)}</tbody></table>
      </RSection>
    </ReportShell>
  );
}
