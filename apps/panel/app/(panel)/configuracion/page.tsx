import Link from "next/link";
import { Bot, Database, Lock, Network, ShieldCheck, UserCog, Wand2 } from "lucide-react";
import { connectorState, DEFAULT_MAPPING, dialect, get, HUEQUITAS_LARAVEL_MAPPING } from "@huequitas/core";
import { fmtDate, fmtRel, PageHeader, Section, Stat } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { ConnectorForm } from "./connector-form";

export const metadata = { title: "Configuración" };
export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ preset?: string }> }) {
  const { preset } = await searchParams;
  const s = await requireSession();
  const st = await connectorState();
  const imported = Number((await get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE source='huequitas-db'"))?.n ?? 0);
  const importedReviews = Number((await get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE source='huequitas-db' AND type='review.create'"))?.n ?? 0);
  const usePreset = preset === "huequitas";
  const cfg = (usePreset ? { ...HUEQUITAS_LARAVEL_MAPPING, url_masked: st.config?.url_masked } : st.config ?? DEFAULT_MAPPING) as Record<string, unknown>;
  const isAdmin = s.role === "admin";

  return (
    <>
      <PageHeader eyebrow="Configuración" title="Conexión con la base de datos de Huequitas.com"
        description="Importa usuarios y reseñas reales a la cadena de eventos (fuente huequitas-db), con seudonimización HMAC, bóveda cifrada y análisis vía MCP. La conexión es de solo lectura."
        actions={<div className="flex gap-2">
          <Link href="/configuracion/integraciones" className="btn-ghost"><Bot className="size-3.5" />IA y MCP</Link>
          <Link href="/configuracion/cuentas" className="btn-ghost"><UserCog className="size-3.5" />Cuentas</Link>
          <Link href="/configuracion/mi-cuenta" className="btn-ghost"><Lock className="size-3.5" />Mi cuenta</Link>
        </div>} />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Estado" icon={<Database className="size-3.5" />} value={!st.configured ? "Sin configurar" : st.enabled ? "Habilitado" : "Deshabilitado"} hint={st.config ? `${st.config.engine} · ${st.config.host ?? "—"}` : "Defina la conexión abajo"} />
        <Stat label="Red" icon={<Network className="size-3.5" />} value={st.config?.private_network ? "Privada" : st.configured ? "Pública" : "—"} hint={st.config?.host?.endsWith(".railway.internal") ? "Red privada de Railway (*.railway.internal)" : st.config?.private_network ? "Equipo local" : "Use TLS y un usuario de solo lectura"} />
        <Stat label="Última sincronización" value={st.last_sync_at ? fmtRel(st.last_sync_at) : "Nunca"} hint={st.last_status ? `${st.last_status} · ${fmtDate(st.last_sync_at, true)}` : undefined} />
        <Stat label="Importado a la cadena" icon={<ShieldCheck className="size-3.5" />} value={imported.toLocaleString("es-EC")} hint={`${importedReviews.toLocaleString("es-EC")} reseñas · repositorio ${dialect() === "pg" ? "PostgreSQL" : "SQLite"}`} />
      </div>

      <Section title="Origen de datos y mapeo de columnas" description={isAdmin ? "Solo los administradores pueden modificar la conexión. La cadena de conexión se guarda cifrada con AES-256-GCM y nunca se muestra completa." : "Vista de solo lectura (rol analista)."}>
        {isAdmin && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[4px] border border-line bg-surface-2 px-3 py-2 text-xs">
            <Wand2 className="size-3.5" />
            <span>{usePreset ? "Mapeo de la aplicación Huequitas.com (Laravel + MySQL) cargado: pegue la cadena mysql:// y pulse Guardar." : "¿La BD es la de la aplicación Huequitas.com (Laravel/MySQL: users, reviews, businesses)?"}</span>
            {!usePreset && <Link href="/configuracion?preset=huequitas" className="btn-ghost h-7 px-2 text-xs">Usar mapeo Huequitas.com</Link>}
            {process.env.HUEQUITAS_DB_URL && <span className="text-ink-3">· Cadena provista por la variable HUEQUITAS_DB_URL (no se muestra)</span>}
          </div>
        )}
        <ConnectorForm key={usePreset ? "preset" : "stored"} cfg={cfg} enabled={st.enabled || usePreset} readOnly={!isAdmin} />
      </Section>

      <Section className="mt-4" title="Cómo fluyen los datos reales">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink-2">
          <li>El panel abre una sesión <strong>READ ONLY</strong> contra la BD de Huequitas.com (idealmente por la red privada de Railway) y lee por lotes con un cursor (fecha, id).</li>
          <li>Cada usuario entra como <span className="mono">auth.register</span> con su fecha de alta real; cada reseña como <span className="mono">review.create</span>, y sus cambios como <span className="mono">review.edit</span> / <span className="mono">review.delete</span> (preservación de versiones).</li>
          <li>Los identificadores se seudonimizan (HMAC-SHA256), el nombre y correo se cifran en la bóveda y cada evento se encadena con SHA-256 (Ec. 7–8). La importación es idempotente.</li>
          <li>El servicio analítico consulta <strong>solo vía MCP</strong> y calcula x₁…x₉ (prep-v2, Ec. 10–23), el IPR (Ec. 26) y las alertas; la IA propone dictámenes que pasan a revisión humana.</li>
          <li>Los datos importados no traen telemetría de composición: x₆ queda como <em>faltante</em> (no cero) hasta instalar <span className="mono">tracker.js</span> en la plataforma.</li>
        </ol>
      </Section>
    </>
  );
}
