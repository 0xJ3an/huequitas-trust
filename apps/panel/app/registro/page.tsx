import Link from "next/link";
import { redirect } from "next/navigation";
import { UserPlus } from "lucide-react";
import { accountCount, bootstrapCodeRequired, registerAccount } from "@huequitas/core";
import { getSession, sameOrigin } from "@/lib/auth";

export const metadata = { title: "Registro" };
export const dynamic = "force-dynamic";

// Límite de registros por IP (mitiga altas masivas automatizadas)
const hits = new Map<string, { n: number; reset: number }>();

async function doRegister(formData: FormData) {
  "use server";
  if (!(await sameOrigin())) redirect("/registro?e=" + encodeURIComponent("Solicitud rechazada (origen no válido)."));
  const { headers } = await import("next/headers");
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const now = Date.now();
  const h = hits.get(ip) ?? { n: 0, reset: now + 3600_000 };
  if (now > h.reset) { h.n = 0; h.reset = now + 3600_000; }
  h.n++; hits.set(ip, h);
  if (h.n > 10) redirect("/registro?e=" + encodeURIComponent("Demasiados registros desde esta red. Intente más tarde."));

  const pass = String(formData.get("pass") ?? "");
  if (pass !== String(formData.get("pass2") ?? "")) redirect("/registro?e=" + encodeURIComponent("Las contraseñas no coinciden."));
  const r = await registerAccount({
    username: String(formData.get("user") ?? "").slice(0, 64),
    display_name: String(formData.get("name") ?? "").slice(0, 80),
    email: String(formData.get("email") ?? "").slice(0, 254),
    password: pass.slice(0, 200),
    bootstrap_code: String(formData.get("code") ?? "").slice(0, 200),
  });
  if (!r.ok) redirect("/registro?e=" + encodeURIComponent(r.error));
  redirect(r.status === "active" ? "/login?ok=registro" : "/login?ok=pendiente");
}

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  if (await getSession()) redirect("/");
  const { e } = await searchParams;
  const first = (await accountCount()) === 0;
  const needCode = first && bootstrapCodeRequired();
  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-[4px] bg-accent text-white"><UserPlus className="size-5" /></div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Crear cuenta</h1>
            <p className="text-sm text-ink-3">{first ? "Primera cuenta: rol administrador" : "Su cuenta quedará pendiente hasta que un administrador la apruebe"}</p>
          </div>
        </div>
        <form action={doRegister} className="card space-y-4 p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="label" htmlFor="name">Nombre</label>
              <input id="name" name="name" className="input" autoComplete="name" required minLength={2} maxLength={80} />
            </div>
            <div className="space-y-1.5">
              <label className="label" htmlFor="user">Usuario</label>
              <input id="user" name="user" className="input" autoComplete="username" required pattern="[a-z0-9][a-z0-9._\-]{2,31}" title="3–32 caracteres: minúsculas, números, punto o guion" />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="label" htmlFor="email">Correo (opcional, se guarda cifrado)</label>
            <input id="email" name="email" type="email" className="input" autoComplete="email" maxLength={254} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="label" htmlFor="pass">Contraseña</label>
              <input id="pass" name="pass" type="password" className="input" autoComplete="new-password" required minLength={10} maxLength={128} />
            </div>
            <div className="space-y-1.5">
              <label className="label" htmlFor="pass2">Repetir contraseña</label>
              <input id="pass2" name="pass2" type="password" className="input" autoComplete="new-password" required minLength={10} maxLength={128} />
            </div>
          </div>
          <p className="text-xs text-ink-3">Mínimo 10 caracteres, con letras y números. Se almacena con scrypt (nunca en claro).</p>
          {needCode && (
            <div className="space-y-1.5">
              <label className="label" htmlFor="code">Código de arranque</label>
              <input id="code" name="code" type="password" className="input" autoComplete="off" required />
              <p className="text-xs text-ink-3">Definido en la variable PANEL_BOOTSTRAP_CODE del servidor; evita que un tercero tome la cuenta administradora.</p>
            </div>
          )}
          {e && <p role="alert" className="rounded-[3px] bg-[var(--lvl-critical)]/10 px-3 py-2 text-sm text-[var(--lvl-critical)]">{e}</p>}
          <button className="btn-primary w-full justify-center">Registrarse</button>
          <p className="text-center text-xs text-ink-3">¿Ya tiene cuenta? <Link href="/login" className="text-accent hover:underline">Ingresar</Link></p>
        </form>
      </div>
    </main>
  );
}
