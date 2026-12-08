import Link from "next/link";
import { riskRanking, userStates, USER_ACTIVE_DAYS } from "@huequitas/core";
import { fmtDate, Hash, LevelBadge, PageHeader, ScoreBar, Stat } from "@/components/ui";
import { Pager, StateBadge } from "@/components/entity-ui";

export const metadata = { title: "Usuarios e IRU" };

export const dynamic = "force-dynamic";
const SIZE = 50;

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ state?: string; page?: string }> }) {
  const sp = await searchParams;
  const ranked = await riskRanking(100000);
  const states = await userStates();
  const withState = ranked.map((u) => ({ ...u, st: states.get(u.user_hash) ?? { state: "inactivo" as const, inactive_days: null, last_activity: u.last_seen, banned_until: null, external: false } }));
  const counts = { activo: 0, inactivo: 0, suspendido: 0 } as Record<string, number>;
  for (const u of withState) counts[u.st.state]++;
  const state = ["activo", "inactivo", "suspendido"].includes(sp.state ?? "") ? sp.state : undefined;
  const filtered = state ? withState.filter((u) => u.st.state === state) : withState;
  const pages = Math.max(1, Math.ceil(filtered.length / SIZE)), page = Math.min(Math.max(1, Number(sp.page) || 1), pages);
  const users = filtered.slice((page - 1) * SIZE, page * SIZE);
  return (
    <>
      <PageHeader
        title="Usuarios e Índice de Riesgo (IRU)"
        description={<>IRU = 0,5·máx(IPR) + 0,3·media(IPR) + 0,2·AC, donde AC es la anomalía conductual del perfil reproducible. Los identificadores están seudonimizados (HMAC-SHA256); la identidad real permanece cifrada en una bóveda separada.</>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {([[undefined, "Total", withState.length], ["activo", `Activos (≤ ${USER_ACTIVE_DAYS} d)`, counts.activo], ["inactivo", "Inactivos", counts.inactivo], ["suspendido", "Suspendidos", counts.suspendido]] as const).map(([k, l, n]) => (
          <Link key={l} href={k ? `/usuarios?state=${k}` : "/usuarios"} className={`rounded-[4px] ${state === k ? "ring-1 ring-accent" : ""}`}><Stat label={l} value={n} /></Link>
        ))}
      </div>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-line bg-surface-2 text-left text-xs text-ink-3">
              <tr>
                <th className="px-4 py-2.5 font-medium">Usuario seudonimizado</th>
                <th className="w-56 px-4 py-2.5 font-medium">IRU</th>
                <th className="px-4 py-2.5 font-medium">Nivel</th>
                <th className="px-4 py-2.5 text-right font-medium">Máx. IPR</th>
                <th className="px-4 py-2.5 text-right font-medium">AC</th>
                <th className="px-4 py-2.5 text-right font-medium">Reseñas</th>
                <th className="px-4 py-2.5 text-right font-medium">Disp.</th>
                <th className="px-4 py-2.5 font-medium">Estado</th>
                <th className="px-4 py-2.5 font-medium">Última actividad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users.map((u) => (
                <tr key={u.user_hash} className="hover:bg-surface-2/60">
                  <td className="px-4 py-2.5"><Link href={`/usuarios/${u.user_hash}`} className="hover:underline"><Hash value={u.user_hash} n={20} /></Link></td>
                  <td className="px-4 py-2.5"><div className="flex items-center gap-3"><span className="mono w-10 text-right">{u.iru.toFixed(1)}</span><ScoreBar value={u.iru} label="IRU" /></div></td>
                  <td className="px-4 py-2.5"><LevelBadge level={u.level} /></td>
                  <td className="mono px-4 py-2.5 text-right">{u.max_ipr.toFixed(1)}</td>
                  <td className="mono px-4 py-2.5 text-right">{u.anomaly.toFixed(1)}</td>
                  <td className="mono px-4 py-2.5 text-right">{u.reviews}</td>
                  <td className="mono px-4 py-2.5 text-right">{u.devices}</td>
                  <td className="px-4 py-2.5"><StateBadge state={u.st.state} days={u.st.inactive_days} /></td>
                  <td className="px-4 py-2.5 text-xs text-ink-3">{fmtDate(u.st.last_activity ?? u.last_seen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} pages={pages} base="/usuarios" params={{ state }} />
      </div>
    </>
  );
}
