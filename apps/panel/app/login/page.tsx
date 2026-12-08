import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { accountCount, login } from "@huequitas/core";
import { getSession, sameOrigin, setSessionCookie, uaFamily } from "@/lib/auth";

export const metadata = { title: "Ingresar" };
export const dynamic = "force-dynamic";

async function doLogin(formData: FormData) {
  "use server";
  if (!(await sameOrigin())) redirect("/login?e=origen");
  const user = String(formData.get("user") ?? "").slice(0, 64);
  const pass = String(formData.get("pass") ?? "").slice(0, 128);
  const r = await login(user, pass, await uaFamily());
  if (!r.ok) redirect(`/login?e=${r.error}`);
  await setSessionCookie(r.token);
  redirect("/");
}

const ERRORS: Record<string, string> = {
  invalid: "Usuario o contraseña incorrectos.",
  locked: "Cuenta bloqueada temporalmente por intentos fallidos. Intente en 15 minutos.",
  pending: "Su cuenta está pendiente de aprobación por un administrador.",
  disabled: "La cuenta está deshabilitada.",
  origen: "Solicitud rechazada (origen no válido).",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  if (await getSession()) redirect("/");
  const { e, ok } = await searchParams;
  const noAccounts = (await accountCount()) === 0;
  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-[4px] bg-accent text-white"><ShieldCheck className="size-5" /></div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Huequitas Trust</h1>
            <p className="text-sm text-ink-3">Consola forense de reseñas</p>
          </div>
        </div>
        {noAccounts ? (
          <div className="card space-y-3 p-6">
            <p className="text-sm">Aún no existen cuentas. La primera cuenta registrada será la <strong>administradora</strong>.</p>
            <Link href="/registro" className="btn-primary w-full justify-center">Crear cuenta administradora</Link>
          </div>
        ) : (
          <form action={doLogin} className="card space-y-4 p-6">
            <div className="space-y-1.5">
              <label className="label" htmlFor="user">Usuario</label>
              <input id="user" name="user" className="input" autoComplete="username" required maxLength={32} />
            </div>
            <div className="space-y-1.5">
              <label className="label" htmlFor="pass">Contraseña</label>
              <input id="pass" name="pass" type="password" className="input" autoComplete="current-password" required maxLength={128} />
            </div>
            {ok === "registro" && <p role="status" className="rounded-[3px] bg-[var(--lvl-low)]/10 px-3 py-2 text-sm">Cuenta creada. Ya puede ingresar.</p>}
            {ok === "pendiente" && <p role="status" className="rounded-[3px] bg-[var(--lvl-medium)]/10 px-3 py-2 text-sm">Registro recibido. Un administrador debe aprobar su cuenta antes del primer ingreso.</p>}
            {e && (
              <p role="alert" className="rounded-[3px] bg-[var(--lvl-critical)]/10 px-3 py-2 text-sm text-[var(--lvl-critical)]">{ERRORS[e] ?? "No fue posible ingresar."}</p>
            )}
            <button className="btn-primary w-full justify-center">Ingresar</button>
            <p className="text-center text-xs text-ink-3">¿No tiene cuenta? <Link href="/registro" className="text-accent hover:underline">Registrarse</Link></p>
          </form>
        )}
        <p className="mt-6 text-center text-xs text-ink-3">Acceso restringido · Cada acceso queda registrado en la cadena de custodia</p>
      </div>
    </main>
  );
}
