import { NextResponse, type NextRequest } from "next/server";
import { investigateCase } from "@huequitas/analyzer";
import { recordCustody } from "@huequitas/core";
import { getSession } from "@/lib/auth";

export const maxDuration = 300;

/** Lanza el agente investigador (vía MCP) sobre un caso. El resultado solo llega a la cola de revisión. */
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { case_id } = (await req.json().catch(() => ({}))) as { case_id?: string };
  if (!case_id || !/^CASE-[A-F0-9]{10}$/.test(case_id)) return NextResponse.json({ error: "case_id inválido" }, { status: 400 });
  try {
    await recordCustody(case_id, null, s.user, "investigacion_ia_solicitada", "Solicitud de investigación asistida por IA vía MCP");
    const r = await investigateCase(case_id);
    return NextResponse.json(r);
  } catch (e) {
    const msg = (e as Error).message;
    return NextResponse.json({ error: /fetch failed|ECONNREFUSED/.test(msg) ? "Servidor MCP no disponible (npm run dev:mcp)" : msg }, { status: 502 });
  }
}
