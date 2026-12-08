import { NextResponse, type NextRequest } from "next/server";

// Verificación optimista: sin cookie de sesión no se entra al panel.
// La validación criptográfica completa ocurre en el servidor (lib/auth.ts).
const PUBLIC = [/^\/login/, /^\/registro/, /^\/api\/health$/, /^\/demo/, /^\/api\/collect/, /^\/api\/mcp(\/|$)/, /^\/tracker\.js$/, /^\/_next\//, /^\/favicon/];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((re) => re.test(pathname))) return NextResponse.next();
  if (!req.cookies.get("ht_session")) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
