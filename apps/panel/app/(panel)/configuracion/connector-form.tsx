"use client";
import { useActionState, useState } from "react";
import { CheckCircle2, DatabaseZap, Loader2, PlugZap, RefreshCcw, Save, ScanSearch, XCircle } from "lucide-react";
import { connectorAction, type ActionState } from "./actions";

type Cfg = Record<string, unknown> & {
  engine?: string; ssl?: string; schema?: string | null; url_masked?: string;
  users?: Record<string, string | null>; reviews?: Record<string, string | null>; businesses?: Record<string, string | null>;
  batch_size?: number; max_rows_per_sync?: number; auto_sync_minutes?: number; auto_analyze?: boolean;
};

function Field({ name, label, def, hint, required, type = "text" }: { name: string; label: string; def?: string | number | null; hint?: string; required?: boolean; type?: string }) {
  return (
    <label className="block space-y-1">
      <span className="label">{label}{required && <span className="text-[var(--lvl-critical)]"> *</span>}</span>
      <input name={name} type={type} defaultValue={def ?? ""} required={required} className="input mono text-xs" spellCheck={false} autoComplete="off" />
      {hint && <span className="block text-[11px] text-ink-3">{hint}</span>}
    </label>
  );
}

export function ConnectorForm({ cfg, enabled, readOnly }: { cfg: Cfg; enabled: boolean; readOnly: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(connectorAction, { kind: "idle" });
  const [engine, setEngine] = useState(String(cfg.engine ?? "postgres"));
  const u = cfg.users ?? {}, r = cfg.reviews ?? {}, b = cfg.businesses ?? {};
  const btn = (op: string, label: string, Icon: typeof Save, primary = false) => (
    <button name="op" value={op} disabled={pending || readOnly} className={primary ? "btn-primary" : "btn-ghost"}>
      {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Icon className="size-3.5" />}{label}
    </button>
  );

  return (
    <form action={action} className="space-y-5">
      <fieldset disabled={readOnly} className="space-y-5">
        <div className="grid gap-4 md:grid-cols-[160px_1fr_160px_140px]">
          <label className="block space-y-1">
            <span className="label">Motor</span>
            <select name="engine" className="input text-xs" value={engine} onChange={(e) => setEngine(e.target.value)}>
              <option value="postgres">PostgreSQL</option>
              <option value="mysql">MySQL / MariaDB</option>
            </select>
          </label>
          <Field name="url" label="Cadena de conexión" type="password"
            hint={cfg.url_masked ? `Actual: ${cfg.url_masked} — déjela vacía para conservarla` : engine === "postgres" ? "postgresql://usuario_lectura:••••@postgres.railway.internal:5432/huequitas" : "mysql://usuario_lectura:••••@host:3306/huequitas"} />
          <label className="block space-y-1">
            <span className="label">TLS</span>
            <select name="ssl" defaultValue={String(cfg.ssl ?? "require")} className="input text-xs">
              <option value="require">Requerido (verifica certificado)</option>
              <option value="no-verify">Requerido sin verificar</option>
              <option value="disable">Desactivado (solo red privada)</option>
            </select>
          </label>
          <Field name="schema" label={engine === "postgres" ? "Esquema" : "Base (opcional)"} def={cfg.schema ?? (engine === "postgres" ? "public" : "")} />
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-3 rounded-[4px] border border-line p-3">
            <div className="text-xs font-semibold">Usuarios</div>
            <Field name="u_table" label="Tabla" def={u.table} required />
            <Field name="u_id" label="Columna id" def={u.id} required />
            <Field name="u_created_at" label="Fecha de alta" def={u.created_at} required hint="Alimenta x₄ (antigüedad de cuenta)" />
            <Field name="u_name" label="Nombre (opcional)" def={u.name} hint="Va cifrado a la bóveda" />
            <Field name="u_email" label="Correo (opcional)" def={u.email} hint="Va cifrado a la bóveda" />
            <Field name="u_ip" label="IP de registro (opcional)" def={u.ip} hint="Solo se guarda el prefijo de red seudonimizado: alimenta S(u,v), x₈" />
            <div className="grid grid-cols-2 gap-2">
              <Field name="u_last_seen" label="Última conexión" def={u.last_seen} hint="Actividad / inactividad" />
              <Field name="u_banned_until" label="Suspendida hasta" def={u.banned_until} />
            </div>
          </div>
          <div className="space-y-3 rounded-[4px] border border-line p-3">
            <div className="text-xs font-semibold">Reseñas</div>
            <Field name="r_table" label="Tabla" def={r.table} required />
            <div className="grid grid-cols-2 gap-2">
              <Field name="r_id" label="id" def={r.id} required />
              <Field name="r_user_id" label="id usuario" def={r.user_id} required />
              <Field name="r_business_id" label="id negocio" def={r.business_id} required />
              <Field name="r_rating" label="Calificación (1–5)" def={r.rating} required />
            </div>
            <Field name="r_text" label="Texto" def={r.text} required />
            <div className="grid grid-cols-2 gap-2">
              <Field name="r_created_at" label="Creada" def={r.created_at} required />
              <Field name="r_updated_at" label="Actualizada" def={r.updated_at} hint="Detecta ediciones" />
              <Field name="r_deleted_at" label="Eliminada (fecha)" def={r.deleted_at} />
              <Field name="r_status" label="o columna estado" def={r.status} />
            </div>
            <Field name="r_deleted_value" label="Valor de estado eliminado" def={r.deleted_value ?? "deleted"} />
          </div>
          <div className="space-y-3 rounded-[4px] border border-line p-3">
            <div className="text-xs font-semibold">Negocios <span className="font-normal text-ink-3">(opcional)</span></div>
            <Field name="b_table" label="Tabla" def={b.table} />
            <Field name="b_id" label="Columna id" def={b.id} />
            <Field name="b_name" label="Nombre" def={b.name} />
            <Field name="b_category" label="Categoría" def={b.category} />
            <Field name="b_zone" label="Zona / ciudad" def={b.zone} />
            <div className="grid grid-cols-2 gap-2">
              <Field name="b_category_table" label="Tabla de categorías" def={b.category_table} hint="Si la categoría es un id" />
              <Field name="b_category_label" label="Columna nombre" def={b.category_label} />
            </div>
            <Field name="b_active" label="Disponible (activo)" def={b.active} hint="Si es 0/false el negocio no es visible y baja la prioridad operativa" />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <Field name="batch_size" label="Tamaño de lote" type="number" def={cfg.batch_size ?? 500} />
          <Field name="max_rows" label="Máx. filas por ejecución" type="number" def={cfg.max_rows_per_sync ?? 20000} />
          <Field name="auto_sync" label="Sincronizar cada (min, 0 = manual)" type="number" def={cfg.auto_sync_minutes ?? 15} />
          <div className="flex flex-col justify-end gap-2 pb-1 text-xs">
            <label className="flex items-center gap-2"><input type="checkbox" name="auto_analyze" defaultChecked={cfg.auto_analyze ?? true} /> Analizar vía MCP tras importar</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={enabled} /> Conector habilitado</label>
          </div>
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        {btn("save", "Guardar", Save, true)}
        {btn("test", "Probar conexión", PlugZap)}
        {btn("schema", "Detectar tablas", ScanSearch)}
        {btn("sync", "Sincronizar ahora", DatabaseZap)}
        {btn("reset", "Reiniciar cursor", RefreshCcw)}
      </div>

      <Result state={state} />
    </form>
  );
}

function Result({ state }: { state: ActionState }) {
  if (state.kind === "idle") return null;
  const box = "rounded-[4px] border px-3 py-2.5 text-sm";
  if (state.kind === "error") return <div role="alert" className={`${box} border-[var(--lvl-critical)]/40 text-[var(--lvl-critical)]`}><XCircle className="mr-1.5 inline size-4" />{state.message}</div>;
  if (state.kind === "saved") return <div role="status" className={`${box} border-line`}><CheckCircle2 className="mr-1.5 inline size-4" style={{ color: "var(--good)" }} />{state.message}</div>;
  if (state.kind === "test") {
    const t = state.result;
    return (
      <div role="status" className={`${box} ${t.ok ? "border-line" : "border-[var(--lvl-critical)]/40"}`}>
        <div className="flex items-center gap-1.5 font-medium">{t.ok ? <CheckCircle2 className="size-4" style={{ color: "var(--good)" }} /> : <XCircle className="size-4" style={{ color: "var(--lvl-critical)" }} />}
          {t.ok ? "Conexión correcta (sesión de solo lectura)" : t.error}</div>
        <div className="mono mt-1 text-xs text-ink-3">{t.engine} {t.server_version} · {t.latency_ms} ms {t.counts && Object.entries(t.counts).map(([k, v]) => ` · ${k}: ${v.toLocaleString("es-EC")}`)}</div>
        {!!t.missing_columns?.length && <div className="mt-1 text-xs">Faltan: <span className="mono">{t.missing_columns.join(", ")}</span></div>}
      </div>
    );
  }
  if (state.kind === "schema") {
    const entries = Object.entries(state.tables);
    return (
      <div className={`${box} border-line`}>
        <div className="mb-2 font-medium">{entries.length} tablas visibles</div>
        <div className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
          {entries.map(([t, cols]) => <div key={t} className="text-xs"><span className="mono font-semibold">{t}</span><div className="mono text-ink-3">{cols.join(", ")}</div></div>)}
        </div>
      </div>
    );
  }
  const s = state.result;
  return (
    <div role="status" className={`${box} ${s.error ? "border-[var(--lvl-critical)]/40" : "border-line"}`}>
      <div className="font-medium">{s.error ? `Sincronización con error: ${s.error}` : "Sincronización completada"}</div>
      <div className="mono mt-1 text-xs text-ink-3">
        usuarios {s.users_imported} · reseñas nuevas {s.reviews_created} · ediciones {s.reviews_edited} · eliminaciones {s.reviews_deleted} · omitidas {s.skipped} · ya importadas {s.duplicates} · errores {s.errors} · {s.duration_ms} ms{s.more_pending ? " · quedan filas: vuelva a sincronizar" : ""}
      </div>
      <div className="mt-1 text-xs">{state.analysis}</div>
    </div>
  );
}
