import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader, Section } from "@/components/ui";
import { getAccount } from "@/lib/auth";
import { redirect } from "next/navigation";
import { fmtDate } from "@/components/ui";
import { PasswordForm } from "./password-form";

export const metadata = { title: "Mi cuenta" };
export const dynamic = "force-dynamic";

export default async function MyAccountPage() {
  const a = await getAccount();
  if (!a) redirect("/login");
  return (
    <>
      <PageHeader eyebrow={<Link href="/configuracion" className="inline-flex items-center gap-1 hover:text-ink"><ArrowLeft className="size-3" />Configuración</Link>}
        title="Mi cuenta" description="Datos de acceso. Cambiar la contraseña revoca todas las sesiones abiertas." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Perfil">
          <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-sm">
            <dt className="text-ink-3">Usuario</dt><dd className="mono">{a.username}</dd>
            <dt className="text-ink-3">Nombre</dt><dd>{a.display_name}</dd>
            <dt className="text-ink-3">Rol</dt><dd>{a.role === "admin" ? "Administrador" : "Analista forense"}</dd>
            <dt className="text-ink-3">Alta</dt><dd className="mono">{fmtDate(a.created_at, true)}</dd>
            <dt className="text-ink-3">Aprobada por</dt><dd>{a.approved_by ?? "—"}</dd>
            <dt className="text-ink-3">Último acceso</dt><dd className="mono">{a.last_login_at ? fmtDate(a.last_login_at, true) : "—"}</dd>
          </dl>
        </Section>
        <Section title="Cambiar contraseña"><PasswordForm /></Section>
      </div>
    </>
  );
}
