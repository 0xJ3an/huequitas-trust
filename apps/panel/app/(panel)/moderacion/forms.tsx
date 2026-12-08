"use client";
import { useActionState, useState } from "react";
import { Gavel, Loader2, Save, ShieldAlert } from "lucide-react";
import { requestAction, settingsAction, type ModState } from "./actions";

type Option = { type: string; label: string; hint: string; days: boolean; default_days?: number; policy: { allowed: boolean; reasons: string[]; dual_control: boolean; basis: string } };

function Msg({ s }: { s: ModState }) {
  if (s.kind === "idle") return null;
  return <p role={s.kind === "error" ? "alert" : "status"} className={`text-xs ${s.kind === "error" ? "text-[var(--lvl-critical)]" : ""}`}>{s.message}</p>;
}

export function RequestForm({ caseId, options, campaignSize, mode, maxQ, maxS, dualDays, dual }: {
  caseId: string; options: Option[]; campaignSize: number; mode: string; maxQ: number; maxS: number; dualDays: number; dual: boolean;
}) {
  const [state, action, pending] = useActionState<ModState, FormData>(requestAction, { kind: "idle" });
  const firstAllowed = options.find((o) => o.policy.allowed)?.type ?? options[0].type;
  const [type, setType] = useState(firstAllowed);
  const [campaign, setCampaign] = useState(false);
  const opt = options.find((o) => o.type === type)!;
  const [days, setDays] = useState(opt.default_days ?? 3);
  const needsDual = dual && (campaign || (type === "user.suspend" && days > dualDays));
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="case_id" value={caseId} />
      <div className="space-y-1.5">
        <label className="label" htmlFor="action_type">Acción</label>
        <select id="action_type" name="action_type" className="input" value={type} onChange={(e) => { setType(e.target.value); setDays(options.find((o) => o.type === e.target.value)?.default_days ?? 3); }}>
          {options.map((o) => <option key={o.type} value={o.type}>{o.policy.allowed ? "" : "⛔ "}{o.label}</option>)}
        </select>
        <p className="text-[11px] text-ink-3">{opt.hint}</p>
      </div>
      {opt.policy.allowed
        ? <p className="rounded-[4px] border border-line bg-surface-2 px-2 py-1.5 text-[11px]"><span className="font-medium">Base:</span> {opt.policy.basis}</p>
        : <p className="rounded-[4px] border border-[var(--lvl-critical)]/40 px-2 py-1.5 text-[11px] text-[var(--lvl-critical)]">{opt.policy.reasons.join(" ")}</p>}
      {opt.days && (
        <div className="space-y-1.5">
          <label className="label" htmlFor="days">Duración (días)</label>
          <input id="days" name="days" type="number" min={1} max={type === "user.suspend" ? maxS : maxQ} value={days} onChange={(e) => setDays(Number(e.target.value))} className="input mono" />
        </div>
      )}
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" name="campaign" className="mt-0.5" checked={campaign} onChange={(e) => setCampaign(e.target.checked)} disabled={campaignSize < 2} />
        <span>Aplicar a toda la campaña: {campaignSize} caso(s) con alerta ≥ media sobre el mismo negocio en ±24 h (x₇){campaignSize < 2 ? " — no hay otros casos" : ""}</span>
      </label>
      <div className="space-y-1.5">
        <label className="label" htmlFor="reason">Motivo (queda en la cadena de custodia y en la nota de moderación)</label>
        <textarea id="reason" name="reason" rows={2} minLength={15} required className="input" placeholder="Evidencia y proporcionalidad de la medida…" />
      </div>
      {needsDual && <p className="flex items-center gap-1.5 text-[11px] text-[var(--lvl-high)]"><ShieldAlert className="size-3.5" />Control dual: quedará pendiente hasta que otro administrador la apruebe.</p>}
      <button disabled={pending || !opt.policy.allowed} className="btn-primary w-full justify-center">
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Gavel className="size-3.5" />}
        {mode === "live" ? "Ejecutar en Huequitas.com" : "Simular acción"}
      </button>
      <Msg s={state} />
    </form>
  );
}

function F({ name, label, def, type = "text" }: { name: string; label: string; def: unknown; type?: string }) {
  return <label className="block space-y-1"><span className="label">{label}</span><input name={name} type={type} defaultValue={String(def ?? "")} className="input mono text-xs" /></label>;
}

export function SettingsForm({ s, canLive, writeSource }: { s: Record<string, unknown> & { users: Record<string, string | null>; reviews: Record<string, string | null> }; canLive: boolean; writeSource: string | null }) {
  const [state, action, pending] = useActionState<ModState, FormData>(settingsAction, { kind: "idle" });
  const [mode, setMode] = useState(String(s.mode));
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 md:grid-cols-[260px_1fr]">
        <label className="block space-y-1"><span className="label">Modo</span>
          <select name="mode" className="input text-xs" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="dry_run">Simulación (lee el estado real, no escribe)</option>
            <option value="live">Ejecución real en Huequitas.com</option>
          </select>
        </label>
        <div className="space-y-1.5 text-xs">
          <label className="flex items-center gap-2"><input type="checkbox" name="use_connector_credentials" defaultChecked={Boolean(s.use_connector_credentials)} /> Usar las credenciales del conector para escribir (si no hay HUEQUITAS_DB_WRITE_URL)</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="dual_control" defaultChecked={Boolean(s.dual_control)} /> Control dual (dos administradores) para suspensiones largas y acciones de campaña</label>
          <p className="text-ink-3">Credenciales de escritura: {writeSource ?? "ninguna"}{mode === "live" && !canLive && !writeSource ? " — marque la casilla o defina HUEQUITAS_DB_WRITE_URL" : ""}</p>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <F name="quarantine_max_days" label="Cuarentena máx. (días)" def={s.quarantine_max_days} type="number" />
        <F name="suspend_max_days" label="Suspensión máx. (días)" def={s.suspend_max_days} type="number" />
        <F name="dual_control_days" label="Control dual desde (días)" def={s.dual_control_days} type="number" />
      </div>
      <div className="grid gap-3 md:grid-cols-5">
        <F name="r_hidden" label="reviews · ocultar" def={s.reviews.hidden} />
        <F name="r_notes" label="reviews · nota" def={s.reviews.notes} />
        <F name="r_updated_at" label="reviews · actualizada" def={s.reviews.updated_at} />
        <F name="u_banned_until" label="users · suspensión" def={s.users.banned_until} />
        <F name="u_can_report" label="users · reportar" def={s.users.can_report} />
      </div>
      <div className="flex items-center gap-3">
        <button disabled={pending} className="btn-primary">{pending ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}Guardar</button>
        <Msg s={state} />
      </div>
    </form>
  );
}
