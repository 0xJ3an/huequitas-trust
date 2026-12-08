import type { NextRequest } from "next/server";
import { get } from "@huequitas/core";
import { getSession } from "@/lib/auth";

/** Búsqueda global por identificador (caso, usuario, sesión o reseña seudonimizados). */
export async function GET(req: NextRequest) {
  if (!(await getSession())) return new Response(null, { status: 307, headers: { Location: "/login" } });
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const go = (p: string) => new Response(null, { status: 307, headers: { Location: p } });
  if (/^case-[a-f0-9]{10}$/i.test(q)) return go(`/alertas/${q.toUpperCase()}`);
  if (/^usr_[a-f0-9]{16}$/.test(q)) return go(`/usuarios/${q}`);
  if (/^ses_[a-f0-9]{16}$/.test(q)) return go(`/replay/${q}`);
  if (/^rev_[a-f0-9]{16}$/.test(q)) {
    const a = await get<{ case_id: string }>("SELECT case_id FROM alerts WHERE review_id=?", q);
    const r = await get<{ user_hash: string }>("SELECT user_hash FROM reviews WHERE review_id=?", q);
    if (a) return go(`/alertas/${a.case_id}`);
    if (r) return go(`/usuarios/${r.user_hash}`);
  }
  if (/^inv_[a-f0-9]{12}$/.test(q)) return go(`/investigaciones/${q}`);
  return go(`/usuarios?q=${encodeURIComponent(q.slice(0, 40))}`);
}
