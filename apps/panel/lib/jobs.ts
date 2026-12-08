import "server-only";
import { analyzePending } from "@huequitas/analyzer";
import { anchorIfDue, connectorEnabled, expireEnforcements, monitoringSnapshotIfDue, priorityMaintenance, recordCustody, syncHuequitas } from "@huequitas/core";

/**
 * Trabajos de fondo del panel:
 *  - Análisis de reseñas pendientes vía MCP (no bloquea la respuesta HTTP).
 *  - Sincronización periódica con la BD de Huequitas.com según la configuración guardada.
 * Un único trabajo de cada tipo a la vez por proceso.
 */
let analyzing: Promise<void> | null = null;

export function runAnalysisInBackground(actor: string): string {
  if (analyzing) return "Ya hay un análisis en curso; las reseñas nuevas se incluirán.";
  analyzing = (async () => {
    let total = 0, alerts = 0;
    try {
      // Lotes sucesivos hasta vaciar la cola de pendientes
      for (let round = 0; round < 50; round++) {
        const res = await analyzePending({ limit: 200 });
        const ok = res.filter((r) => r.ok);
        total += ok.length;
        alerts += ok.filter((r) => ["medium", "high", "critical"].includes(r.record!.priority_level)).length;
        if (res.length < 200) break;
      }
      await recordCustody(null, null, actor, "ejecucion_analisis", "Análisis automático tras sincronización", { analyzed: total, alerts });
    } catch (e) {
      console.error("[jobs] análisis", (e as Error).message);
    } finally {
      analyzing = null;
    }
  })();
  return "Análisis vía MCP iniciado en segundo plano; los resultados aparecerán en Alertas.";
}

let timer: NodeJS.Timeout | null = null;

export function startScheduler() {
  if (timer || process.env.DISABLE_SCHEDULER === "1") return;
  const tick = async () => {
    // Vencimiento de cuarentenas de moderación (restaura las reseñas en Huequitas.com)
    await expireEnforcements().catch((e) => console.error("[jobs] moderación", (e as Error).message));
    // Anclaje externo RFC 3161 de las cadenas (cada ANCHOR_INTERVAL_HOURS si hubo cambios) y monitoreo diario del modelo
    await anchorIfDue().catch((e) => console.error("[jobs] anclaje", (e as Error).message));
    await monitoringSnapshotIfDue().catch((e) => console.error("[jobs] monitoreo", (e as Error).message));
    await priorityMaintenance().catch((e) => console.error("[jobs] reevaluación", (e as Error).message));
    try {
      const c = await connectorEnabled();
      if (!c.enabled || c.auto_sync_minutes <= 0) return;
      const due = !c.last_sync_at || Date.now() - Date.parse(c.last_sync_at) >= c.auto_sync_minutes * 60_000;
      if (!due) return;
      const r = await syncHuequitas("sincronizador-automatico");
      if (c.auto_analyze && r.reviews_created + r.reviews_edited > 0) runAnalysisInBackground("sincronizador-automatico");
    } catch (e) {
      console.error("[jobs] sincronización", (e as Error).message);
    }
  };
  timer = setInterval(tick, 60_000);
  timer.unref?.();
  setTimeout(tick, 15_000).unref?.();
}
