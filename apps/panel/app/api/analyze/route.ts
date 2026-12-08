import { NextResponse } from "next/server";
import { analyzePending } from "@huequitas/analyzer";
import { recordCustody } from "@huequitas/core";
import { getSession } from "@/lib/auth";

export const maxDuration = 300;

/** Dispara el servicio analítico: lee SOLO vía servidor MCP (token del servicio analítico). */
export async function POST() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  try {
    const results = await analyzePending({ limit: 200 });
    const ok = results.filter((r) => r.ok);
    const alerts = ok.filter((r) => ["medium", "high", "critical"].includes(r.record!.priority_level)).length;
    await recordCustody(null, null, s.user, "ejecucion_analisis", "Análisis manual desde el panel", { analyzed: ok.length, alerts });
    return NextResponse.json({ message: ok.length ? `${ok.length} reseña(s) analizada(s) · ${alerts} con prioridad ≥ media` : "No hay reseñas pendientes", results: results.length });
  } catch (e) {
    const msg = (e as Error).message;
    return NextResponse.json({ error: /fetch failed|ECONNREFUSED/.test(msg) ? "Servidor MCP no disponible (npm run dev:mcp)" : msg }, { status: 502 });
  }
}
