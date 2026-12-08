import Link from "next/link";
import { ArrowRight, Bot, Fingerprint, Network, PlayCircle, Radar, ScanEye, Share2, ShieldCheck, UserCheck } from "lucide-react";
import { activeModel, all, dashboardStats, entityGraph, eventsPerHour, iprHistogram, listAlerts, listInvestigations, riskRanking, verifyEventChain } from "@huequitas/core";
import { EventsChart, IprHistogram } from "@/components/charts";
import { Empty, fmtDate, fmtRel, Hash, LevelBadge, PageHeader, ScoreBar, Section } from "@/components/ui";
import { PipelineActions } from "@/components/pipeline-actions";

export const metadata = { title: "Centro de operaciones" };

export default async function Dashboard() {
  const s = await dashboardStats();
  const chain = await verifyEventChain();
  const alerts = await listAlerts({ status: "open", limit: 7 });
  const top = await riskRanking(7);
  const model = await activeModel();
  const inv = await listInvestigations();
  const g = await entityGraph({ maxUsers: 90 });
  const lvl = Object.fromEntries(s.alerts_by_level.map((r) => [r.priority_level, r.n]));
  const replaySessions = (await all<{ n: number }>("SELECT COUNT(DISTINCT session_id) n FROM events WHERE type='review.create'"))[0].n;
  const mcpOk = (await all<{ n: number }>("SELECT COUNT(*) n FROM mcp_audit WHERE status='ok'"))[0].n;

  const cycle = [
    { icon: Radar, label: "Captura (rastreador)", value: s.events_total.toLocaleString("es-EC"), hint: `${s.sessions} sesiones`, href: "/eventos" },
    { icon: Network, label: "Consultas MCP", value: mcpOk.toLocaleString("es-EC"), hint: `${s.mcp_denied} denegadas/limitadas`, href: "/mcp" },
    { icon: ScanEye, label: "Análisis IA + modelo", value: `${s.analyzed}/${s.reviews}`, hint: model.model_version, href: "/modelo" },
    { icon: Fingerprint, label: "Alertas priorizadas", value: s.alerts_open, hint: `crít. ${lvl.critical ?? 0} · alta ${lvl.high ?? 0}`, href: "/alertas" },
    { icon: Bot, label: "Dictámenes IA", value: inv.length, hint: `${inv.filter((i) => i.status === "pending_review").length} pendientes`, href: "/investigaciones" },
    { icon: UserCheck, label: "Revisión humana", value: s.human_reviews + inv.filter((i) => i.status !== "pending_review").length, hint: `${s.alerts_closed} casos cerrados`, href: "/custodia" },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Centro de operaciones"
        title="Monitorización forense de Huequitas.com"
        description="Ciclo completo de la metodología: captura de interacciones, acceso controlado de la IA mediante MCP, priorización interpretable (IPR), reconstrucción forense del comportamiento y decisión humana documentada."
        actions={<PipelineActions allowSimulation={process.env.PANEL_ENV !== "production"} />}
      />

      {/* Ciclo forense */}
      <div className="card mb-3 overflow-x-auto">
        <ol className="grid min-w-[900px] grid-cols-6">
          {cycle.map((c, i) => {
            const Icon = c.icon;
            return (
              <li key={c.label} className="relative border-r border-line last:border-r-0">
                <Link href={c.href} className="block px-3.5 py-3 hover:bg-surface-2">
                  <div className="flex items-center gap-2"><span className="mono text-[10px] text-ink-3">0{i + 1}</span><Icon className="size-3.5 text-accent" /><span className="label">{c.label}</span></div>
                  <div className="mono mt-1.5 text-[22px] font-semibold leading-none">{c.value}</div>
                  <div className="mt-1 text-[11px] text-ink-3">{c.hint}</div>
                </Link>
                {i < cycle.length - 1 && <ArrowRight className="absolute -right-2 top-1/2 z-10 size-4 -translate-y-1/2 rounded-full bg-surface text-ink-3" />}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="grid gap-3 xl:grid-cols-12">
        <Section className="xl:col-span-5" title="Alertas priorizadas" description="Pendientes de revisión humana" flush actions={<Link href="/alertas" className="text-[11.5px] text-accent hover:underline">Ver todas</Link>}>
          {alerts.length === 0 ? <div className="p-3.5"><Empty>Sin alertas abiertas.</Empty></div> : (
            <ul className="divide-y divide-line">
              {alerts.map((a) => (
                <li key={a.case_id}>
                  <Link href={`/alertas/${a.case_id}`} className="flex items-center gap-3 px-3.5 py-2 hover:bg-surface-2">
                    <span className="mono w-28 shrink-0 text-[11.5px] text-accent">{a.case_id}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px]">{a.business} <span className="text-ink-3">· {a.rating}★ · {a.status === "in_review" ? "dictamen IA en revisión" : "abierta"}</span></div>
                      <p className="truncate text-[11.5px] text-ink-3">{a.text}</p>
                    </div>
                    <LevelBadge level={a.priority_level} ipr={a.ipr} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section className="xl:col-span-4" title="Red de actividad priorizada" description="Entidades vinculadas a alertas alta/crítica" actions={<Link href="/grafo" className="text-[11.5px] text-accent hover:underline">Abrir grafo</Link>}>
          <Link href="/grafo" className="block">
            <svg viewBox="0 0 1000 700" className="grid-bg h-56 w-full rounded-[2px]">
              {g.edges.map((e, i) => {
                const a = g.nodes.find((n) => n.id === e.source)!, b = g.nodes.find((n) => n.id === e.target)!;
                return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={e.kind === "similar" ? "var(--lvl-critical)" : e.kind.startsWith("usa") ? "var(--node-device)" : "var(--border-strong)"} strokeWidth={2} opacity={0.6} />;
              })}
              {g.nodes.map((n) => <circle key={n.id} cx={n.x} cy={n.y} r={n.kind === "user" ? 9 : n.kind === "review" ? 5 : 8} fill={`var(--node-${n.kind})`} stroke="var(--bg)" strokeWidth={2} />)}
            </svg>
          </Link>
          <div className="mt-2 grid grid-cols-3 gap-2 text-center text-[11px]">
            {[["Cuentas", g.stats.usuarios], ["Disp. compartidos", g.stats.dispositivos_compartidos], ["Textos similares", g.stats.similitudes]].map(([k, v]) => (
              <div key={String(k)} className="rounded-[2px] bg-surface-2 py-1.5"><div className="mono text-[15px] text-ink">{v}</div><div className="text-ink-3">{k}</div></div>
            ))}
          </div>
        </Section>

        <Section className="xl:col-span-3" title="Índice de riesgo de usuario" description="IRU más alto" flush actions={<Link href="/usuarios" className="text-[11.5px] text-accent hover:underline">Entidades</Link>}>
          <ul className="divide-y divide-line">
            {top.map((u) => (
              <li key={u.user_hash}>
                <Link href={`/usuarios/${u.user_hash}`} className="block px-3.5 py-2 hover:bg-surface-2">
                  <div className="mb-1 flex items-center justify-between"><Hash value={u.user_hash} n={16} /><span className="mono text-[12px]">{u.iru.toFixed(1)}</span></div>
                  <ScoreBar value={u.iru} label="IRU" />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-12">
        <Section className="xl:col-span-5" title="Actividad capturada" description="Eventos por hora (48 h de actividad registrada)">
          <EventsChart data={await eventsPerHour(48)} />
        </Section>
        <Section className="xl:col-span-3" title="Distribución del IPR" description="Bandas 20 / 40 / 60 / 85">
          <IprHistogram bins={await iprHistogram()} />
        </Section>
        <Section className="xl:col-span-4" title="Dictámenes de IA recientes" description="Validados por las reglas MCP · pendientes de revisión manual" flush actions={<Link href="/investigaciones" className="text-[11.5px] text-accent hover:underline">Cola</Link>}>
          {inv.length === 0 ? <div className="p-3.5"><Empty>Aún no hay dictámenes.</Empty></div> : (
            <ul className="divide-y divide-line">
              {inv.slice(0, 6).map((i) => (
                <li key={i.investigation_id}>
                  <Link href={`/investigaciones/${i.investigation_id}`} className="flex items-center gap-2 px-3.5 py-2 hover:bg-surface-2">
                    <Bot className="size-3.5 shrink-0 text-accent" />
                    <div className="min-w-0 flex-1"><div className="mono text-[11.5px]">{i.case_id}</div><div className="truncate text-[11.5px] text-ink-3">{i.hypothesis}</div></div>
                    <LevelBadge level={i.suggested_priority} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/eventos" className="card flex items-center gap-3 p-3.5 hover:border-accent">
          <ShieldCheck className="size-6" style={{ color: chain.ok ? "var(--good)" : "var(--lvl-critical)" }} />
          <div><div className="label">Integridad de la cadena</div><div className="text-[13px]">{chain.ok ? "Íntegra" : "ROTA"} · <span className="mono">{chain.checked}</span> eslabones · <Hash value={chain.head_hash} n={10} /></div></div>
        </Link>
        <Link href="/replay" className="card flex items-center gap-3 p-3.5 hover:border-accent">
          <PlayCircle className="size-6 text-accent" />
          <div><div className="label">Replay forense</div><div className="text-[13px]"><span className="mono">{replaySessions}</span> sesiones reproducibles</div></div>
        </Link>
        <Link href="/grafo" className="card flex items-center gap-3 p-3.5 hover:border-accent">
          <Share2 className="size-6 text-accent" />
          <div><div className="label">Análisis de vínculos</div><div className="text-[13px]"><span className="mono">{g.stats.redes_compartidas + g.stats.dispositivos_compartidos}</span> infraestructuras compartidas</div></div>
        </Link>
        <div className="card flex items-center gap-3 p-3.5">
          <Fingerprint className="size-6 text-ink-3" />
          <div><div className="label">Último evento</div><div className="text-[13px]">{fmtRel(s.last_event_ts)} · <span className="mono">{fmtDate(s.last_event_ts, true)}</span></div></div>
        </div>
      </div>
    </>
  );
}
