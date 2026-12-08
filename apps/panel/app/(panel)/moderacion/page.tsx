import { Ban, Clock, Gavel, ShieldCheck } from "lucide-react";
import { enforcementReadiness, enforcementStats, listEnforcement } from "@huequitas/core";
import { PageHeader, Section, Stat } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { ActionList } from "./list";
import { SettingsForm } from "./forms";

export const metadata = { title: "Moderación" };
export const dynamic = "force-dynamic";

export default async function ModerationPage() {
  const s = await requireSession();
  const isAdmin = s.role === "admin";
  const [ready, stats, queue, recent] = await Promise.all([
    enforcementReadiness(), enforcementStats(),
    listEnforcement({ status: ["proposed", "pending_approval"] }),
    listEnforcement({ status: ["applied", "simulated", "failed", "reverted", "expired", "rejected"], limit: 60 }),
  ]);
  const b = stats.by_status;
  return (
    <>
      <PageHeader eyebrow="Respuesta" title="Moderación en Huequitas.com"
        description="Acciones reales sobre reseñas y cuentas de la plataforma, proporcionales a la evidencia: la IA solo propone, un humano decide; control dual para medidas graves, estado previo cifrado para revertir y registro de cada paso en la cadena de custodia." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Modo" icon={<Gavel className="size-3.5" />} value={ready.settings.mode === "live" ? "Ejecución real" : "Simulación"} hint={ready.settings.mode === "live" ? `Escribe con ${ready.write_source}` : "Lee el estado real; no escribe"} />
        <Stat label="Pendientes" icon={<Clock className="size-3.5" />} value={(b.proposed ?? 0) + (b.pending_approval ?? 0)} hint={`${b.proposed ?? 0} propuesta(s) de IA · ${b.pending_approval ?? 0} por aprobar`} />
        <Stat label="Medidas activas" icon={<Ban className="size-3.5" />} value={b.applied ?? 0} hint={Object.entries(stats.active).map(([k, v]) => `${k}: ${v}`).join(" · ") || "ninguna"} />
        <Stat label="Revertidas / vencidas" icon={<ShieldCheck className="size-3.5" />} value={(b.reverted ?? 0) + (b.expired ?? 0)} hint={`${ready.admins} administrador(es) · control dual ${ready.settings.dual_control ? "activo" : "inactivo"}`} />
      </div>
      {ready.settings.dual_control && ready.admins < 2 && (
        <p className="mb-4 rounded-[4px] border border-[var(--lvl-medium)]/50 px-3 py-2 text-xs">Solo hay {ready.admins} administrador activo: las acciones que exigen control dual quedarán pendientes hasta aprobar otra cuenta administradora (Configuración › Cuentas).</p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Cola de aprobación" description="Propuestas de la IA y solicitudes que requieren un administrador">
          <ActionList actions={queue} isAdmin={isAdmin} me={s.user} showCase />
        </Section>
        <Section title="Historial reciente">
          <ActionList actions={recent} isAdmin={isAdmin} me={s.user} showCase />
        </Section>
      </div>
      <Section className="mt-4" title="Política y conexión de escritura" description={isAdmin ? "Por defecto todo es simulación. La ejecución real usa sentencias en lista blanca que deben afectar exactamente una fila." : "Solo los administradores pueden cambiar la configuración."}>
        {isAdmin ? <SettingsForm s={ready.settings as never} canLive={ready.can_go_live} writeSource={ready.write_source} /> : <p className="text-xs text-ink-3">Modo actual: {ready.settings.mode}.</p>}
        <div className="mt-4 grid gap-2 text-xs text-ink-2 md:grid-cols-2">
          <div className="rounded-[4px] border border-line p-2.5"><span className="font-medium">Cuarentena de reseña</span> — nivel alto/crítico o decisión humana de sospecha; máx. {ready.settings.quarantine_max_days} días; se restaura sola al vencer.</div>
          <div className="rounded-[4px] border border-line p-2.5"><span className="font-medium">Ocultar reseña · retirar permiso de reportar</span> — requiere «Manipulación confirmada» por revisión humana.</div>
          <div className="rounded-[4px] border border-line p-2.5"><span className="font-medium">Suspender cuenta</span> — requiere manipulación confirmada; más de {ready.settings.dual_control_days} días exige control dual; máx. {ready.settings.suspend_max_days} días; vence sola (banned_until).</div>
          <div className="rounded-[4px] border border-line p-2.5"><span className="font-medium">Acciones de campaña</span> — todos los casos ≥ media sobre el mismo negocio en ±24 h (x₇); siempre con control dual.</div>
        </div>
      </Section>
    </>
  );
}
