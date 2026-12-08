import { NextResponse } from "next/server";
import { recordCustody, simulateLiveBurst } from "@huequitas/core";
import { getSession } from "@/lib/auth";

/** Genera una sesión de actividad en el entorno controlado (escenario "en vivo"). */
export async function POST() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  // En producción no se mezclan datos sintéticos con datos reales
  if (process.env.PANEL_ENV === "production") return NextResponse.json({ error: "Simulación deshabilitada en producción" }, { status: 403 });
  const r = await simulateLiveBurst();
  await recordCustody(null, null, s.user, "simulacion", "Generación de actividad de prueba en entorno controlado", r);
  return NextResponse.json({ message: `Sesión simulada: ${r.events} eventos (${r.suspicious ? "patrón sospechoso" : "patrón legítimo"})` });
}
