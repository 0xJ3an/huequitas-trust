import { NextResponse } from "next/server";
import { caseReport, userReport } from "@huequitas/core";
import { getSession } from "@/lib/auth";

export async function GET(_req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { kind, id } = await params;
  let report = null;
  if (kind === "caso" && /^CASE-[A-F0-9]{10}$/.test(id)) report = await caseReport(id, s.user, "Exportación JSON del informe de caso");
  if (kind === "usuario" && /^usr_[a-f0-9]{16}$/.test(id)) report = await userReport(id, s.user, "Exportación JSON del informe de usuario");
  if (!report) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const stamp = report.header.generated_at.replace(/[:.]/g, "-");
  return new NextResponse(JSON.stringify(report, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="informe-${kind}-${id}-${stamp}.json"`,
      "Cache-Control": "no-store",
      "X-Content-SHA256": report.integrity.content_hash,
    },
  });
}
