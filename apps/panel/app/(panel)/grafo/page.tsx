import Link from "next/link";
import { all, entityGraph, recordCustody } from "@huequitas/core";
import { requireSession } from "@/lib/auth";
import { GraphView } from "@/components/graph-view";
import { PageHeader, Stat } from "@/components/ui";

export const metadata = { title: "Grafo de vínculos" };

export default async function GraphPage({ searchParams }: { searchParams: Promise<{ user?: string; scope?: string }> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const focus = sp.user && /^usr_[a-f0-9]{16}$/.test(sp.user) ? sp.user : undefined;
  const levels = sp.scope === "all" ? ["critical", "high", "medium"] : ["critical", "high"];
  const g = await entityGraph({ focusUser: focus, levels, maxUsers: 90 });
  if (focus) await recordCustody(null, focus, s.user, "analisis_vinculos", "Consulta del grafo de vínculos centrado en la cuenta");
  const cases = Object.fromEntries((await all<{ review_id: string; case_id: string }>("SELECT review_id, case_id FROM alerts")).map((r) => [r.review_id, r.case_id]));

  return (
    <>
      <PageHeader
        eyebrow="Investigación · análisis de vínculos"
        title={focus ? "Red de la cuenta investigada" : "Red de actividad priorizada"}
        description="Grafo determinista (Fruchterman–Reingold, semilla fija) de cuentas con alertas altas o críticas y todo lo que comparten: dispositivos, redes, negocios y textos casi idénticos. Las conexiones revelan operaciones coordinadas que el análisis individual no ve."
        actions={<>
          {focus && <Link href="/grafo" className="btn-ghost">Vista global</Link>}
          <Link href={`/grafo?scope=${sp.scope === "all" ? "high" : "all"}`} className="btn-ghost">{sp.scope === "all" ? "Solo alta/crítica" : "Incluir prioridad media"}</Link>
        </>}
      />
      <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
        {Object.entries(g.stats).map(([k, v]) => <Stat key={k} label={k.replaceAll("_", " ")} value={v} />)}
      </div>
      <GraphView nodes={g.nodes} edges={g.edges} focus={focus ?? null} cases={cases} />
    </>
  );
}
