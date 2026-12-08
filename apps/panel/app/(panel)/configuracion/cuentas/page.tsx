import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { listAccounts } from "@huequitas/core";
import { fmtDate, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { accountAction } from "../actions";

export const metadata = { title: "Cuentas del panel" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { active: "Activa", pending: "Pendiente", disabled: "Deshabilitada" };
const ROLE: Record<string, string> = { admin: "Administrador", analyst: "Analista forense" };

export default async function AccountsPage() {
  const me = await requireAdmin();
  const accounts = await listAccounts();
  const pending = accounts.filter((a) => a.status === "pending").length;
  return (
    <>
      <PageHeader eyebrow={<Link href="/configuracion" className="inline-flex items-center gap-1 hover:text-ink"><ArrowLeft className="size-3" />Configuración</Link>}
        title="Cuentas del panel" description={`Aprobación de registros y roles (mínimo privilegio). ${pending} pendiente(s). Cada cambio queda en la cadena de custodia y revoca las sesiones afectadas.`} />
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b border-line bg-surface-2 text-left text-xs text-ink-3">
              <tr>{["Usuario", "Nombre", "Rol", "Estado", "Alta", "Último acceso", "Acciones"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {accounts.map((a) => (
                <tr key={a.username}>
                  <td className="mono px-3 py-2">{a.username}{a.username === me.username && <span className="ml-1 text-xs text-ink-3">(usted)</span>}</td>
                  <td className="px-3 py-2">{a.display_name}</td>
                  <td className="px-3 py-2">{ROLE[a.role]}</td>
                  <td className="px-3 py-2"><span className={a.status === "active" ? "" : a.status === "pending" ? "text-[var(--lvl-medium)]" : "text-ink-3"}>{STATUS[a.status]}</span></td>
                  <td className="mono px-3 py-2 text-xs">{fmtDate(a.created_at)}</td>
                  <td className="mono px-3 py-2 text-xs">{a.last_login_at ? fmtDate(a.last_login_at, true) : "—"}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1.5">
                      {a.status !== "active" && <form action={accountAction}><input type="hidden" name="username" value={a.username} /><input type="hidden" name="status" value="active" /><button className="btn-primary h-7 px-2 text-xs">Aprobar</button></form>}
                      {a.status === "active" && a.username !== me.username && <form action={accountAction}><input type="hidden" name="username" value={a.username} /><input type="hidden" name="status" value="disabled" /><button className="btn-ghost h-7 px-2 text-xs">Deshabilitar</button></form>}
                      {a.username !== me.username && <form action={accountAction}><input type="hidden" name="username" value={a.username} /><input type="hidden" name="role" value={a.role === "admin" ? "analyst" : "admin"} /><button className="btn-ghost h-7 px-2 text-xs">{a.role === "admin" ? "Hacer analista" : "Hacer admin"}</button></form>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
