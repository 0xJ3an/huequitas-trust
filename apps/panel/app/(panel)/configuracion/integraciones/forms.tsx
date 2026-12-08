"use client";
import { useActionState, useState } from "react";
import { Check, Copy, KeyRound, Loader2, Plus, Save } from "lucide-react";
import { aiAction, createClientAction, type IntegrationState } from "./actions";

const DEFAULT_MODELS: Record<string, string> = { local: "", anthropic: "claude-opus-5-5", openai: "gpt-5" };

function Msg({ s }: { s: IntegrationState }) {
  if (s.kind === "error") return <p role="alert" className="text-sm text-[var(--lvl-critical)]">{s.message}</p>;
  if (s.kind === "ok") return <p role="status" className="text-sm">{s.message}</p>;
  return null;
}

function CopyBox({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="space-y-1">
      <div className="label">{label}</div>
      <div className="flex items-start gap-2">
        <pre className={`mono min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-all rounded-[4px] border border-line bg-surface-2 px-2.5 py-2 text-[11px] ${secret ? "text-[var(--lvl-high)]" : ""}`}>{value}</pre>
        <button type="button" className="btn-ghost h-8 px-2" aria-label={`Copiar ${label}`}
          onClick={() => { navigator.clipboard.writeText(value).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }); }}>
          {ok ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </button>
      </div>
    </div>
  );
}
export { CopyBox };

export function AiForm({ provider, model, keySet, keyHint, readOnly }: { provider: string; model: string; keySet: boolean; keyHint: string | null; readOnly: boolean }) {
  const [state, action, pending] = useActionState<IntegrationState, FormData>(aiAction, { kind: "idle" });
  const [p, setP] = useState(provider);
  return (
    <form action={action} className="space-y-3">
      <fieldset disabled={readOnly} className="grid gap-3 md:grid-cols-[220px_200px_1fr]">
        <label className="block space-y-1"><span className="label">Proveedor</span>
          <select name="provider" className="input text-xs" value={p} onChange={(e) => setP(e.target.value)}>
            <option value="anthropic">Claude (Anthropic)</option>
            <option value="openai">ChatGPT (OpenAI)</option>
            <option value="local">Heurística local (sin IA)</option>
          </select>
        </label>
        <label className="block space-y-1"><span className="label">Modelo</span>
          <input key={p} name="model" className="input mono text-xs" defaultValue={p === provider ? model : DEFAULT_MODELS[p]} disabled={p === "local"} spellCheck={false} />
        </label>
        <label className="block space-y-1"><span className="label">Clave de API</span>
          <input name="api_key" type="password" className="input mono text-xs" autoComplete="off" disabled={p === "local"}
            placeholder={p === provider && keySet ? `Guardada (${keyHint}) — vacío para conservarla` : p === "openai" ? "sk-…" : "sk-ant-…"} />
          <span className="block text-[11px] text-ink-3">Se guarda cifrada (AES-256-GCM); nunca vuelve al navegador.</span>
        </label>
      </fieldset>
      <div className="flex items-center gap-3">
        <button disabled={pending || readOnly} className="btn-primary">{pending ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}Guardar proveedor</button>
        <Msg s={state} />
      </div>
    </form>
  );
}

export function NewClientForm({ base, readOnly }: { base: string; readOnly: boolean }) {
  const [state, action, pending] = useActionState<IntegrationState, FormData>(createClientAction, { kind: "idle" });
  return (
    <div className="space-y-4">
      <form action={action} className="space-y-3">
        <fieldset disabled={readOnly} className="grid gap-3 md:grid-cols-[1fr_200px]">
          <label className="block space-y-1"><span className="label">Nombre de la conexión</span>
            <input name="name" className="input text-xs" placeholder="p. ej. Claude Desktop — analista" required minLength={2} maxLength={60} /></label>
          <label className="block space-y-1"><span className="label">Cliente</span>
            <select name="provider" className="input text-xs" defaultValue="claude">
              <option value="claude">Claude (Anthropic)</option>
              <option value="chatgpt">ChatGPT (OpenAI)</option>
              <option value="other">Otro cliente MCP</option>
            </select></label>
        </fieldset>
        <fieldset disabled={readOnly} className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
          <span className="label w-full">Alcances (mínimo privilegio)</span>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked readOnly disabled /> read:basic <span className="text-ink-3">(siempre)</span></label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="scopes" value="read:profile" defaultChecked /> read:profile <span className="text-ink-3">perfiles e índice de riesgo</span></label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="scopes" value="read:forensic" /> read:forensic <span className="text-ink-3">paquetes forenses (queda en custodia)</span></label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="scopes" value="write:review_queue" /> write:review_queue <span className="text-ink-3">enviar dictámenes a revisión humana</span></label>
          <input type="hidden" name="scopes" value="read:basic" />
        </fieldset>
        <button disabled={pending || readOnly} className="btn-primary">{pending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}Crear conexión y token</button>
        <Msg s={state} />
      </form>
      {state.kind === "token" && <TokenReveal base={base} name={state.name} provider={state.provider} token={state.token} />}
    </div>
  );
}

function TokenReveal({ base, name, provider, token }: { base: string; name: string; provider: string; token: string }) {
  const url = `${base}/api/mcp`;
  const keyUrl = `${base}/api/mcp/k/${token}`;
  const slug = name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "huequitas";
  const desktop = JSON.stringify({ mcpServers: { [`huequitas-${slug}`]: { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:${HQT_TOKEN}"], env: { HQT_TOKEN: `Bearer ${token}` } } } }, null, 2);
  return (
    <div className="space-y-3 rounded-[4px] border border-[var(--lvl-high)]/50 p-3">
      <div className="flex items-center gap-1.5 text-sm font-medium"><KeyRound className="size-4" />Token de “{name}”: cópielo ahora, no se volverá a mostrar</div>
      <CopyBox label="Token (Bearer)" value={token} secret />
      {provider === "chatgpt" ? (
        <>
          <CopyBox label="URL del conector (ChatGPT › Configuración › Conectores › Crear · Autenticación: ninguna)" value={keyUrl} secret />
          <p className="text-xs text-ink-3">ChatGPT no admite cabeceras personalizadas: el token va en la ruta. Trate la URL como una contraseña y revóquela aquí si se filtra.</p>
        </>
      ) : (
        <>
          <CopyBox label="Claude Code (terminal)" value={`claude mcp add --transport http huequitas-${slug} ${url} --header "Authorization: Bearer ${token}"`} secret />
          <CopyBox label="Claude Desktop (claude_desktop_config.json)" value={desktop} secret />
          <CopyBox label="claude.ai › Configuración › Conectores › Añadir conector personalizado (URL)" value={keyUrl} secret />
        </>
      )}
    </div>
  );
}
