import { bearer, forwardMcp, methodNotAllowed } from "@/lib/mcp-gateway";

export const dynamic = "force-dynamic";

/**
 * Variante con el token en la ruta, para clientes que no permiten cabeceras personalizadas
 * (conectores personalizados de ChatGPT y de claude.ai). Trate la URL completa como un secreto.
 */
export async function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  return forwardMcp(req, bearer(req) ?? (key ? decodeURIComponent(key) : null));
}
export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
