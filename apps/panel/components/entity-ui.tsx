import Link from "next/link";

const STATE: Record<string, { t: string; c: string; title: string }> = {
  activo: { t: "Activo", c: "var(--good)", title: "Con actividad reciente" },
  inactivo: { t: "Inactivo", c: "var(--text-3)", title: "Sin actividad reciente" },
  suspendido: { t: "Suspendido", c: "var(--lvl-critical)", title: "Cuenta suspendida en Huequitas.com (banned_until)" },
  no_disponible: { t: "No disponible", c: "var(--lvl-high)", title: "El negocio no es visible en Huequitas.com (is_active = 0): sus reseñas ya no se muestran" },
  sin_actividad: { t: "Sin actividad", c: "var(--text-3)", title: "Sin reseñas recientes" },
};

export function StateBadge({ state, days }: { state: string; days?: number | null }) {
  const s = STATE[state] ?? { t: state, c: "inherit", title: "" };
  return (
    <span title={s.title} className="inline-flex items-center gap-1 whitespace-nowrap rounded-[3px] border px-1.5 py-0.5 text-[10.5px]" style={{ color: s.c, borderColor: s.c }}>
      <span className="size-1.5 rounded-full" style={{ background: s.c }} />{s.t}{days !== null && days !== undefined && state !== "activo" ? ` · ${days} d` : ""}
    </span>
  );
}

const REVIEW_STATUS: Record<string, string> = { active: "Publicada", edited: "Editada", deleted: "Eliminada / oculta" };
export function ReviewStatus({ status, businessActive }: { status: string; businessActive: number | null }) {
  return (
    <span className="text-xs">
      <span className={status === "deleted" ? "text-ink-3 line-through" : ""}>{REVIEW_STATUS[status] ?? status}</span>
      {businessActive === 0 && status !== "deleted" && <span className="ml-1 text-[var(--lvl-high)]" title="El negocio no está disponible: la reseña no es visible">· no visible</span>}
    </span>
  );
}

/** IPR del modelo + prioridad operativa (reducida si el negocio no es visible). */
export function OpPriority({ ipr, op }: { ipr: number | null; op: number | null }) {
  if (ipr === null || op === null) return <span className="text-xs text-ink-3">sin analizar</span>;
  return op !== ipr
    ? <span className="mono text-xs" title="Prioridad operativa = IPR × 0,5 porque el negocio no está visible">{op.toFixed(1)} <span className="text-ink-3 line-through">{ipr.toFixed(1)}</span></span>
    : <span className="mono text-xs">{ipr.toFixed(1)}</span>;
}

export function Pager({ page, pages, base, params }: { page: number; pages: number; base: string; params: Record<string, string | undefined> }) {
  if (pages <= 1) return null;
  const href = (p: number) => `${base}?${new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string>, page: String(p) })}`;
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2 text-xs">
      <span className="text-ink-3">Página {page} de {pages}</span>
      <div className="flex gap-1.5">
        {page > 1 ? <Link className="btn-ghost h-7 px-2" href={href(page - 1)}>← Anterior</Link> : null}
        {page < pages ? <Link className="btn-ghost h-7 px-2" href={href(page + 1)}>Siguiente →</Link> : null}
      </div>
    </div>
  );
}
