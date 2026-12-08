"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bot, CheckCircle2, Loader2, XCircle } from "lucide-react";

interface Trace { step: number; tool: string; ok: boolean; summary: string; ms: number }
interface Outcome { mode: string; model: string | null; accepted: boolean; investigation_id: string | null; attempts: number; violations: { rule: string; message: string }[]; trace: Trace[]; error?: string }

export function InvestigateButton({ caseId }: { caseId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Outcome | null>(null);

  async function run() {
    setBusy(true); setOut(null);
    const r = await fetch("/api/investigate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ case_id: caseId }) });
    const j = (await r.json()) as Outcome;
    setOut(r.ok ? j : { ...j, trace: [], violations: [], accepted: false } as Outcome);
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <button onClick={run} disabled={busy} className="btn-primary w-full justify-center">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Bot className="size-4" />}
        {busy ? "El agente investiga vía MCP…" : "Investigar con IA (MCP)"}
      </button>
      {out?.error && <p className="text-[12px]" style={{ color: "var(--lvl-critical)" }}>{out.error}</p>}
      {out && !out.error && (
        <div className="rounded-[3px] border border-line bg-surface-2 p-2.5">
          <div className="mb-2 flex items-center gap-2 text-[12.5px] font-medium">
            {out.accepted ? <CheckCircle2 className="size-4" style={{ color: "var(--good)" }} /> : <XCircle className="size-4" style={{ color: "var(--lvl-critical)" }} />}
            {out.accepted ? "Dictamen aceptado por las reglas MCP" : "Dictamen rechazado por las reglas MCP"}
            <span className="mono ml-auto text-[10.5px] text-ink-3">{out.mode}{out.model ? ` · ${out.model}` : ""}</span>
          </div>
          <ol className="mono max-h-56 space-y-0.5 overflow-y-auto text-[10.5px]">
            {out.trace.map((t) => (
              <li key={t.step} className="grid grid-cols-[16px_minmax(0,46%)_1fr] gap-1.5"><span className="text-ink-3">{t.step}</span><span className={`truncate ${t.ok ? "text-accent" : "text-[var(--lvl-critical)]"}`} title={t.tool}>{t.tool}</span><span className="truncate text-ink-2" title={t.summary}>{t.summary}</span></li>
            ))}
          </ol>
          {out.violations.map((v, i) => <div key={i} className="mt-1 text-[11px]" style={{ color: "var(--lvl-high)" }}>{v.rule}: {v.message}</div>)}
          {out.investigation_id && <Link href={`/investigaciones/${out.investigation_id}`} className="btn-ghost mt-2 w-full justify-center py-1 text-[12px]">Abrir dictamen {out.investigation_id}</Link>}
        </div>
      )}
    </div>
  );
}
