import { revalidatePath } from "next/cache";
import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import { EVENT_CATALOG, recentEvents, recordCustody, verifyEventChain } from "@huequitas/core";
import { requireSession } from "@/lib/auth";
import { LiveEvents } from "@/components/live-events";
import { fmtDate, Hash, PageHeader, Section } from "@/components/ui";
import { PipelineActions } from "@/components/pipeline-actions";

export const metadata = { title: "Eventos en vivo" };

async function verify() {
  "use server";
  const s = await requireSession();
  const r = await verifyEventChain();
  await recordCustody(null, null, s.user, "verificacion_cadena", "Verificación manual de integridad", r);
  revalidatePath("/eventos");
}

export default async function EventsPage() {
  const chain = await verifyEventChain();
  const initial = await recentEvents(80) as never[];
  return (
    <>
      <PageHeader title="Eventos en vivo" description="Registro append-only: cada evento incluye el hash SHA-256 del anterior. Alterar cualquier registro rompe la cadena desde ese punto." actions={<PipelineActions allowSimulation={process.env.PANEL_ENV !== "production"} />} />
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <div className="card flex items-start gap-3 p-4 lg:col-span-1">
          {chain.ok ? <ShieldCheck className="mt-0.5 size-6" style={{ color: "var(--good)" }} /> : <XCircle className="mt-0.5 size-6" style={{ color: "var(--lvl-critical)" }} />}
          <div className="min-w-0 flex-1">
            <div className="font-medium">{chain.ok ? "Cadena íntegra" : `Cadena rota en seq ${chain.first_broken_seq}`}</div>
            <div className="mt-0.5 text-xs text-ink-3">{chain.checked} eventos verificados · {fmtDate(chain.verified_at, true)}</div>
            <div className="mt-1 text-xs">Cabeza: <Hash value={chain.head_hash} n={24} /></div>
            <form action={verify} className="mt-3"><button className="btn-ghost py-1.5"><CheckCircle2 className="size-4" />Verificar ahora</button></form>
          </div>
        </div>
        <Section className="lg:col-span-2" title="Matriz de eventos forenses (Tabla 21)" description="Catálogo versionado evt-v1">
          <div className="grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
            {Object.entries(EVENT_CATALOG).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2"><span className="mono text-ink-2">{k}</span><span className="truncate text-right text-ink-3">{v.forense}</span></div>
            ))}
          </div>
        </Section>
      </div>
      <LiveEvents initial={initial} />
    </>
  );
}
