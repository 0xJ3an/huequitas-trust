"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play, Radio } from "lucide-react";
import { ACTION_TEXT } from "@/lib/labels";

interface Ev { seq: number; ts: string; type: string; source: string; user_hash: string | null; session_id: string | null; business: string | null; quality: string; hash: string; prev_hash: string; payload: string }

const fmt = (iso: string) => new Date(iso).toLocaleString("es-EC", { timeZone: "America/Guayaquil", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).replace(/s/g, " ");
const SRC: Record<string, string> = { tracker: "rastreador", simulator: "simulador", system: "sistema" };

export function LiveEvents({ initial }: { initial: Ev[] }) {
  const [events, setEvents] = useState<Ev[]>(initial);
  const [live, setLive] = useState(true);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState("");
  const last = useRef(initial[0]?.seq ?? 0);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(async () => {
      try {
        const r = await fetch(`/api/events?after=${last.current}`, { cache: "no-store" });
        if (!r.ok) return;
        const { events: nw } = (await r.json()) as { events: Ev[] };
        if (nw.length) {
          last.current = nw[0].seq;
          setFresh(new Set(nw.map((e) => e.seq)));
          setEvents((prev) => [...nw, ...prev].slice(0, 300));
        }
      } catch {}
    }, 2500);
    return () => clearInterval(id);
  }, [live]);

  const shown = filter ? events.filter((e) => e.type.startsWith(filter)) : events;

  return (
    <div className="card">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <span className="inline-flex items-center gap-2 text-sm font-medium">
          <Radio className={`size-4 ${live ? "animate-pulse" : ""}`} style={{ color: live ? "var(--good)" : "var(--text-3)" }} />
          {live ? "En vivo · actualización cada 2,5 s" : "En pausa"}
        </span>
        <select className="input ml-auto w-auto py-1.5" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtrar por tipo">
          <option value="">Todos los tipos</option>
          <option value="auth.">Autenticación</option>
          <option value="review.">Reseñas</option>
          <option value="business.">Negocios</option>
          <option value="ai.">Alertas IA</option>
          <option value="human.">Revisión humana</option>
        </select>
        <button className="btn-ghost py-1.5" onClick={() => setLive(!live)}>{live ? <Pause className="size-4" /> : <Play className="size-4" />}{live ? "Pausar" : "Reanudar"}</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-xs">
          <thead className="bg-surface-2 text-left text-ink-3">
            <tr><th className="px-4 py-2 font-medium">seq</th><th className="px-2 py-2 font-medium">Marca temporal (UTC−5)</th><th className="px-2 py-2 font-medium">Evento</th><th className="px-2 py-2 font-medium">Usuario</th><th className="px-2 py-2 font-medium">Negocio</th><th className="px-2 py-2 font-medium">Fuente</th><th className="px-2 py-2 font-medium">prev_hash → hash</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((e) => (
              <tr key={e.seq} className={fresh.has(e.seq) ? "bg-accent-soft" : ""} style={{ transition: "background 1.5s" }}>
                <td className="mono px-4 py-2 text-ink-3">{e.seq}</td>
                <td className="mono px-2 py-2">{fmt(e.ts)}</td>
                <td className="px-2 py-2">{ACTION_TEXT[e.type] ?? e.type}{e.quality !== "valid" && <span className="ml-1 text-ink-3">· {e.quality}</span>}</td>
                <td className="mono px-2 py-2 text-ink-2">{e.user_hash ? e.user_hash.slice(0, 12) + "…" : "—"}</td>
                <td className="max-w-[180px] truncate px-2 py-2 text-ink-2">{e.business ?? "—"}</td>
                <td className="px-2 py-2 text-ink-3">{SRC[e.source] ?? e.source}</td>
                <td className="mono px-2 py-2 text-ink-3" title={`${e.prev_hash} → ${e.hash}`}>{e.prev_hash.slice(0, 6)}→{e.hash.slice(0, 8)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
