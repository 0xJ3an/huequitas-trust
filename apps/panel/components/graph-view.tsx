"use client";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Crosshair, Laptop, Maximize2, Network, PlayCircle, Store, User, MessageSquareText, ZoomIn, ZoomOut } from "lucide-react";

type Kind = "user" | "device" | "network" | "business" | "review";
interface N { id: string; kind: Kind; label: string; level: string | null; score: number | null; x: number; y: number; degree: number }
interface E { source: string; target: string; kind: string; weight: number; label?: string }

const KIND: Record<Kind, { label: string; color: string; icon: typeof User }> = {
  user: { label: "Cuenta", color: "var(--node-user)", icon: User },
  device: { label: "Dispositivo compartido", color: "var(--node-device)", icon: Laptop },
  network: { label: "Red compartida (/24)", color: "var(--node-network)", icon: Network },
  business: { label: "Negocio", color: "var(--node-business)", icon: Store },
  review: { label: "Reseña", color: "var(--node-review)", icon: MessageSquareText },
};
const EDGE: Record<string, { label: string; color: string; dash?: string }> = {
  usa_dispositivo: { label: "usa dispositivo", color: "var(--node-device)" },
  usa_red: { label: "usa red", color: "var(--node-network)" },
  "reseña": { label: "publica", color: "var(--border-strong)" },
  sobre: { label: "sobre negocio", color: "var(--border-strong)" },
  similar: { label: "texto similar", color: "var(--lvl-critical)", dash: "4 3" },
};
const LVL_TXT: Record<string, string> = { critical: "Crítica", high: "Alta", medium: "Media", low: "Baja", none: "Sin prioridad" };

export function GraphView({ nodes, edges, focus, cases }: { nodes: N[]; edges: E[]; focus: string | null; cases: Record<string, string> }) {
  const [hidden, setHidden] = useState<Set<Kind>>(new Set());
  const [sel, setSel] = useState<string | null>(focus);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const visible = nodes.filter((n) => !hidden.has(n.kind));
  const vis = new Set(visible.map((n) => n.id));
  const vEdges = edges.filter((e) => vis.has(e.source) && vis.has(e.target));
  const active = hover ?? sel;
  const neighbors = useMemo(() => {
    const s = new Set<string>();
    if (!active) return s;
    s.add(active);
    for (const e of edges) { if (e.source === active) s.add(e.target); if (e.target === active) s.add(e.source); }
    return s;
  }, [active, edges]);

  const selected = sel ? byId.get(sel) : null;
  const selLinks = selected ? edges.filter((e) => e.source === selected.id || e.target === selected.id) : [];
  const radius = (n: N) => (n.kind === "user" ? 7 + Math.min(8, n.degree) : n.kind === "business" ? 9 : n.kind === "review" ? 4.5 : 6 + Math.min(6, (n.score ?? 1)));

  const zoom = (f: number) => setView((v) => ({ ...v, k: Math.min(4, Math.max(0.4, v.k * f)) }));

  return (
    <div className="grid gap-3 xl:grid-cols-[1fr_320px]">
      <div className="card relative min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2/60 px-3 py-2">
          {(Object.keys(KIND) as Kind[]).map((k) => {
            const Icon = KIND[k].icon;
            const off = hidden.has(k);
            return (
              <button key={k} onClick={() => setHidden((h) => { const n = new Set(h); n.has(k) ? n.delete(k) : n.add(k); return n; })}
                className={`chip ${off ? "opacity-40" : ""}`} aria-pressed={!off}>
                <span className="size-2 rounded-full" style={{ background: KIND[k].color }} /><Icon className="size-3" />{KIND[k].label}
                <span className="mono text-ink-3">{nodes.filter((n) => n.kind === k).length}</span>
              </button>
            );
          })}
          <div className="ml-auto flex gap-1">
            <button className="btn-ghost px-2 py-1" onClick={() => zoom(1.25)} aria-label="Acercar"><ZoomIn className="size-3.5" /></button>
            <button className="btn-ghost px-2 py-1" onClick={() => zoom(0.8)} aria-label="Alejar"><ZoomOut className="size-3.5" /></button>
            <button className="btn-ghost px-2 py-1" onClick={() => setView({ x: 0, y: 0, k: 1 })} aria-label="Restablecer vista"><Maximize2 className="size-3.5" /></button>
          </div>
        </div>
        <svg ref={svg} viewBox="0 0 1000 700" className="grid-bg block h-[68vh] min-h-[420px] w-full cursor-grab touch-none select-none active:cursor-grabbing"
          onWheel={(e) => zoom(e.deltaY < 0 ? 1.1 : 0.9)}
          onPointerDown={(e) => { if ((e.target as Element).tagName === "svg" || (e.target as Element).tagName === "rect") drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; }}
          onPointerMove={(e) => { if (!drag.current || !svg.current) return; const s = 1000 / svg.current.clientWidth / view.k; setView((v) => ({ ...v, x: drag.current!.vx + (e.clientX - drag.current!.x) * s, y: drag.current!.vy + (e.clientY - drag.current!.y) * s })); }}
          onPointerUp={() => (drag.current = null)} onPointerLeave={() => (drag.current = null)}
          onClick={(e) => { if ((e.target as Element).tagName === "svg") setSel(null); }}>
          <rect width="1000" height="700" fill="transparent" />
          <g transform={`translate(${500 + view.x} ${350 + view.y}) scale(${view.k}) translate(-500 -350)`}>
            {vEdges.map((e, i) => {
              const a = byId.get(e.source)!, b = byId.get(e.target)!;
              const st = EDGE[e.kind] ?? EDGE.sobre;
              const dim = active && !(neighbors.has(e.source) && neighbors.has(e.target));
              return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={st.color} strokeWidth={e.kind === "similar" ? 1.6 : e.kind.startsWith("usa") ? 1.4 : 0.9}
                strokeDasharray={st.dash} opacity={dim ? 0.08 : e.kind === "sobre" || e.kind === "reseña" ? 0.5 : 0.85} />;
            })}
            {visible.map((n) => {
              const r = radius(n);
              const dim = active && !neighbors.has(n.id);
              const lvl = n.level && ["critical", "high", "medium"].includes(n.level) ? n.level : null;
              return (
                <g key={n.id} transform={`translate(${n.x} ${n.y})`} opacity={dim ? 0.15 : 1} className="cursor-pointer"
                  onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)} onClick={(ev) => { ev.stopPropagation(); setSel(n.id); }}>
                  {lvl && <circle r={r + 4} fill="none" stroke={`var(--lvl-${lvl})`} strokeWidth={1.5} opacity={0.9} />}
                  {sel === n.id && <circle r={r + 8} fill="none" stroke="var(--accent)" strokeWidth={1} strokeDasharray="2 2" />}
                  {n.kind === "device" || n.kind === "network"
                    ? <rect x={-r} y={-r} width={r * 2} height={r * 2} transform="rotate(45)" fill={KIND[n.kind].color} stroke="var(--bg)" strokeWidth={1.5} />
                    : <circle r={r} fill={KIND[n.kind].color} stroke="var(--bg)" strokeWidth={1.5} />}
                  {(n.kind !== "review" || active === n.id) && (n.kind === "business" || n.kind === "user" ? view.k > 0.7 : true) && (
                    <text y={r + 11} textAnchor="middle" className="mono" fontSize={n.kind === "business" ? 10 : 8.5} fill="var(--text-2)" style={{ paintOrder: "stroke", stroke: "var(--bg)", strokeWidth: 3 }}>
                      {n.kind === "business" ? n.label : n.label.slice(0, 10)}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
        <div className="pointer-events-none absolute bottom-2 left-3 flex flex-wrap gap-3 text-[10.5px] text-ink-3">
          {Object.entries(EDGE).filter(([k]) => k !== "sobre").map(([k, v]) => (
            <span key={k} className="inline-flex items-center gap-1.5"><svg width="18" height="4"><line x1="0" y1="2" x2="18" y2="2" stroke={v.color} strokeWidth="2" strokeDasharray={v.dash} /></svg>{v.label}</span>
          ))}
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full border-2" style={{ borderColor: "var(--lvl-critical)" }} />anillo = prioridad</span>
        </div>
      </div>

      <aside className="card min-w-0">
        <div className="border-b border-line bg-surface-2/60 px-3.5 py-2"><h2 className="text-[11px] font-semibold uppercase tracking-[0.08em]">Inspector de entidad</h2></div>
        {!selected ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-[12.5px] text-ink-3">
            <Crosshair className="size-6" />Selecciona un nodo para ver sus vínculos, su prioridad y abrir la investigación.
          </div>
        ) : (
          <div className="space-y-3 p-3.5 text-[12.5px]">
            <div className="flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ background: KIND[selected.kind].color }} />
              <span className="label">{KIND[selected.kind].label}</span>
            </div>
            <div className="mono break-all text-[12px] text-ink">{selected.kind === "business" ? selected.label : selected.id}</div>
            {selected.level && <div className="text-ink-2">Prioridad: <b className="text-ink">{LVL_TXT[selected.level] ?? selected.level}</b>{selected.score !== null && <span className="mono"> · IPR {selected.score.toFixed(1)}</span>}</div>}
            {(selected.kind === "device" || selected.kind === "network") && <div className="text-ink-2">Compartido por <b className="text-ink">{selected.score}</b> cuentas</div>}
            <div className="flex flex-wrap gap-1.5">
              {selected.kind === "user" && <>
                <Link className="btn-primary py-1 text-[12px]" href={`/usuarios/${selected.id}`}>Abrir perfil</Link>
                <Link className="btn-ghost py-1 text-[12px]" href={`/grafo?user=${selected.id}`}>Centrar grafo</Link>
                <Link className="btn-ghost py-1 text-[12px]" href={`/replay?user=${selected.id}`}><PlayCircle className="size-3.5" />Replay</Link>
              </>}
              {selected.kind === "review" && cases[selected.id] && <Link className="btn-primary py-1 text-[12px]" href={`/alertas/${cases[selected.id]}`}>Abrir caso {cases[selected.id]}</Link>}
            </div>
            <div>
              <div className="label mb-1.5">Vínculos ({selLinks.length})</div>
              <ul className="max-h-[38vh] space-y-1 overflow-y-auto pr-1">
                {selLinks.map((e, i) => {
                  const other = byId.get(e.source === selected.id ? e.target : e.source);
                  if (!other) return null;
                  return (
                    <li key={i}>
                      <button onClick={() => setSel(other.id)} className="flex w-full items-center gap-2 rounded-[2px] px-1.5 py-1 text-left hover:bg-surface-3">
                        <span className="size-2 shrink-0 rounded-full" style={{ background: KIND[other.kind].color }} />
                        <span className="text-ink-3">{(EDGE[e.kind] ?? EDGE.sobre).label}</span>
                        <span className="mono ml-auto truncate text-ink-2">{other.kind === "business" ? other.label : other.id.slice(0, 14)}</span>
                        {e.kind === "similar" && <span className="mono text-[var(--lvl-critical)]">{e.label}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
