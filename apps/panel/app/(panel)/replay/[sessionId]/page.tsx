import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, CheckCircle2, Copy } from "lucide-react";
import { get, recordCustody, sessionReplay } from "@huequitas/core";
import { requireSession } from "@/lib/auth";
import { ReplayPlayer } from "@/components/replay-player";
import { fmtDate, Hash, PageHeader, Section, Stat } from "@/components/ui";

export const metadata = { title: "Replay forense" };

export default async function ReplayPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const s = await requireSession();
  const { sessionId } = await params;
  if (!/^ses_[a-f0-9]{16}$/.test(sessionId)) notFound();
  const r = await sessionReplay(sessionId);
  if (!r) notFound();
  await recordCustody(null, r.user_hash, s.user, "replay_sesion", "Reproducción forense de la sesión", { session_id: sessionId, replay_hash: r.replay_hash });
  const alert = r.review ? await get<{ case_id: string }>("SELECT case_id FROM alerts WHERE review_id=?", r.review.review_id) : undefined;
  const suspicious = r.verdict[0] && !r.verdict[0].startsWith("La secuencia es compatible");

  return (
    <>
      <PageHeader
        eyebrow="Investigación · replay forense"
        title={`Sesión ${sessionId}`}
        description={<>Reconstrucción determinista desde la cadena de eventos: cada paso conserva su seq y hash. Mismo registro ⇒ mismo replay (hash <Hash value={r.replay_hash} n={20} />).</>}
        actions={<>
          {r.user_hash && <Link className="btn-ghost" href={`/usuarios/${r.user_hash}#replicas`}><Copy className="size-4" />Réplicas del patrón</Link>}
          {r.user_hash && <Link className="btn-ghost" href={`/grafo?user=${r.user_hash}`}>Grafo</Link>}
          {alert && <Link className="btn-primary" href={`/alertas/${alert.case_id}`}>Caso {alert.case_id}</Link>}
        </>}
      />
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Cuenta" value={<Link href={`/usuarios/${r.user_hash}`} className="text-[15px] hover:text-accent">{r.user_hash?.slice(0, 14)}</Link>} hint={r.account_age_at_start_h !== null ? `antigüedad al iniciar ${r.account_age_at_start_h < 1 ? Math.round(r.account_age_at_start_h * 60) + " min" : r.account_age_at_start_h.toFixed(1) + " h"}` : undefined} />
        <Stat label="Inicio" value={<span className="text-[15px]">{fmtDate(r.started_at, true)}</span>} hint="hora de Ecuador" />
        <Stat label="Duración" value={`${Math.round(r.duration_ms / 1000)} s`} hint={`${r.steps.length} pasos`} />
        <Stat label="Anomalías" value={<span style={{ color: r.anomaly_count ? "var(--lvl-high)" : undefined }}>{r.anomaly_count}</span>} hint="marcadas en la línea de tiempo" />
        <Stat label="Composición" value={r.review ? (r.review.pasted ? "Pegado" : (r.review.chars_per_s ?? 0) > 15 || (r.review.keystrokes !== null && r.review.keystrokes < r.review.text.length * 0.3) ? "Inyectado" : "Tecleado") : "—"} hint={r.review ? `${r.review.chars_per_s ?? "n/d"} car/s · ${r.review.keystrokes ?? "n/d"} pulsaciones` : "sin reseña"} />
        <Stat label="Dispositivo / red" value={<span className="text-[13px]"><Hash value={r.device_hash} n={10} /></span>} hint={<><Hash value={r.net_hash} n={10} /> · {r.ua_family}</>} />
      </div>
      <Section className="mb-3" title="Dictamen del replay" actions={suspicious ? <AlertTriangle className="size-4" style={{ color: "var(--lvl-high)" }} /> : <CheckCircle2 className="size-4" style={{ color: "var(--good)" }} />}>
        <ul className="space-y-1 text-[13px]">{r.verdict.map((v) => <li key={v}>· {v}</li>)}</ul>
      </Section>
      <ReplayPlayer steps={r.steps} review={r.review} duration={r.duration_ms} />
    </>
  );
}
