/**
 * Cuentas del panel (registro, aprobación, inicio de sesión y sesiones revocables).
 *
 * Controles (OWASP ASVS V2/V3):
 *  - Contraseñas con scrypt (N=2¹⁵, r=8, p=1, sal aleatoria de 16 B); nunca se almacenan en claro.
 *  - Política: ≥ 10 caracteres con letras y dígitos; usuario con alfabeto restringido.
 *  - Primer registro = administrador (arranque); si existe PANEL_BOOTSTRAP_CODE, se exige ese código.
 *    Registros posteriores quedan PENDIENTES hasta que un administrador los apruebe (mínimo privilegio).
 *  - Bloqueo temporal tras 5 intentos fallidos (15 min) — en base de datos, compartido entre instancias.
 *  - Sesiones del lado del servidor: el navegador solo guarda un token aleatorio de 256 bits;
 *    en la base se guarda su SHA-256, con expiración y revocación (cierre de sesión real).
 *  - El correo se cifra con AES-256-GCM (minimización, LOPDP).
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { encrypt, safeEqual, sha256 } from "./crypto.ts";
import { all, get, run, tx } from "./db.ts";
import { recordCustody } from "./events.ts";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number; maxmem: number }) => Promise<Buffer>;

export type PanelRole = "admin" | "analyst";
export type AccountStatus = "active" | "pending" | "disabled";
export interface PanelAccount {
  username: string; display_name: string; role: PanelRole; status: AccountStatus;
  created_at: string; approved_by: string | null; approved_at: string | null; last_login_at: string | null;
}

const SESSION_TTL_MS = 8 * 3600_000;
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60_000;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function passwordProblems(pw: string, username = ""): string[] {
  const p: string[] = [];
  if (pw.length < 10) p.push("mínimo 10 caracteres");
  if (pw.length > 128) p.push("máximo 128 caracteres");
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) p.push("debe combinar letras y números");
  if (username && pw.toLowerCase().includes(username.toLowerCase())) p.push("no debe contener el usuario");
  return p;
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, N, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const key = await scrypt(pw, Buffer.from(salt, "base64"), expected.length, { N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// Hash ficticio para igualar el tiempo de respuesta cuando el usuario no existe (evita enumeración)
let dummyHash: Promise<string> | null = null;

export async function accountCount(): Promise<number> {
  return Number((await get<{ n: number }>("SELECT COUNT(*) AS n FROM panel_accounts"))?.n ?? 0);
}

export function bootstrapCodeRequired(): boolean {
  return (process.env.PANEL_BOOTSTRAP_CODE ?? "").length >= 12;
}

export type RegisterResult =
  | { ok: true; status: AccountStatus; role: PanelRole; first: boolean }
  | { ok: false; error: string };

export async function registerAccount(input: { username: string; display_name: string; email?: string; password: string; bootstrap_code?: string }): Promise<RegisterResult> {
  const username = input.username.trim().toLowerCase();
  const display = input.display_name.trim().slice(0, 80);
  if (!USERNAME_RE.test(username)) return { ok: false, error: "Usuario inválido: 3–32 caracteres (a-z, 0-9, punto, guion)." };
  if (display.length < 2) return { ok: false, error: "Indique su nombre." };
  const email = (input.email ?? "").trim();
  if (email && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email)) return { ok: false, error: "Correo inválido." };
  const problems = passwordProblems(input.password, username);
  if (problems.length) return { ok: false, error: `Contraseña: ${problems.join(", ")}.` };
  const password_hash = await hashPassword(input.password);
  const now = new Date().toISOString();

  return tx(async () => {
    const first = (await accountCount()) === 0;
    if (first && bootstrapCodeRequired() && !safeEqual(input.bootstrap_code ?? "", process.env.PANEL_BOOTSTRAP_CODE!)) {
      return { ok: false as const, error: "Se requiere el código de arranque para crear la cuenta administradora." };
    }
    if (await get("SELECT 1 AS x FROM panel_accounts WHERE username=?", username)) return { ok: false as const, error: "Ese usuario ya existe." };
    const role: PanelRole = first ? "admin" : "analyst";
    const status: AccountStatus = first || process.env.PANEL_SIGNUP === "open" ? "active" : "pending";
    await run(`INSERT INTO panel_accounts(username,display_name,email_enc,password_hash,role,status,created_at,approved_by,approved_at)
               VALUES (?,?,?,?,?,?,?,?,?)`, username, display, email ? encrypt(email) : null, password_hash, role, status, now,
      first ? "arranque" : null, first ? now : null);
    return { ok: true as const, status, role, first };
  }).then(async (r) => {
    if (r.ok) await recordCustody(null, null, username, "registro_cuenta", `Alta de cuenta del panel (${r.role}, ${r.status})`);
    return r;
  });
}

export type LoginResult = { ok: true; token: string; account: PanelAccount } | { ok: false; error: "invalid" | "locked" | "pending" | "disabled" };

export async function login(usernameRaw: string, password: string, uaFamily = "desconocido"): Promise<LoginResult> {
  const username = usernameRaw.trim().toLowerCase().slice(0, 32);
  const row = await get<Record<string, unknown>>("SELECT * FROM panel_accounts WHERE username=?", username);
  if (!row) {
    dummyHash ??= hashPassword("contraseña-ficticia-0");
    await verifyPassword(password, await dummyHash);
    await recordCustody(null, null, username || "desconocido", "acceso_fallido", "Inicio de sesión con usuario inexistente");
    return { ok: false, error: "invalid" };
  }
  const now = Date.now();
  if (row.locked_until && Date.parse(String(row.locked_until)) > now) return { ok: false, error: "locked" };
  const good = await verifyPassword(password, String(row.password_hash));
  if (!good) {
    const n = Number(row.failed_attempts) + 1;
    const lock = n >= LOCK_AFTER;
    await run("UPDATE panel_accounts SET failed_attempts=?, locked_until=? WHERE username=?", lock ? 0 : n, lock ? new Date(now + LOCK_MS).toISOString() : null, username);
    await recordCustody(null, null, username, "acceso_fallido", lock ? "Cuenta bloqueada temporalmente por intentos fallidos" : "Contraseña incorrecta");
    return { ok: false, error: lock ? "locked" : "invalid" };
  }
  if (row.status === "pending") return { ok: false, error: "pending" };
  if (row.status === "disabled") return { ok: false, error: "disabled" };
  const token = randomBytes(32).toString("base64url");
  const iso = new Date(now).toISOString();
  await run("UPDATE panel_accounts SET failed_attempts=0, locked_until=NULL, last_login_at=? WHERE username=?", iso, username);
  await run("INSERT INTO panel_sessions(token_hash,username,created_at,expires_at,last_seen_at,ua_family) VALUES (?,?,?,?,?,?)",
    sha256(token), username, iso, new Date(now + SESSION_TTL_MS).toISOString(), iso, uaFamily.slice(0, 40));
  await recordCustody(null, null, username, "inicio_sesion", `Acceso al panel con rol ${row.role}`);
  return { ok: true, token, account: toAccount(row) };
}

export async function sessionAccount(token: string | undefined): Promise<PanelAccount | null> {
  if (!token || token.length < 30 || token.length > 64) return null;
  const s = await get<{ username: string; expires_at: string; revoked: number; last_seen_at: string }>(
    "SELECT username, expires_at, revoked, last_seen_at FROM panel_sessions WHERE token_hash=?", sha256(token));
  if (!s || Number(s.revoked) === 1 || Date.parse(s.expires_at) < Date.now()) return null;
  const a = await get<Record<string, unknown>>("SELECT * FROM panel_accounts WHERE username=?", s.username);
  if (!a || a.status !== "active") return null;
  if (Date.now() - Date.parse(s.last_seen_at) > 60_000) await run("UPDATE panel_sessions SET last_seen_at=? WHERE token_hash=?", new Date().toISOString(), sha256(token));
  return toAccount(a);
}

export async function logout(token: string | undefined): Promise<void> {
  if (!token) return;
  await run("UPDATE panel_sessions SET revoked=1 WHERE token_hash=?", sha256(token));
}

export async function listAccounts(): Promise<PanelAccount[]> {
  return (await all<Record<string, unknown>>("SELECT * FROM panel_accounts ORDER BY created_at")).map(toAccount);
}

/** Cambios administrativos: aprobar, deshabilitar, cambiar rol. Nunca deja el sistema sin administradores activos. */
export async function updateAccount(actor: PanelAccount, username: string, change: { status?: AccountStatus; role?: PanelRole }): Promise<{ ok: boolean; error?: string }> {
  if (actor.role !== "admin") return { ok: false, error: "Solo un administrador puede modificar cuentas." };
  const target = await get<Record<string, unknown>>("SELECT * FROM panel_accounts WHERE username=?", username);
  if (!target) return { ok: false, error: "Cuenta inexistente." };
  const newRole = change.role ?? (target.role as PanelRole);
  const newStatus = change.status ?? (target.status as AccountStatus);
  if (target.role === "admin" && (newRole !== "admin" || newStatus !== "active")) {
    const admins = Number((await get<{ n: number }>("SELECT COUNT(*) AS n FROM panel_accounts WHERE role='admin' AND status='active'"))?.n ?? 0);
    if (admins <= 1) return { ok: false, error: "Debe existir al menos un administrador activo." };
  }
  const now = new Date().toISOString();
  await run("UPDATE panel_accounts SET role=?, status=?, approved_by=COALESCE(approved_by, ?), approved_at=COALESCE(approved_at, ?) WHERE username=?",
    newRole, newStatus, newStatus === "active" ? actor.username : null, newStatus === "active" ? now : null, username);
  // Cualquier cambio de privilegio o de estado obliga a autenticarse de nuevo (las sesiones abiertas se revocan)
  if (newStatus !== "active" || newRole !== target.role) await run("UPDATE panel_sessions SET revoked=1 WHERE username=?", username);
  await recordCustody(null, null, actor.username, "gestion_cuenta", `Cuenta ${username}: rol=${newRole}, estado=${newStatus}`);
  return { ok: true };
}

export async function changePassword(username: string, current: string, next: string): Promise<{ ok: boolean; error?: string }> {
  const row = await get<{ password_hash: string }>("SELECT password_hash FROM panel_accounts WHERE username=?", username);
  if (!row || !(await verifyPassword(current, row.password_hash))) return { ok: false, error: "La contraseña actual no es correcta." };
  const problems = passwordProblems(next, username);
  if (problems.length) return { ok: false, error: `Contraseña: ${problems.join(", ")}.` };
  await run("UPDATE panel_accounts SET password_hash=? WHERE username=?", await hashPassword(next), username);
  await run("UPDATE panel_sessions SET revoked=1 WHERE username=?", username);
  await recordCustody(null, null, username, "cambio_contrasena", "Cambio de contraseña; sesiones previas revocadas");
  return { ok: true };
}

function toAccount(r: Record<string, unknown>): PanelAccount {
  return {
    username: String(r.username), display_name: String(r.display_name), role: r.role as PanelRole, status: r.status as AccountStatus,
    created_at: String(r.created_at), approved_by: (r.approved_by as string) ?? null, approved_at: (r.approved_at as string) ?? null,
    last_login_at: (r.last_login_at as string) ?? null,
  };
}
