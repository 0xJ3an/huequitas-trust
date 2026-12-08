import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ingestEvent, RawEventSchema } from "@huequitas/core";

/**
 * Endpoint de captura del rastreador (Fase 2).
 * Controles: mismo origen, tamaño máximo, lote acotado, validación estricta por evento,
 * límite de tasa por cliente y respuesta mínima (no refleja datos).
 */
const Batch = z.object({ events: z.array(z.unknown()).min(1).max(50) }).strict();
const hits = new Map<string, { n: number; reset: number }>();
const LIMIT = 240; // eventos por minuto por cliente

function clientIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "127.0.0.1";
}

// Orígenes autorizados a enviar eventos (p. ej. https://huequitas.com) además del propio panel
const ALLOWED = (process.env.TRACKER_ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
const cors = (origin: string | null): Record<string, string> =>
  origin && ALLOWED.includes(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "content-type", "Access-Control-Max-Age": "600", Vary: "Origin" }
    : {};

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, { status: origin && ALLOWED.includes(origin) ? 204 : 403, headers: cors(origin) });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const sameOrigin = !origin || origin === req.nextUrl.origin || origin === `https://${req.headers.get("x-forwarded-host") ?? req.headers.get("host")}`;
  if (!sameOrigin && !ALLOWED.includes(origin!)) return NextResponse.json({ error: "Origen no permitido" }, { status: 403 });
  const headers = cors(origin);
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 64_000) return NextResponse.json({ error: "Carga demasiado grande" }, { status: 413 });

  const ip = clientIp(req);
  const now = Date.now();
  const h = hits.get(ip) ?? { n: 0, reset: now + 60_000 };
  if (now > h.reset) { h.n = 0; h.reset = now + 60_000; }

  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "JSON inválido" }, { status: 400 }); }
  const parsed = Batch.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Lote inválido" }, { status: 400 });

  h.n += parsed.data.events.length;
  hits.set(ip, h);
  if (h.n > LIMIT) return NextResponse.json({ error: "Límite de tasa" }, { status: 429 });

  let accepted = 0;
  const rejected: number[] = [];
  for (const [i, e] of parsed.data.events.entries()) {
    const r = RawEventSchema.safeParse(e);
    if (!r.success) { rejected.push(i); continue; }
    try { await ingestEvent(r.data, { ip, source: "tracker" }); accepted++; } catch { rejected.push(i); }
  }
  return NextResponse.json({ accepted, rejected: rejected.length }, { status: 202, headers });
}
