import Link from "next/link";
import { headers } from "next/headers";
import { ArrowLeft, Bot, Cable, Network, ShieldCheck } from "lucide-react";
import { aiConfigView, AI_PROVIDERS, all, listMcpClients, MCP_PROVIDERS } from "@huequitas/core";
import { fmtDate, fmtRel, PageHeader, Section, Stat } from "@/components/ui";
import { requireSession } from "@/lib/auth";
import { revokeClientAction } from "./actions";
import { AiForm, CopyBox, NewClientForm } from "./forms";
import { ClaudeGuide } from "./guide";

export const metadata = { title: "IA y conexiones MCP" };
export const dynamic = "force-dynamic";

const BUILTIN = [
  { component: "servicio-analitico", env: "MCP_TOKEN_ANALYZER", scopes: "read:basic", use: "Cálculo de x₁…x₉, IPR y alertas" },
  { component: "panel-forense", env: "MCP_TOKEN_FORENSIC", scopes: "read:basic, read:forensic, read:profile", use: "Consola forense (este panel)" },
  { component: "asistente-ia", env: "MCP_TOKEN_ASSISTANT", scopes: "read:basic, read:profile", use: "Asistente de consulta" },
  { component: "agente-investigador", env: "MCP_TOKEN_INVESTIGATOR", scopes: "read:basic, read:profile, write:review_queue", use: "Dictámenes para revisión humana" },
];

async function mcpHealth(): Promise<{ ok: boolean; chain?: boolean; events?: number }> {
  try {
    const base = (process.env.MCP_URL ?? "http://127.0.0.1:3333/mcp").replace(/\/mcp\/?$/, "");
    const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(3000), cache: "no-store" });
    const j = (await r.json()) as { status: string; chain_ok: boolean; events: number };
    return { ok: r.ok && j.status === "ok", chain: j.chain_ok, events: j.events };
  } catch { return { ok: false }; }
}

export default async function IntegrationsPage() {
  const s = await requireSession();
  const isAdmin = s.role === "admin";
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const base = `${proto}://${host}`;
  const [ai, clients, health] = await Promise.all([aiConfigView(), listMcpClients(), mcpHealth()]);
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const usage = await all<{ requesting_component: string; status: string; n: number }>(
    "SELECT requesting_component, status, COUNT(*) AS n FROM mcp_audit WHERE request_time > ? GROUP BY requesting_component, status", since);
  const used = (c: string) => usage.filter((u) => u.requesting_component === c).reduce((a, u) => a + Number(u.n), 0);
  const active = clients.filter((c) => c.status === "active");

  return (
    <>
      <PageHeader eyebrow={<Link href="/configuracion" className="inline-flex items-center gap-1 hover:text-ink"><ArrowLeft className="size-3" />Configuración</Link>}
        title="IA y conexiones MCP"
        description="Proveedor de IA para las señales textuales y clientes externos (Claude, ChatGPT) que consultan el servidor MCP. El MCP sigue en la red privada: los clientes externos entran por la pasarela autenticada del panel y todo queda en la auditoría MCP." />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Servidor MCP" icon={<Network className="size-3.5" />} value={health.ok ? "En línea" : "Sin respuesta"} hint={process.env.MCP_URL?.includes("railway.internal") ? "Red privada de Railway" : process.env.MCP_URL ?? "127.0.0.1:3333"} />
        <Stat label="Cadena de eventos" icon={<ShieldCheck className="size-3.5" />} value={health.chain === undefined ? "—" : health.chain ? "Íntegra" : "Rota"} hint={health.events !== undefined ? `${health.events.toLocaleString("es-EC")} eventos` : undefined} />
        <Stat label="Proveedor de IA" icon={<Bot className="size-3.5" />} value={ai.provider === "local" ? "Local" : ai.provider === "anthropic" ? "Claude" : "ChatGPT"} hint={ai.provider === "local" ? "Heurística NLP determinista" : `${ai.model} · ${ai.key_set ? `clave ${ai.key_hint}` : "SIN CLAVE"}`} />
        <Stat label="Clientes externos" icon={<Cable className="size-3.5" />} value={active.length} hint={`${clients.length - active.length} revocado(s)`} />
      </div>

      <Section title="Proveedor de IA para el análisis" description={`Actual: ${AI_PROVIDERS[ai.provider]}${ai.provider !== "local" ? ` · ${ai.model}` : ""} (origen: ${ai.source === "panel" ? "panel" : "variables de entorno"}). La IA solo mide señales (sᵢ, qᵢ); la prioridad la decide el modelo logístico y la decisión final, un humano. Con ChatGPT el agente investigador usa el playbook determinista.`}>
        <AiForm provider={ai.provider} model={ai.model} keySet={ai.key_set} keyHint={ai.key_hint} readOnly={!isAdmin} />
      </Section>

      <Section className="mt-4" title="Cómo usar el MCP desde Claude" description="Tres formas de conectar Claude (o ChatGPT) para consultar y analizar todo desde el asistente.">
        <ClaudeGuide base={base} />
      </Section>

      <Section className="mt-4" title="Conectar Claude o ChatGPT al servidor MCP" description="Cada conexión recibe su propio token (solo se guarda su hash), alcances mínimos y puede revocarse al instante.">
        <div className="mb-4 grid gap-3 md:grid-cols-2">
          <CopyBox label="Endpoint MCP (Streamable HTTP, cabecera Authorization: Bearer)" value={`${base}/api/mcp`} />
          <CopyBox label="Endpoint con token en la ruta (ChatGPT / claude.ai)" value={`${base}/api/mcp/k/<token>`} />
        </div>
        <NewClientForm base={base} readOnly={!isAdmin} />
      </Section>

      <Section className="mt-4" title="Conexiones MCP" flush>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="border-b border-line bg-surface-2 text-left text-xs text-ink-3">
              <tr>{["Conexión", "Tipo", "Alcances", "Token", "Uso 24 h", "Último uso", "Estado", ""].map((x) => <th key={x} className="px-3 py-2 font-medium">{x}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {BUILTIN.map((b) => (
                <tr key={b.component}>
                  <td className="px-3 py-2"><div className="mono text-xs">{b.component}</div><div className="text-xs text-ink-3">{b.use}</div></td>
                  <td className="px-3 py-2 text-xs">Interno</td>
                  <td className="mono px-3 py-2 text-[11px]">{b.scopes}</td>
                  <td className="mono px-3 py-2 text-[11px] text-ink-3">{b.env}</td>
                  <td className="mono px-3 py-2 text-xs">{used(b.component)}</td>
                  <td className="px-3 py-2 text-xs">—</td>
                  <td className="px-3 py-2 text-xs">Variable de entorno</td>
                  <td />
                </tr>
              ))}
              {clients.map((c) => {
                const comp = `${c.provider}:${c.name}`;
                return (
                  <tr key={c.client_id} className={c.status === "revoked" ? "opacity-50" : ""}>
                    <td className="px-3 py-2"><div className="text-sm">{c.name}</div><div className="text-xs text-ink-3">alta {fmtDate(c.created_at)} · {c.created_by}</div></td>
                    <td className="px-3 py-2 text-xs">{MCP_PROVIDERS[c.provider]}</td>
                    <td className="mono px-3 py-2 text-[11px]">{c.scopes.join(", ")}</td>
                    <td className="mono px-3 py-2 text-[11px]">{c.token_prefix}…</td>
                    <td className="mono px-3 py-2 text-xs">{used(comp)}</td>
                    <td className="px-3 py-2 text-xs">{c.last_used_at ? fmtRel(c.last_used_at) : "Nunca"}</td>
                    <td className="px-3 py-2 text-xs">{c.status === "active" ? "Activa" : `Revocada ${fmtDate(c.revoked_at)}`}</td>
                    <td className="px-3 py-2">{c.status === "active" && isAdmin && (
                      <form action={revokeClientAction}><input type="hidden" name="client_id" value={c.client_id} /><button className="btn-ghost h-7 px-2 text-xs">Revocar</button></form>
                    )}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
