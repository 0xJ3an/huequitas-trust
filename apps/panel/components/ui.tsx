import { AlertOctagon, AlertTriangle, CircleDot, Info, MinusCircle } from "lucide-react";
import type { ReactNode } from "react";

export type Level = "none" | "low" | "medium" | "high" | "critical";
export const LEVELS: Level[] = ["none", "low", "medium", "high", "critical"];
export const LEVEL_TEXT: Record<Level, string> = { none: "Sin prioridad", low: "Baja", medium: "Media", high: "Alta", critical: "Crítica" };
const LEVEL_ICON = { none: MinusCircle, low: Info, medium: CircleDot, high: AlertTriangle, critical: AlertOctagon };

/** Nivel de prioridad: color de estado + icono + texto (nunca solo color). */
export function LevelBadge({ level, ipr, size = "sm" }: { level: Level | string; ipr?: number; size?: "sm" | "md" }) {
  const l = (LEVELS.includes(level as Level) ? level : "none") as Level;
  const Icon = LEVEL_ICON[l];
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[2px] border font-semibold uppercase tracking-wide ${size === "md" ? "px-2.5 py-1 text-[11.5px]" : "px-1.5 py-0.5 text-[10.5px]"}`}
      style={{ borderColor: `color-mix(in oklab, var(--lvl-${l}) 55%, transparent)`, background: `color-mix(in oklab, var(--lvl-${l}) 14%, transparent)`, color: "var(--text)" }}
    >
      <Icon className={size === "md" ? "size-3.5" : "size-3"} style={{ color: `var(--lvl-${l})` }} aria-hidden />
      {LEVEL_TEXT[l]}
      {ipr !== undefined && <span className="mono font-normal text-ink-2">{ipr.toFixed(1)}</span>}
    </span>
  );
}

/** Barra de IPR/IRU 0–100 con marcas de umbral (escala de la Figura 5). */
export function ScoreBar({ value, label }: { value: number; label?: string }) {
  const lvl: Level = value >= 85 ? "critical" : value >= 60 ? "high" : value >= 40 ? "medium" : value >= 20 ? "low" : "none";
  return (
    <div className="w-full" aria-label={`${label ?? "Puntaje"} ${value.toFixed(1)} de 100`}>
      <div className="relative h-1.5 w-full overflow-hidden rounded-[1px] bg-surface-3">
        <div className="h-full" style={{ width: `${Math.max(2, value)}%`, background: `var(--lvl-${lvl})` }} />
        {[20, 40, 60, 85].map((t) => (
          <span key={t} className="absolute top-0 h-full w-px bg-surface" style={{ left: `${t}%` }} />
        ))}
      </div>
    </div>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="label mb-1 text-accent">{eyebrow}</div>}
        <h1 className="text-lg font-semibold tracking-tight sm:text-xl">{title}</h1>
        {description && <p className="mt-1 max-w-4xl text-[12.5px] text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 no-print">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="card relative overflow-hidden px-3.5 py-3">
      <div className="flex items-center justify-between">
        <span className="label">{label}</span>
        {icon && <span className="text-ink-3">{icon}</span>}
      </div>
      <div className="mono mt-1.5 text-[22px] font-semibold leading-none tracking-tight">{value}</div>
      {hint && <div className="mt-1.5 text-[11.5px] text-ink-3">{hint}</div>}
    </div>
  );
}

export function Section({ title, description, children, actions, className = "", flush = false }: { title: string; description?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`card min-w-0 ${className}`}>
      <header className="flex items-center justify-between gap-3 border-b border-line bg-surface-2/60 px-3.5 py-2">
        <div className="min-w-0">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink">{title}</h2>
          {description && <p className="mt-0.5 truncate text-[11.5px] text-ink-3">{description}</p>}
        </div>
        {actions}
      </header>
      <div className={flush ? "" : "p-3.5"}>{children}</div>
    </section>
  );
}

export function Hash({ value, n = 12 }: { value: string | null | undefined; n?: number }) {
  if (!value) return <span className="text-ink-3">—</span>;
  return <span className="mono text-xs text-ink-2" title={value}>{value.length > n + 2 ? `${value.slice(0, n)}…` : value}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-[3px] border border-dashed border-line-strong px-4 py-8 text-center text-[13px] text-ink-3">{children}</div>;
}

const TZ = "America/Guayaquil";
export function fmtDate(iso: string | null | undefined, withSeconds = false) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("es-EC", { timeZone: TZ, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", ...(withSeconds ? { second: "2-digit" } : {}) });
}
export function fmtRel(iso: string | null | undefined) {
  if (!iso) return "—";
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "hace segundos";
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  return `hace ${Math.floor(s / 86400)} d`;
}

export const STATUS_TEXT: Record<string, string> = { open: "Abierta", reopened: "Reabierta", in_review: "En revisión", closed: "Cerrada" };
