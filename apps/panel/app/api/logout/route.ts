import { destroySession, getSession } from "@/lib/auth";
import { recordCustody } from "@huequitas/core";

export async function POST() {
  const s = await getSession();
  if (s) await recordCustody(null, null, s.user, "cierre_sesion", "Salida del panel (token revocado)");
  await destroySession();
  // Redirección relativa: correcta detrás del proxy de Railway
  return new Response(null, { status: 303, headers: { Location: "/login" } });
}
