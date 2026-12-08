import { NextResponse, type NextRequest } from "next/server";
import { recentEvents } from "@huequitas/core";
import { getSession } from "@/lib/auth";

export async function GET(req: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const after = Math.max(0, Number(req.nextUrl.searchParams.get("after") ?? 0) || 0);
  return NextResponse.json({ events: await recentEvents(after ? 200 : 80, after) }, { headers: { "Cache-Control": "no-store" } });
}
