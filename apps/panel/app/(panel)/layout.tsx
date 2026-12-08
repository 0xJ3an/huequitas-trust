import { Sidebar } from "@/components/sidebar";
import { Topbar } from "@/components/topbar";
import { requireSession } from "@/lib/auth";
import { activeModel, all, dashboardStats, verifyEventChainCached } from "@huequitas/core";

async function mcpOnline(): Promise<boolean> {
  try {
    const url = (process.env.MCP_URL ?? "http://127.0.0.1:3333/mcp").replace(/\/mcp$/, "/health");
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(800) });
    return r.ok;
  } catch { return false; }
}

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const stats = await dashboardStats();
  const chain = await verifyEventChainCached();
  const pending = (await all<{ n: number }>("SELECT COUNT(*) n FROM investigations WHERE status='pending_review'"))[0]?.n ?? 0;
  const status = { mcp: await mcpOnline(), chainOk: chain.ok, events: chain.checked, model: (await activeModel()).model_version, pending };
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <Sidebar user={session.user} role={session.role} openAlerts={stats.alerts_open} pendingDossiers={pending} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar status={status} />
        <main className="min-w-0 flex-1 px-4 py-5 sm:px-6">
          <div className="mx-auto max-w-[1600px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
