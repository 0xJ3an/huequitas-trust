"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Play, RefreshCw, Zap } from "lucide-react";

export function PipelineActions({ allowSimulation = true }: { allowSimulation?: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();

  async function call(path: string, label: string) {
    setBusy(label); setMsg(null);
    try {
      const r = await fetch(path, { method: "POST" });
      const j = await r.json();
      setMsg(r.ok ? j.message : `Error: ${j.error}`);
      start(() => router.refresh());
    } catch (e) { setMsg(`Error: ${(e as Error).message}`); }
    finally { setBusy(null); }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {msg && <span className="text-xs text-ink-2" role="status">{msg}</span>}
      {allowSimulation && (
        <button className="btn-ghost" disabled={!!busy} onClick={() => call("/api/simulate", "sim")}>
          <Zap className="size-4" />{busy === "sim" ? "Generando…" : "Simular actividad"}
        </button>
      )}
      <button className="btn-primary" disabled={!!busy} onClick={() => call("/api/analyze", "ana")}>
        {busy === "ana" ? <RefreshCw className="size-4 animate-spin" /> : <Play className="size-4" />}
        {busy === "ana" ? "Analizando vía MCP…" : "Analizar pendientes"}
      </button>
    </div>
  );
}
