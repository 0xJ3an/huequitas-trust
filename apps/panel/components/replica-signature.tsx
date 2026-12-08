import { Hash } from "./ui";

const SYMBOLS: Record<string, string> = { R: "Registro", L: "Login", O: "Logout", P: "Página", S: "Búsqueda", B: "Ver negocio", F: "Abrir formulario", C: "Publicar", E: "Editar", D: "Eliminar" };
const BANDS = ["< 2 s", "< 10 s", "< 30 s", "< 2 min", "< 10 min", "≥ 10 min"];

interface Sig { sequences: string[]; review_sequence: string | null; timing: number[]; hour_profile: number[]; compose: { pasted_ratio: number; mean_cps: number | null }; signature_hash: string }

/** Huella conductual: secuencia codificada, ritmo entre acciones y composición. */
export function ReplicaSignature({ signature }: { signature: Sig }) {
  const seq = signature.review_sequence ?? signature.sequences[0] ?? "";
  return (
    <div className="space-y-3">
      <div>
        <div className="label mb-1.5">Huella conductual de la cuenta</div>
        <div className="flex flex-wrap gap-1">
          {seq.split("").map((c, i) => (
            <span key={i} title={SYMBOLS[c]} className="mono grid h-7 min-w-7 place-items-center rounded-[2px] border border-line-strong bg-surface-2 px-1 text-[12px] font-semibold"
              style={c === "C" ? { borderColor: "var(--lvl-critical)", color: "var(--lvl-critical)" } : undefined}>{c}</span>
          ))}
        </div>
        <div className="mt-1 text-[10.5px] text-ink-3">{seq.split("").map((c) => SYMBOLS[c] ?? c).join(" → ")}</div>
      </div>
      <div>
        <div className="label mb-1.5">Ritmo entre acciones</div>
        <div className="space-y-1">
          {signature.timing.map((v, i) => (
            <div key={i} className="grid grid-cols-[60px_1fr_36px] items-center gap-2 text-[11px]">
              <span className="mono text-ink-3">{BANDS[i]}</span>
              <div className="h-1.5 rounded-[1px] bg-surface-3"><div className="h-full rounded-[1px]" style={{ width: `${v * 100}%`, background: "var(--s1)" }} /></div>
              <span className="mono text-right text-ink-2">{Math.round(v * 100)}%</span>
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 text-[11.5px]">
        <div className="rounded-[3px] bg-surface-2 p-2"><div className="text-ink-3">Reseñas pegadas</div><div className="mono">{Math.round(signature.compose.pasted_ratio * 100)}%</div></div>
        <div className="rounded-[3px] bg-surface-2 p-2"><div className="text-ink-3">Velocidad media</div><div className="mono">{signature.compose.mean_cps ?? "n/d"} car/s</div></div>
      </div>
      <div className="text-[10.5px] text-ink-3">hash de la huella <Hash value={signature.signature_hash} n={20} /></div>
    </div>
  );
}
