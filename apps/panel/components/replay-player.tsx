"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, Link2, Pause, Play, RotateCcw } from "lucide-react";

interface Step { i: number; seq: number; ts: string; offset_ms: number; delta_ms: number; type: string; action: string; screen: string; business: string | null; detail: string; anomalies: string[]; hash: string; prev_hash?: string }
interface Review { rating: number; text: string; compose_ms: number | null; keystrokes: number | null; pasted: boolean; chars_per_s: number | null }

const fmtT = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
const fmtD = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 60000).toFixed(1)} min`);
const SPEEDS = [1, 4, 16, 64];

/** Carriles del proceso (orden lógico del recorrido en la plataforma). */
const LANES: { key: string; label: string }[] = [
  { key: "auth", label: "Acceso" },
  { key: "inicio", label: "Navegación" },
  { key: "busqueda", label: "Búsqueda" },
  { key: "negocio", label: "Perfil del negocio" },
  { key: "formulario", label: "Redacción" },
  { key: "publicada", label: "Publicación" },
  { key: "salida", label: "Salida" },
];

const LABEL_W = 128, COL_W = 116, NODE_W = 100, NODE_H = 42, LANE_H = 64, TOP = 12;

interface Ghost { lane: string; x: number; label: string; kind: "ausente" | "sin_datos"; before: number }

export function ReplayPlayer({ steps, review, duration }: { steps: Step[]; review: Review | null; duration: number }) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(16);
  const raf = useRef<number | null>(null);
  const last = useRef<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const graphRef = useRef<HTMLDivElement>(null);
  const end = Math.max(duration, 1);

  useEffect(() => {
    if (!playing) { last.current = null; return; }
    const tick = (now: number) => {
      if (last.current !== null) setT((v) => { const n = v + (now - last.current!) * speed; if (n >= end) { setPlaying(false); return end; } return n; });
      last.current = now;
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => { if (raf.current) cancelAnimationFrame(raf.current); };
  }, [playing, speed, end]);

  const idx = useMemo(() => { let k = 0; for (const s of steps) if (s.offset_ms <= t) k = s.i; return k; }, [t, steps]);
  const cur = steps[idx];
  const jump = (i: number) => { const k = Math.max(0, Math.min(steps.length - 1, i)); setT(steps[k].offset_ms); };

  // ---- Geometría del grafo: un nodo por evento (columna = orden), un carril por etapa del proceso
  const { lanes, nodes, ghosts, width, height } = useMemo(() => {
    // Pasos fantasma: lo que el proceso habitual tendría y no ocurrió (o no pudo observarse)
    const gh: Ghost[] = [];
    let shift = 0;
    const colOf: number[] = [];
    steps.forEach((s, k) => {
      if (s.type === "review.create" || s.type === "review.form_open") {
        if (s.anomalies.some((a) => a.startsWith("Publica sin visitar")) && !gh.some((g) => g.lane === "negocio")) {
          gh.push({ lane: "negocio", x: k + shift, label: "Visita al perfil · no ocurrió", kind: "ausente", before: k }); shift++;
        } else if (s.detail.includes("sin telemetría de navegación") && !gh.length) {
          gh.push({ lane: "inicio", x: k + shift, label: "Navegación · sin datos", kind: "sin_datos", before: k }); shift++;
        }
      }
      colOf[k] = k + shift;
    });
    const used = new Set([...steps.map((s) => s.screen), ...gh.map((g) => g.lane)]);
    const ls = LANES.filter((l) => used.has(l.key));
    for (const s of steps) if (!ls.some((l) => l.key === s.screen)) ls.push({ key: s.screen, label: s.screen });
    const laneY = (k: string) => TOP + ls.findIndex((l) => l.key === k) * LANE_H + (LANE_H - NODE_H) / 2;
    const ns = steps.map((s, k) => ({ s, x: LABEL_W + colOf[k] * COL_W + 10, y: laneY(s.screen) }));
    const gs = gh.map((g) => ({ ...g, px: LABEL_W + g.x * COL_W + 10, py: laneY(g.lane) }));
    const cols = steps.length + shift;
    return { lanes: ls, nodes: ns, ghosts: gs, width: LABEL_W + cols * COL_W + 20, height: TOP * 2 + ls.length * LANE_H };
  }, [steps]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${idx}"]`)?.scrollIntoView({ block: "nearest" });
    const g = graphRef.current, n = nodes[idx];
    if (g && n && (n.x < g.scrollLeft + LABEL_W || n.x + NODE_W > g.scrollLeft + g.clientWidth)) g.scrollTo({ left: Math.max(0, n.x - LABEL_W - 40), behavior: "smooth" });
  }, [idx, nodes]);

  const edge = (x1: number, y1: number, x2: number, y2: number) => {
    const a = { x: x1 + NODE_W, y: y1 + NODE_H / 2 }, b = { x: x2, y: y2 + NODE_H / 2 };
    const mx = (a.x + b.x) / 2;
    return { d: `M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x - 4},${b.y}`, mx, my: (a.y + b.y) / 2 };
  };
  const anomalyCount = steps.reduce((n, s) => n + s.anomalies.length, 0);

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="card min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/60 px-3.5 py-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em]">Grafo del proceso · cómo ocurrieron los eventos</h2>
          <span className="mono text-[11px] text-ink-3">paso {idx + 1}/{steps.length} · seq {cur.seq} · {anomalyCount} anomalía(s)</span>
        </div>

        <div ref={graphRef} className="grid-bg relative overflow-x-auto">
          <svg width={width} height={height} role="img" aria-label="Grafo del flujo de eventos de la sesión" className="block">
            <defs>
              <marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" fill="var(--text-3)" /></marker>
              <marker id="arr-on" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent)" /></marker>
              <marker id="arr-bad" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" fill="var(--lvl-critical)" /></marker>
            </defs>
            {/* Carriles */}
            {lanes.map((l, k) => (
              <g key={l.key}>
                <rect x={0} y={TOP + k * LANE_H} width={width} height={LANE_H} fill={k % 2 ? "transparent" : "color-mix(in srgb, var(--text-3) 6%, transparent)"} />
                <text x={12} y={TOP + k * LANE_H + LANE_H / 2 + 4} fontSize="11" fill="var(--text-2)" style={{ fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" }}>{l.label}</text>
              </g>
            ))}
            <line x1={LABEL_W - 8} y1={TOP} x2={LABEL_W - 8} y2={height - TOP} stroke="var(--border-strong)" />

            {/* Aristas (orden temporal) */}
            {nodes.slice(1).map((n, k) => {
              const p = nodes[k];
              const fast = n.s.anomalies.some((a) => a.startsWith("Acción a"));
              const done = n.s.i <= idx;
              const e = edge(p.x, p.y, n.x, n.y);
              return (
                <g key={`e${n.s.i}`}>
                  <path d={e.d} fill="none" stroke={fast ? "var(--lvl-critical)" : done ? "var(--accent)" : "var(--border-strong)"} strokeWidth={done ? 2 : 1.4}
                    strokeDasharray={fast ? "4 3" : undefined} markerEnd={`url(#${fast ? "arr-bad" : done ? "arr-on" : "arr"})`} opacity={done ? 1 : 0.7} />
                  {(
                    <g>
                      <rect x={e.mx - 26} y={e.my - 9} width={52} height={16} rx={3} fill="var(--surface)" stroke={fast ? "var(--lvl-critical)" : "var(--border)"} />
                      <text x={e.mx} y={e.my + 3} textAnchor="middle" fontSize="9.5" className="mono" fill={fast ? "var(--lvl-critical)" : "var(--text-2)"}>Δ {fmtD(n.s.delta_ms)}</text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Pasos que faltan en el proceso habitual */}
            {ghosts.map((g) => {
              const nxt = nodes[g.before];
              const prv = nodes[g.before - 1];
              const bad = g.kind === "ausente";
              return (
                <g key={`g${g.before}`}>
                  {prv && <path d={edge(prv.x, prv.y, g.px, g.py).d} fill="none" stroke={bad ? "var(--lvl-critical)" : "var(--text-3)"} strokeDasharray="2 4" strokeWidth={1.2} />}
                  <path d={edge(g.px, g.py, nxt.x, nxt.y).d} fill="none" stroke={bad ? "var(--lvl-critical)" : "var(--text-3)"} strokeDasharray="2 4" strokeWidth={1.2} />
                  <rect x={g.px} y={g.py} width={NODE_W} height={NODE_H} rx={6} fill="transparent" stroke={bad ? "var(--lvl-critical)" : "var(--text-3)"} strokeDasharray="5 4" />
                  <text x={g.px + NODE_W / 2} y={g.py + 17} textAnchor="middle" fontSize="10" fill={bad ? "var(--lvl-critical)" : "var(--text-3)"}>{g.label.split(" · ")[0]}</text>
                  <text x={g.px + NODE_W / 2} y={g.py + 31} textAnchor="middle" fontSize="9.5" fill={bad ? "var(--lvl-critical)" : "var(--text-3)"} style={{ fontStyle: "italic" }}>{g.label.split(" · ")[1]}</text>
                </g>
              );
            })}

            {/* Nodos */}
            {nodes.map(({ s, x, y }) => {
              const state = s.i === idx ? "cur" : s.i < idx ? "done" : "todo";
              const bad = s.anomalies.length > 0;
              const label = s.action.length > 16 ? s.action.slice(0, 15) + "…" : s.action;
              return (
                <g key={s.i} onClick={() => jump(s.i)} style={{ cursor: "pointer" }} opacity={state === "todo" ? 0.55 : 1}>
                  <title>{`${s.action}${s.business ? " · " + s.business : ""}\n${s.detail}\n+${fmtT(s.offset_ms)} · seq ${s.seq}${s.anomalies.length ? "\n⚠ " + s.anomalies.join("\n⚠ ") : ""}`}</title>
                  <rect x={x} y={y} width={NODE_W} height={NODE_H} rx={6}
                    fill={state === "cur" ? "var(--accent)" : "var(--surface)"}
                    stroke={bad ? "var(--lvl-critical)" : state === "todo" ? "var(--border-strong)" : "var(--accent)"} strokeWidth={bad || state === "cur" ? 2 : 1.2} />
                  <text x={x + NODE_W / 2} y={y + 17} textAnchor="middle" fontSize="10.5" fontWeight={600} fill={state === "cur" ? "#fff" : "var(--text)"}>{label}</text>
                  <text x={x + NODE_W / 2} y={y + 31} textAnchor="middle" fontSize="9" className="mono" fill={state === "cur" ? "#ffffffcc" : "var(--text-3)"}>+{fmtT(s.offset_ms)} · #{s.seq}</text>
                  {bad && (
                    <g>
                      <circle cx={x + NODE_W - 2} cy={y + 2} r={8} fill="var(--lvl-critical)" />
                      <text x={x + NODE_W - 2} y={y + 5.5} textAnchor="middle" fontSize="10" fontWeight={700} fill="#fff">{s.anomalies.length}</text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-3.5 py-2 text-[11px] text-ink-3">
          <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-5 bg-accent" />recorrido ya reproducido</span>
          <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-5 border-t-2 border-dashed" style={{ borderColor: "var(--lvl-critical)" }} />acción &lt; 1 s</span>
          <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-[3px] border-2" style={{ borderColor: "var(--lvl-critical)" }} />evento con anomalía</span>
          <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-[3px] border border-dashed" style={{ borderColor: "var(--lvl-critical)" }} />paso habitual que no ocurrió</span>
          <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-[3px] border border-dashed border-ink-3" />sin telemetría (no es anomalía)</span>
        </div>

        {/* Detalle del paso actual */}
        <div className="grid gap-3 border-t border-line px-3.5 py-3 text-[12.5px] md:grid-cols-[1fr_auto]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{cur.action}</span>{cur.business && <span className="text-ink-3">· {cur.business}</span>}<span className="mono text-[11px] text-ink-3">+{fmtT(cur.offset_ms)}{cur.i > 0 && ` · Δ ${fmtD(cur.delta_ms)} desde el paso anterior`}</span></div>
            <div className="mt-0.5 text-ink-2">{cur.detail}</div>
            {cur.type === "review.create" && review && (
              <div className="mt-1.5 rounded-[3px] bg-surface-2 p-2 text-[12px]">
                <span className="font-medium">{review.rating}★</span> · {review.pasted ? "texto pegado" : "texto tecleado"} · {review.chars_per_s ?? "n/d"} car/s · {review.keystrokes ?? "n/d"} pulsaciones
                <p className="mt-1 line-clamp-3 text-ink-2">“{review.text}”</p>
              </div>
            )}
            {cur.anomalies.map((a) => <div key={a} className="mt-1 flex items-center gap-1 text-[12px]" style={{ color: "var(--lvl-high)" }}><AlertTriangle className="size-3.5" />{a}</div>)}
          </div>
          <div className="mono min-w-[220px] space-y-0.5 text-[10.5px] text-ink-3">
            <div className="flex items-center gap-1"><Link2 className="size-3" />eslabón #{cur.seq}</div>
            {cur.prev_hash && <div>prev {cur.prev_hash.slice(0, 20)}…</div>}
            <div>hash {cur.hash.slice(0, 20)}…</div>
          </div>
        </div>

        {/* Controles */}
        <div className="border-t border-line px-3.5 py-3">
          <div className="relative h-8">
            <div className="absolute inset-x-0 top-3.5 h-1 rounded bg-surface-3" />
            <div className="absolute left-0 top-3.5 h-1 rounded bg-accent" style={{ width: `${(t / end) * 100}%` }} />
            {steps.map((s) => (
              <button key={s.i} onClick={() => jump(s.i)} title={`${s.action} · ${fmtT(s.offset_ms)}`}
                className="absolute top-1.5 h-5 w-1.5 -translate-x-1/2 rounded-[1px]"
                style={{ left: `${(s.offset_ms / end) * 100}%`, background: s.anomalies.length ? "var(--lvl-critical)" : s.i <= idx ? "var(--accent)" : "var(--border-strong)" }} />
            ))}
            <input type="range" min={0} max={end} value={t} onChange={(e) => setT(Number(e.target.value))} className="absolute inset-0 h-8 w-full cursor-pointer opacity-0" aria-label="Línea de tiempo del replay" />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button className="btn-ghost px-2" onClick={() => jump(idx - 1)} aria-label="Paso anterior"><ChevronLeft className="size-4" /></button>
            <button className="btn-primary px-3" onClick={() => { if (t >= end) setT(0); setPlaying(!playing); }}>
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}{playing ? "Pausar" : "Reproducir"}
            </button>
            <button className="btn-ghost px-2" onClick={() => jump(idx + 1)} aria-label="Paso siguiente"><ChevronRight className="size-4" /></button>
            <button className="btn-ghost px-2" onClick={() => { setT(0); setPlaying(false); }} aria-label="Reiniciar"><RotateCcw className="size-4" /></button>
            <div className="ml-2 inline-flex overflow-hidden rounded-[3px] border border-line-strong">
              {SPEEDS.map((s) => (
                <button key={s} onClick={() => setSpeed(s)} className={`mono px-2 py-1 text-[11.5px] ${speed === s ? "bg-accent text-white" : "bg-surface-2 text-ink-2"}`}>{s}×</button>
              ))}
            </div>
            <span className="mono ml-auto text-[12px] text-ink-2">{fmtT(t)} / {fmtT(end)}</span>
          </div>
        </div>
      </div>

      <div className="card min-w-0">
        <div className="border-b border-line bg-surface-2/60 px-3.5 py-2"><h2 className="text-[11px] font-semibold uppercase tracking-[0.08em]">Secuencia de eventos encadenados</h2></div>
        <ol ref={listRef} className="max-h-[70vh] overflow-y-auto">
          {steps.map((s) => (
            <li key={s.i} data-i={s.i}>
              <button onClick={() => jump(s.i)} className={`grid w-full grid-cols-[52px_1fr] gap-2 border-b border-line px-3 py-2 text-left transition-colors ${s.i === idx ? "bg-accent-soft" : s.i < idx ? "" : "opacity-60"} hover:bg-surface-3`}>
                <div className="mono text-[11px] text-ink-3">
                  <div>+{fmtT(s.offset_ms)}</div>
                  {s.i > 0 && <div className="text-[10px]">Δ {fmtD(s.delta_ms)}</div>}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[12.5px]"><span className="font-medium text-ink">{s.action}</span>{s.business && <span className="truncate text-ink-3">· {s.business}</span>}</div>
                  <div className="text-[11.5px] text-ink-2">{s.detail}</div>
                  {s.anomalies.map((a) => (
                    <div key={a} className="mt-0.5 flex items-center gap-1 text-[11px]" style={{ color: "var(--lvl-high)" }}><AlertTriangle className="size-3" />{a}</div>
                  ))}
                  <div className="mono mt-0.5 text-[10px] text-ink-3">seq {s.seq} · {s.hash.slice(0, 16)}…</div>
                </div>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
