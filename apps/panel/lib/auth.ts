import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { logout as revokeToken, sessionAccount, type PanelAccount, type PanelRole } from "@huequitas/core";

export type Role = PanelRole;
/** Sesión efectiva (cuenta activa en la BD y token no revocado). */
export interface Session { user: string; name: string; role: Role }

const COOKIE = "ht_session";
const TTL_S = 8 * 3600;

export async function setSessionCookie(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: TTL_S,
  });
}

export async function destroySession() {
  const jar = await cookies();
  await revokeToken(jar.get(COOKIE)?.value);
  jar.delete(COOKIE);
}

const toSession = (a: PanelAccount): Session => ({ user: a.username, name: a.display_name, role: a.role });

export async function getSession(): Promise<Session | null> {
  const a = await sessionAccount((await cookies()).get(COOKIE)?.value);
  return a ? toSession(a) : null;
}

export async function getAccount(): Promise<PanelAccount | null> {
  return sessionAccount((await cookies()).get(COOKIE)?.value);
}

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

export async function requireAdmin(): Promise<PanelAccount> {
  const a = await getAccount();
  if (!a) redirect("/login");
  if (a.role !== "admin") redirect("/?e=permiso");
  return a;
}

export async function uaFamily(): Promise<string> {
  const ua = (await headers()).get("user-agent") ?? "";
  if (/edg\//i.test(ua)) return "Edge";
  if (/chrome\//i.test(ua)) return "Chrome";
  if (/firefox\//i.test(ua)) return "Firefox";
  if (/safari\//i.test(ua)) return "Safari";
  return "otro";
}

/** Verificación de origen para acciones con efectos (defensa CSRF adicional a SameSite=strict). */
export async function sameOrigin(): Promise<boolean> {
  const h = await headers();
  const origin = h.get("origin");
  if (!origin) return true;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  try { return new URL(origin).host === host; } catch { return false; }
}
