/** Piezas visuales del panel del modelo: tablas de pliegues, barras de distribución y fiabilidad. */
import type { CvSummary } from "@huequitas/core";

export const fx = (v: number | null | undefined, d = 3) => (v === null || v === undefined ? "—" : v.toFixed(d).replace(".", ","));

export function FoldTable({ s }: { s: CvSummary }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-xs">
        <thead className="border-b border-line text-left text-ink-3">
          <tr>{["Pliegue", "Entren.", "Prueba", "Pos.", "AUC", "F1", "Precisión", "Sensib.", "Brier", "ECE"].map((h) => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {s.folds.map((f) => (
            <tr key={f.fold}>
              <td className="px-2 py-1.5">{f.fold}</td>
              <td className="mono px-2 py-1.5">{f.n_train}</td><td className="mono px-2 py-1.5">{f.n_test}</td><td className="mono px-2 py-1.5">{f.positives_test}</td>
              <td className="mono px-2 py-1.5">{fx(f.auc)}</td><td className="mono px-2 py-1.5">{fx(f.f1)}</td><td className="mono px-2 py-1.5">{fx(f.precision)}</td>
              <td className="mono px-2 py-1.5">{fx(f.recall)}</td><td className="mono px-2 py-1.5">{fx(f.brier)}</td><td className="mono px-2 py-1.5">{fx(f.ece)}</td>
            </tr>
          ))}
          <tr className="bg-surface-2/60 font-medium">
            <td className="px-2 py-1.5">Media ± DE</td><td colSpan={3} />
            <td className="mono px-2 py-1.5">{fx(s.mean.auc)} ± {fx(s.sd.auc)}</td><td className="mono px-2 py-1.5">{fx(s.mean.f1)} ± {fx(s.sd.f1)}</td>
            <td className="mono px-2 py-1.5">{fx(s.mean.precision)}</td><td className="mono px-2 py-1.5">{fx(s.mean.recall)}</td><td className="mono px-2 py-1.5">{fx(s.mean.brier)}</td><td className="mono px-2 py-1.5">{fx(s.mean.ece)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** Dos distribuciones en 10 intervalos [0,1]: referencia (contorno) y actual (relleno). */
export function DistBars({ reference, current, height = 36 }: { reference: number[]; current: number[]; height?: number }) {
  const max = Math.max(...reference, ...current, 0.0001);
  return (
    <div className="flex items-end gap-[2px]" style={{ height }} aria-label="Distribución: referencia vs. actual">
      {reference.map((r, i) => (
        <div key={i} className="relative flex-1" style={{ height: "100%" }} title={`[${i / 10}, ${(i + 1) / 10}) ref ${(r * 100).toFixed(1)} % · actual ${((current[i] ?? 0) * 100).toFixed(1)} %`}>
          <div className="absolute inset-x-0 bottom-0 rounded-[1px] bg-accent/70" style={{ height: `${((current[i] ?? 0) / max) * 100}%` }} />
          <div className="absolute inset-x-0 bottom-0 rounded-[1px] border border-[var(--text-3)]" style={{ height: `${(r / max) * 100}%` }} />
        </div>
      ))}
    </div>
  );
}

export function Reliability({ rows }: { rows: { bin: string; predicted: number; observed: number; n: number }[] }) {
  return (
    <div className="space-y-1">
      {rows.map((r) => (
        <div key={r.bin} className="grid grid-cols-[64px_1fr_1fr_36px] items-center gap-2 text-[11px]">
          <span className="mono text-ink-3">{r.bin}</span>
          <div className="h-2 rounded bg-surface-3"><div className="h-2 rounded bg-accent" style={{ width: `${r.predicted * 100}%` }} title={`predicho ${fx(r.predicted)}`} /></div>
          <div className="h-2 rounded bg-surface-3"><div className="h-2 rounded" style={{ width: `${r.observed * 100}%`, background: "var(--good)" }} title={`observado ${fx(r.observed)}`} /></div>
          <span className="mono text-right text-ink-3">{r.n}</span>
        </div>
      ))}
      <div className="grid grid-cols-[64px_1fr_1fr_36px] gap-2 text-[10px] text-ink-3"><span /><span>predicho</span><span>observado</span><span className="text-right">n</span></div>
    </div>
  );
}

const DRIFT_COLOR: Record<string, string> = { estable: "var(--good)", moderada: "var(--lvl-high)", significativa: "var(--lvl-critical)" };
export function DriftBadge({ status }: { status: string }) {
  const c = DRIFT_COLOR[status] ?? "var(--text-3)";
  return <span className="inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-0.5 text-[10.5px]" style={{ color: c, borderColor: c }}><span className="size-1.5 rounded-full" style={{ background: c }} />{status}</span>;
}

const GRADE_COLOR: Record<string, string> = { A: "var(--good)", B: "var(--accent)", C: "var(--lvl-high)", D: "var(--lvl-critical)" };
const GRADE_TEXT: Record<string, string> = { A: "Sólida", B: "Adecuada", C: "Limitada", D: "Insuficiente" };
export function EvidenceGrade({ grade, score, compact = false }: { grade: string; score?: number; compact?: boolean }) {
  const c = GRADE_COLOR[grade] ?? "var(--text-3)";
  return (
    <span title={`Calidad de la evidencia: ${GRADE_TEXT[grade] ?? grade}${score !== undefined ? ` (${fx(score, 2)})` : ""}`}
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-[3px] border px-1.5 py-0.5 text-[10.5px]" style={{ color: c, borderColor: c }}>
      <b>{grade}</b>{!compact && <span>{GRADE_TEXT[grade]}</span>}
    </span>
  );
}
