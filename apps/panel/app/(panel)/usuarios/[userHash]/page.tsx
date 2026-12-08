import Link from "next/link";
import { notFound } from "next/navigation";
import { Copy, FileText, Fingerprint, Laptop, Network, PlayCircle, Share2, Store } from "lucide-react";
import { buildUserProfile, findBehavioralReplicas, recordCustody, userConsistency, userStates, userFlow } from "@huequitas/core";
import { ConsistencyPanel } from "@/components/case-controls";
import { ReplicaSignature } from "@/components/replica-signature";
import { requireSession } from "@/lib/auth";
import { HourStrip } from "@/components/charts";
import { StateBadge } from "@/components/entity-ui";
import { FlowTimeline } from "@/components/flow-timeline";
import { fmtDate, Hash, LevelBadge, PageHeader, ScoreBar, Section, Stat } from "@/components/ui";
import { EvidenceGrade } from "@/components/model-ui";

export const metadata = { title: "Perfil de usuario" };

const DOW = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export default async function UserPage({ params }: { params: Promise<{ userHash: string }> }) {
  const session = await requireSession();
  const { userHash } = await params;
  if (!/^usr_[a-f0-9]{16}$/.test(userHash)) notFound();
  const p = await buildUserProfile(userHash);
  const cons = await userConsistency(userHash);
  if (!p) notFound();
  await recordCustody(null, userHash, session.user, "consulta_perfil", "Revisión del perfil conductual");

  // Matriz de transición (cadena de Markov)
  const states = [...new Set(p.transitions.flatMap((t) => [t.from, t.to]))];
  const order = ["INICIO", "Registro", "Login", "Búsqueda", "Página", "Ver negocio", "Abrir formulario", "Publicar reseña", "Editar reseña", "Eliminar reseña", "Logout", "FIN"];
  states.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const prob = (f: string, t: string) => p.transitions.find((x) => x.from === f && x.to === t)?.probability ?? 0;
  const maxW = Math.max(...p.weekday, 1);
  const rep = await findBehavioralReplicas(userHash, 12, 0.6);
  const st = (await userStates([userHash])).get(userHash);
  const uf = await userFlow(userHash);

  return (
    <>
      <PageHeader
        eyebrow="Entidad · cuenta seudonimizada"
        title="Perfil conductual"
        description={<><Hash value={p.user_hash} n={24} /> · registrado {fmtDate(p.registered_at)} · <span className="mono">{p.profile_version}</span> · hash de perfil <Hash value={p.profile_hash} n={16} /></>}
        actions={<>
          {st && <span className="flex flex-col items-end gap-0.5"><StateBadge state={st.state} days={st.inactive_days} /><span className="text-[10.5px] text-ink-3">última actividad {fmtDate(st.last_activity)}{st.state === "suspendido" && st.banned_until ? ` · hasta ${fmtDate(st.banned_until)}` : ""}</span></span>}
          <Link href={`/resenas?user=${p.user_hash}`} className="btn-ghost">Reseñas</Link>
          <Link href={`/replay?user=${p.user_hash}`} className="btn-ghost"><PlayCircle className="size-4" />Replay de sesiones</Link>
          <Link href={`/grafo?user=${p.user_hash}`} className="btn-ghost"><Share2 className="size-4" />Grafo</Link>
          <Link href={`/reportes/usuario/${p.user_hash}`} className="btn-ghost"><FileText className="size-4" />Informe con timestamp</Link>
          <a href={`/api/reportes/usuario/${p.user_hash}`} className="btn-ghost">JSON</a>
        </>}
      />

      {(cons.contradictions.length > 0 || cons.same_business.length > 0) && (
        <div className="mb-4"><ConsistencyPanel contradictions={cons.contradictions} groups={cons.same_business} total={cons.summary} title={`Coherencia de las ${cons.reviews} reseñas de la cuenta`} /></div>
      )}
      <Section title="Flujo de revisión de sus reseñas" description="Etapa de la metodología en la que está cada reseña del usuario; la última es la revisión humana" className="mb-4">
        {uf.total === 0 ? <p className="text-sm text-ink-3">El usuario no tiene reseñas.</p> : <>
          <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
            {uf.byStep.map((s) => (
              <div key={s.key} className={`rounded-[3px] border px-2 py-1.5 ${s.here ? "border-accent" : "border-line"}`}>
                <div className="text-[10px] leading-tight text-ink-3">{s.n}. {s.title}</div>
                <div className="mono text-sm">{s.reached}<span className="text-ink-3">/{uf.total}</span></div>
                {s.here > 0 && <div className="text-[10px] text-accent">{s.here} aquí</div>}
              </div>
            ))}
          </div>
          <div className="space-y-3">
            {uf.flows.slice(0, 5).map((f) => (
              <div key={f.review_id} className="rounded-[3px] border border-line p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                  <Link href={`/resenas/${encodeURIComponent(f.review_id)}`} className="font-medium hover:underline">{f.business}</Link>
                  {f.case_id && <Link href={`/alertas/${f.case_id}`} className="mono text-accent hover:underline">{f.case_id}</Link>}
                </div>
                <FlowTimeline flow={f} compact />
              </div>
            ))}
            {uf.total > 5 && <Link href={`/resenas?user=${p.user_hash}`} className="text-xs text-accent hover:underline">Ver las {uf.total} reseñas con su etapa →</Link>}
          </div>
        </>}
      </Section>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-1">
          <div className="label">Índice de Riesgo de Usuario</div>
          <div className="mt-2 flex items-end justify-between"><span className="text-4xl font-semibold tracking-tight tnum">{p.risk.iru.toFixed(1)}</span><LevelBadge level={p.risk.level} size="md" /></div>
          <div className="mt-3"><ScoreBar value={p.risk.iru} label="IRU" /></div>
          <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-[3px] bg-surface-2 p-2"><dt className="text-[11px] text-ink-3">Máx. IPR</dt><dd className="mono text-sm">{p.risk.max_ipr.toFixed(1)}</dd></div>
            <div className="rounded-[3px] bg-surface-2 p-2"><dt className="text-[11px] text-ink-3">Media IPR</dt><dd className="mono text-sm">{p.risk.mean_ipr.toFixed(1)}</dd></div>
            <div className="rounded-[3px] bg-surface-2 p-2"><dt className="text-[11px] text-ink-3">AC</dt><dd className="mono text-sm">{p.risk.anomaly.toFixed(1)}</dd></div>
          </dl>
          <div className="mt-3 rounded-[3px] bg-surface-2 p-2 text-xs">
            <div className="flex items-center justify-between"><span className="text-ink-3">Calidad de la evidencia del IRU</span><EvidenceGrade grade={p.risk.evidence.grade} score={p.risk.evidence.score} /></div>
            <div className="mt-1 flex justify-between"><span className="text-ink-3">Intervalo por señales faltantes</span><span className="mono">{p.risk.evidence.iru_interval[0].toFixed(1)} – {p.risk.evidence.iru_interval[1].toFixed(1)}</span></div>
            <div className="flex justify-between"><span className="text-ink-3">Reseñas analizadas · cobertura</span><span className="mono">{p.risk.evidence.analyzed} · {Math.round(p.risk.evidence.coverage * 100)} %</span></div>
            {p.risk.evidence.notes.map((n) => <p key={n} className="mt-1 text-[11px] text-ink-3">{n}</p>)}
          </div>
          <p className="mt-3 text-xs text-ink-3">{p.risk.formula}. Prioriza la revisión; no constituye una acusación.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:col-span-2 lg:grid-cols-4">
          <Stat label="Eventos" value={p.totals.events} hint={`${fmtDate(p.first_seen)} → ${fmtDate(p.last_seen)}`} />
          <Stat label="Sesiones" value={p.totals.sessions} hint={`Mediana entre eventos ${p.median_gap_s ?? "—"} s`} />
          <Stat label="Reseñas" value={p.totals.reviews} hint={`${p.totals.edited} editadas · ${p.totals.deleted} eliminadas`} />
          <Stat label="Entropía nav." value={p.navigation_entropy.toFixed(2)} hint={`Burstiness ${p.burstiness.toFixed(2)}`} />
          <div className="col-span-2 lg:col-span-4">
            <Section title="Factores de anomalía conductual (AC)" description="Puntos aportados por cada patrón observado en los eventos">
              {p.anomaly.factors.length === 0 ? <p className="text-sm text-ink-3">Sin factores de anomalía.</p> : (
                <ul className="space-y-2">
                  {p.anomaly.factors.map((f) => (
                    <li key={f.factor} className="grid grid-cols-[1fr_auto] items-center gap-x-3 text-sm">
                      <span>{f.factor} <span className="text-xs text-ink-3">— {f.detail}</span></span>
                      <span className="mono text-ink-2">+{f.points}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
        </div>
      </div>

      {rep && (
        <section id="replicas" className="card mt-4 min-w-0 scroll-mt-28">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/60 px-3.5 py-2">
            <div>
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em]">Replicación del patrón de comportamiento</h2>
              <p className="text-[11.5px] text-ink-3">{rep.method}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium" style={{ color: rep.replicated_pattern ? "var(--lvl-critical)" : "var(--text-2)" }}><Copy className="size-3.5" />{rep.interpretation}</span>
          </header>
          <div className="grid gap-4 p-3.5 lg:grid-cols-[340px_1fr]">
            <ReplicaSignature signature={rep.target} />
            <div className="min-w-0 overflow-x-auto">
              {rep.replicas.length === 0 ? <p className="text-[12.5px] text-ink-3">Ninguna cuenta supera 0,60 de similitud conductual.</p> : (
                <table className="w-full min-w-[640px] text-[12px]">
                  <thead className="text-left"><tr className="label">
                    <th className="py-1.5 font-semibold">Cuenta</th><th className="font-semibold">Secuencia de la sesión</th><th className="w-40 font-semibold">Similitud</th>
                    <th className="text-right font-semibold">Sec.</th><th className="text-right font-semibold">Ritmo</th><th className="text-right font-semibold">Texto</th><th className="pl-4 font-semibold">Comparte</th><th />
                  </tr></thead>
                  <tbody className="divide-y divide-line">
                    {rep.replicas.map((r) => (
                      <tr key={r.user_hash}>
                        <td className="py-1.5"><Link className="hover:text-accent" href={`/usuarios/${r.user_hash}`}><Hash value={r.user_hash} n={14} /></Link></td>
                        <td className="mono tracking-[0.2em] text-ink-2">{r.review_sequence ?? "—"}</td>
                        <td><div className="flex items-center gap-2"><span className="mono w-9">{r.score.toFixed(2)}</span><ScoreBar value={r.score * 100} /></div></td>
                        <td className="mono text-right text-ink-2">{r.sequence_similarity.toFixed(2)}</td>
                        <td className="mono text-right text-ink-2">{r.timing_similarity.toFixed(2)}</td>
                        <td className="mono text-right text-ink-2">{r.text_similarity.toFixed(2)}</td>
                        <td className="pl-4"><span className="flex gap-1.5 text-ink-3">
                          {r.shared_device && <span className="chip" title="Dispositivo compartido"><Laptop className="size-3" />disp.</span>}
                          {r.shared_network && <span className="chip" title="Red compartida"><Network className="size-3" />red</span>}
                          {r.shared_business && <span className="chip" title="Mismo negocio reseñado"><Store className="size-3" />negocio</span>}
                        </span></td>
                        <td className="text-right"><Link className="btn-ghost px-2 py-0.5 text-[11.5px]" href={`/replay?user=${r.user_hash}`}><PlayCircle className="size-3" />Replay</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </section>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Patrón de movimientos (cadena de Markov)" description="P(acción siguiente | acción actual) calculada sobre todas las sesiones">
          <div className="overflow-x-auto">
            <table className="text-[11px]">
              <thead><tr><th className="p-1 text-left font-medium text-ink-3">desde \ hacia</th>{states.filter((s) => s !== "INICIO").map((s) => <th key={s} className="p-1 font-medium text-ink-3 [writing-mode:vertical-rl] rotate-180">{s}</th>)}</tr></thead>
              <tbody>
                {states.filter((s) => s !== "FIN").map((f) => (
                  <tr key={f}>
                    <th className="whitespace-nowrap p-1 text-left font-medium text-ink-2">{f}</th>
                    {states.filter((s) => s !== "INICIO").map((t) => {
                      const v = prob(f, t);
                      return (
                        <td key={t} className="p-0.5">
                          <div title={`${f} → ${t}: ${v}`} className="mono grid size-8 place-items-center rounded text-[10px]"
                            style={{ background: v ? `color-mix(in oklab, var(--s1) ${Math.round(12 + v * 88)}%, var(--surface))` : "var(--surface-2)", color: v > 0.55 ? "#fff" : "var(--text-2)" }}>
                            {v ? v.toFixed(2).replace(/^0/, "") : ""}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <div className="space-y-4">
          <Section title="Secuencias frecuentes" description="Trigramas de acciones dentro de una misma sesión">
            {p.top_sequences.length === 0 ? <p className="text-sm text-ink-3">Insuficientes acciones.</p> : (
              <ul className="space-y-2">
                {p.top_sequences.map((s, i) => (
                  <li key={i} className="flex items-center gap-2 text-xs">
                    <span className="mono w-6 text-ink-3">×{s.count}</span>
                    {s.sequence.map((a, j) => (
                      <span key={j} className="flex items-center gap-2">{j > 0 && <span className="text-ink-3">→</span>}<span className="rounded-md border border-line bg-surface-2 px-2 py-0.5">{a}</span></span>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Ritmo de actividad" description="Eventos por hora local (UTC−5) y día de la semana">
            <HourStrip hourly={p.hourly} />
            <div className="mt-4 grid grid-cols-7 gap-1">
              {p.weekday.map((v, i) => (
                <div key={i} className="text-center">
                  <div className="flex h-14 items-end justify-center rounded bg-surface-2"><div className="w-full rounded" style={{ height: `${(v / maxW) * 100}%`, background: "var(--s1)" }} title={`${DOW[i]}: ${v}`} /></div>
                  <div className="mt-1 text-[10px] text-ink-3">{DOW[i]}</div>
                </div>
              ))}
            </div>
          </Section>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Reseñas del usuario">
          <ul className="divide-y divide-line">
            {p.reviews.map((r) => (
              <li key={r.review_id} className="flex items-center gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{r.business} <span className="font-normal text-ink-3">· {r.rating}★{r.status !== "active" ? ` · ${r.status === "deleted" ? "eliminada" : "editada"}` : ""}</span></div>
                  <div className="text-xs text-ink-3">{fmtDate(r.created_at, true)}</div>
                </div>
                {r.case_id ? <Link href={`/alertas/${r.case_id}`}><LevelBadge level={r.level ?? "none"} ipr={r.ipr ?? undefined} /></Link> : r.level ? <LevelBadge level={r.level} ipr={r.ipr ?? undefined} /> : <span className="text-xs text-ink-3">sin análisis</span>}
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Sesiones, dispositivos y redes" description={`${p.devices.length} dispositivo(s) · ${p.networks.length} red(es) · compartidos con ${p.shared_device_accounts} / ${p.shared_network_accounts} cuenta(s)`}>
          <ul className="space-y-2.5">
            {p.sessions.slice(-8).reverse().map((s) => (
              <li key={s.session_id} className="rounded-[3px] border border-line p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="mono text-ink-2">{fmtDate(s.started_at, true)} · {s.duration_s}s · {s.events} ev.</span>
                  <span className="flex items-center gap-3 text-ink-3">
                    <span className="inline-flex items-center gap-1"><Laptop className="size-3" /><Hash value={s.device_hash} n={8} /></span>
                    <span className="inline-flex items-center gap-1"><Network className="size-3" /><Hash value={s.net_hash} n={8} /></span>
                    <span className="inline-flex items-center gap-1"><Fingerprint className="size-3" />{s.ua_family}</span>
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-ink-3">{s.path.join(" → ")}</span><Link href={`/replay/${s.session_id}`} className="btn-ghost shrink-0 px-2 py-0.5 text-[11px]"><PlayCircle className="size-3" />Replay</Link></div>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
