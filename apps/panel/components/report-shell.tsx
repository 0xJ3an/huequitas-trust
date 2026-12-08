import { ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { PrintButton } from "./print-button";

export interface ReportHeader {
  report_type: string; generator: string; generated_at: string; generated_at_local: string; generated_by: string;
  chain_verification: { ok: boolean; events_checked: number; head_hash: string };
  model: { model_version: string; threshold_version: string }; notice: string;
}

export function ReportShell({ title, subtitle, header, hash, children, back }: { title: string; subtitle: ReactNode; header: ReportHeader; hash: string; children: ReactNode; back: string }) {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-8 print:max-w-none print:p-0">
      <div className="mb-6 flex items-center justify-between no-print">
        <a href={back} className="text-sm text-accent hover:underline">← Volver al panel</a>
        <PrintButton />
      </div>
      <article className="card p-6 sm:p-10 print:border-0 print:p-0">
        <header className="flex flex-col gap-4 border-b border-line pb-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink text-bg"><ShieldCheck className="size-5" /></div>
            <div>
              <div className="label">Huequitas Trust · Informe forense</div>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight">{title}</h1>
              <div className="mt-1 text-sm text-ink-2">{subtitle}</div>
            </div>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs sm:text-right">
            <dt className="text-ink-3">Generado</dt><dd className="mono">{header.generated_at_local} (UTC−5)</dd>
            <dt className="text-ink-3">UTC</dt><dd className="mono">{header.generated_at}</dd>
            <dt className="text-ink-3">Por</dt><dd>{header.generated_by}</dd>
            <dt className="text-ink-3">Modelo</dt><dd className="mono">{header.model.model_version} · {header.model.threshold_version}</dd>
          </dl>
        </header>
        <div className="space-y-8 py-6">{children}</div>
        <footer className="space-y-2 border-t border-line pt-4 text-xs text-ink-3">
          <p>{header.notice}</p>
          <p>Cadena de eventos {header.chain_verification.ok ? "íntegra" : "NO íntegra"} al generar ({header.chain_verification.events_checked} eventos, cabeza <span className="mono">{header.chain_verification.head_hash}</span>).</p>
          <p>Integridad del informe (SHA-256 del contenido canónico): <span className="mono break-all text-ink-2">{hash}</span></p>
          <p>Generador {header.generator}. Tratamiento conforme a LOPDP (Ecuador): identificadores seudonimizados, finalidad de revisión de integridad.</p>
        </footer>
      </article>
    </main>
  );
}

export function RSection({ title, children }: { title: string; children: ReactNode }) {
  return <section><h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-3">{title}</h2>{children}</section>;
}
