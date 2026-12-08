"use client";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const axis = { stroke: "var(--text-3)", fontSize: 11, tickLine: false, axisLine: false } as const;

function TipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-md">
      <div className="mb-1 font-medium text-ink">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 text-ink-2">
          {r.color && <span className="size-2 rounded-sm" style={{ background: r.color }} />}
          <span className="flex-1">{r.label}</span>
          <span className="mono text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

const SERIES = [
  { key: "reviews", label: "Reseñas", color: "var(--s1)" },
  { key: "navigation", label: "Navegación", color: "var(--s2)" },
  { key: "auth", label: "Autenticación", color: "var(--s3)" },
] as const;

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: i.color }} />{i.label}</span>
      ))}
    </div>
  );
}

/** Actividad por hora (barras apiladas, 3 series categóricas en orden fijo). */
export function EventsChart({ data }: { data: { t: string; reviews: number; navigation: number; auth: number }[] }) {
  const fmt = (t: string) => new Date(t).toLocaleString("es-EC", { timeZone: "America/Guayaquil", day: "2-digit", hour: "2-digit" });
  return (
    <div>
      <Legend items={SERIES.map((s) => ({ label: s.label, color: s.color }))} />
      <div className="mt-3 h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="t" tickFormatter={fmt} interval="preserveStartEnd" minTickGap={40} {...axis} />
            <YAxis allowDecimals={false} {...axis} />
            <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload, label }) =>
              active && payload?.length ? <TipBox title={fmt(String(label))} rows={SERIES.map((s) => ({ label: s.label, color: s.color, value: String(payload.find((p) => p.dataKey === s.key)?.value ?? 0) }))} /> : null} />
            {SERIES.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} stackId="a" fill={s.color} stroke="var(--surface)" strokeWidth={1} radius={i === SERIES.length - 1 ? [3, 3, 0, 0] : 0} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const lvlOf = (x: number) => (x >= 85 ? "critical" : x >= 60 ? "high" : x >= 40 ? "medium" : x >= 20 ? "low" : "none");
const LVL_TXT: Record<string, string> = { none: "Sin prioridad", low: "Baja", medium: "Media", high: "Alta", critical: "Crítica" };

/** Distribución del IPR con bandas de prioridad (Figura 5). */
export function IprHistogram({ bins }: { bins: { bin: string; from: number; n: number }[] }) {
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={bins} margin={{ top: 4, right: 4, bottom: 0, left: -20 }} barCategoryGap={3}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="from" tickFormatter={(v) => String(v)} {...axis} />
          <YAxis allowDecimals={false} {...axis} />
          <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const b = payload[0].payload as { bin: string; from: number; n: number };
            return <TipBox title={`IPR ${b.bin}`} rows={[{ label: LVL_TXT[lvlOf(b.from)], value: `${b.n} reseñas`, color: `var(--lvl-${lvlOf(b.from)})` }]} />;
          }} />
          <Bar dataKey="n" radius={[4, 4, 0, 0]}>
            {bins.map((b) => <Cell key={b.bin} fill={`var(--lvl-${lvlOf(b.from + 5)})`} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Contribuciones βⱼ·x̃ⱼ al predictor z (barras divergentes: rojo aumenta, azul reduce). */
export function ContributionChart({ data }: { data: { label: string; contribution: number; value: number | null }[] }) {
  const sorted = [...data].sort((a, b) => b.contribution - a.contribution);
  return (
    <div style={{ height: Math.max(180, sorted.length * 30) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={sorted} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 8 }} barCategoryGap={4}>
          <CartesianGrid horizontal={false} stroke="var(--grid)" />
          <XAxis type="number" {...axis} />
          <YAxis type="category" dataKey="label" width={190} {...axis} tick={{ fill: "var(--text-2)", fontSize: 11 }} />
          <ReferenceLine x={0} stroke="var(--text-3)" />
          <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as { label: string; contribution: number; value: number | null };
            return <TipBox title={d.label} rows={[{ label: "valor xⱼ", value: d.value === null ? "faltante" : d.value.toFixed(3) }, { label: "aporte a z", value: (d.contribution > 0 ? "+" : "") + d.contribution.toFixed(3) }]} />;
          }} />
          <Bar dataKey="contribution" radius={4}>
            {sorted.map((d) => <Cell key={d.label} fill={d.contribution >= 0 ? "var(--lvl-critical)" : "var(--s1)"} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Ritmo horario (franja secuencial, un solo tono). */
export function HourStrip({ hourly }: { hourly: number[] }) {
  const max = Math.max(1, ...hourly);
  return (
    <div>
      <div className="grid grid-cols-12 gap-0.5 sm:grid-cols-24">
        {hourly.map((v, h) => (
          <div key={h} title={`${String(h).padStart(2, "0")}:00 — ${v} eventos`}
            className="h-8 rounded-sm border border-line"
            style={{ background: v ? `color-mix(in oklab, var(--s1) ${Math.round(15 + (v / max) * 85)}%, var(--surface))` : "var(--surface-2)" }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-ink-3 mono"><span>00h</span><span>06h</span><span>12h</span><span>18h</span><span>23h</span></div>
    </div>
  );
}
