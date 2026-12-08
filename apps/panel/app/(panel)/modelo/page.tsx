import Link from "next/link";
import { activeModel, activeThresholds, all, FEATURES, LEVEL_LABEL, listModels, type EvaluationMetrics } from "@huequitas/core";
import { aiConfigView, AI_PROVIDERS } from "@huequitas/core";
import { ContributionChart } from "@/components/charts";
import { fmtDate, Hash, LevelBadge, PageHeader, Section, Stat } from "@/components/ui";
import { Lock, ShieldCheck } from "lucide-react";

export const metadata = { title: "Modelo e IA" };

const CONTROLS = [
  ["Mínimo privilegio", "El servicio analítico solo lee mediante MCP con un token de alcance read:basic."],
  ["Solo lectura", "Ninguna herramienta MCP modifica la plataforma; la única operación con efectos es proponer un dictamen a la cola de revisión humana (R1–R10)."],
  ["Seudonimización", "Identificadores HMAC-SHA256; identidad real cifrada AES-256-GCM en una bóveda separada."],
  ["Validación de entradas", "Esquemas zod estrictos en rastreador y MCP; detección de inyección de instrucciones (OWASP LLM01) con normalización Unicode; si hay sospecha, las señales de la IA se descartan para el IPR."],
  ["Validación de salidas", "Salida estructurada de la IA validada y acotada a [0,1]; la IA no decide la prioridad."],
  ["Minimización de PII", "Correos, teléfonos, cédulas y URLs se redactan antes de enviar texto a la API de IA."],
  ["Revisión humana", "Alertas media/alta/crítica requieren decisión documentada; sin sanciones automáticas."],
  ["Versionado", "preprocessing_version, model_version y threshold_version en cada resultado y consulta."],
  ["Validación y calibración", "Validación cruzada por usuario/campaña y temporal; coeficientes βⱼ ≥ 0 (señales de riesgo) y calibración de Platt fuera de pliegue."],
  ["Calidad de la evidencia", "Cada IPR e IRU muestra cobertura de señales, intervalo por faltantes y una calificación A–D."],
  ["Anclaje externo", "Las cabezas de las cadenas de eventos y custodia se sellan con autoridades RFC 3161 independientes."],
  ["Mejora continua", "Deriva (PSI) frente a la distribución de entrenamiento y distribución de falsos positivos de la revisión humana."],
];

export default async function ModelPage() {
  const m = await activeModel();
  const thr = await activeThresholds();
  const versions = await listModels();
  const metrics = m.metrics as EvaluationMetrics | null;
  const cfg = m.training_config as { validation?: EvaluationMetrics; overall?: EvaluationMetrics; n_train?: number; n_validation?: number; n_test?: number; seed?: number; l2?: number; epochs?: number; learning_rate?: number };
  // Agregación en la aplicación (portable entre PostgreSQL y SQLite)
  const aiRows = await all<{ review_id: string; ai: string | null }>("SELECT review_id, ai FROM analyses");
  const provCount = new Map<string, number>();
  const injected = new Set<string>();
  for (const r of aiRows) {
    let ai: { provider?: string; injection_suspected?: boolean } = {};
    try { ai = r.ai ? JSON.parse(r.ai) : {}; } catch { /* ignorado */ }
    const p = ai.provider ?? "—";
    provCount.set(p, (provCount.get(p) ?? 0) + 1);
    if (ai.injection_suspected) injected.add(r.review_id);
  }
  const providers = [...provCount].map(([p, n]) => ({ p, n }));
  const injections = injected.size;
  const ai = await aiConfigView();
  const aiEnabled = ai.provider !== "local" && ai.key_set;

  return (
    <>
      <PageHeader title="Modelo logístico e integración de IA" description={<>pᵢ = 1 / (1 + e^(−zᵢ)), zᵢ = β₀ + Σ βⱼ·x̃ⱼ, IPRᵢ = 100·pᵢ. La IA extrae señales textuales; la priorización la calcula el modelo interpretable y versionado. <Link href="/modelo/validacion" className="text-accent hover:underline">Validación y calibración →</Link> · <Link href="/modelo/monitoreo" className="text-accent hover:underline">Deriva y falsos positivos →</Link></>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Modelo activo" value={<span className="mono text-lg">{m.model_version}</span>} hint={`${m.preprocessing_version} · ${thr.threshold_version}`} />
        <Stat label="Precisión (test)" value={metrics?.precision.toFixed(3) ?? "—"} />
        <Stat label="Exhaustividad (test)" value={metrics?.recall.toFixed(3) ?? "—"} />
        <Stat label="F1 (test)" value={metrics?.f1.toFixed(3) ?? "—"} />
        <Stat label="AUC ROC (test)" value={metrics?.auc.toFixed(3) ?? "—"} hint={metrics ? `Brier ${metrics.brier}` : undefined} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <Section className="lg:col-span-3" title="Coeficientes βⱼ (variables estandarizadas)" description={`β₀ = ${m.intercept.toFixed(3)} · positivo ⇒ aumenta la prioridad`}>
          <ContributionChart data={FEATURES.map((f, j) => ({ label: `${f.key.split("_")[0]} ${f.label}`, contribution: m.coefficients[j], value: m.coefficients[j] }))} />
        </Section>
        <div className="space-y-4 lg:col-span-2">
          <Section title="Matriz de confusión (test, IPR ≥ 60)" description={`${metrics?.n ?? 0} casos · ${metrics?.positives ?? 0} positivos`}>
            {metrics ? (
              <div className="grid grid-cols-[auto_1fr_1fr] gap-1 text-center text-sm">
                <div /><div className="label py-1">Pred. prioritaria</div><div className="label py-1">Pred. no prioritaria</div>
                <div className="label flex items-center pr-2">Real +</div>
                <div className="rounded-lg bg-accent-soft py-4"><div className="mono text-xl">{metrics.tp}</div><div className="text-[11px] text-ink-3">VP</div></div>
                <div className="rounded-lg bg-surface-2 py-4"><div className="mono text-xl">{metrics.fn}</div><div className="text-[11px] text-ink-3">FN</div></div>
                <div className="label flex items-center pr-2">Real −</div>
                <div className="rounded-lg bg-surface-2 py-4"><div className="mono text-xl">{metrics.fp}</div><div className="text-[11px] text-ink-3">FP</div></div>
                <div className="rounded-lg bg-accent-soft py-4"><div className="mono text-xl">{metrics.tn}</div><div className="text-[11px] text-ink-3">VN</div></div>
              </div>
            ) : <p className="text-sm text-ink-3">Modelo ilustrativo sin validación (ejecute npm run pipeline).</p>}
          </Section>
          <Section title="Umbrales de prioridad" description={`${thr.threshold_version} · provisionales, recalibrables sin tocar coeficientes`}>
            <ul className="space-y-1.5 text-sm">
              {thr.bands.map((b, i) => (
                <li key={b.level} className="flex items-center justify-between"><LevelBadge level={b.level} /><span className="mono text-ink-2">{b.min} – {i === 0 ? 100 : thr.bands[i - 1].min}</span></li>
              ))}
            </ul>
          </Section>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Section title="Calibración (test)" description="Probabilidad media predicha vs. tasa observada">
          <table className="w-full text-xs">
            <thead className="text-left text-ink-3"><tr><th className="py-1 font-medium">Intervalo pᵢ</th><th className="text-right font-medium">Predicha</th><th className="text-right font-medium">Observada</th><th className="text-right font-medium">n</th></tr></thead>
            <tbody className="divide-y divide-line">{metrics?.calibration.map((c) => <tr key={c.bin}><td className="mono py-1.5">{c.bin}</td><td className="mono text-right">{c.mean_predicted}</td><td className="mono text-right">{c.observed_rate}</td><td className="mono text-right text-ink-3">{c.n}</td></tr>)}</tbody>
          </table>
        </Section>
        <Section title="Entrenamiento reproducible">
          <dl className="space-y-1.5 text-xs">
            {[["Partición (entren./valid./test)", `${cfg.n_train ?? "—"} / ${cfg.n_validation ?? "—"} / ${cfg.n_test ?? "—"}`], ["Semilla", cfg.seed], ["Regularización L2", cfg.l2], ["Épocas · tasa", `${cfg.epochs} · ${cfg.learning_rate}`], ["F1 validación", cfg.validation?.f1], ["F1 global", cfg.overall?.f1], ["Creado", fmtDate(m.created_at)]].map(([k, v]) => (
              <div key={String(k)} className="flex justify-between gap-2"><dt className="text-ink-3">{k}</dt><dd className="mono">{String(v ?? "—")}</dd></div>
            ))}
            <div className="flex justify-between gap-2"><dt className="text-ink-3">Hash del dataset</dt><dd><Hash value={m.dataset_hash} n={16} /></dd></div>
          </dl>
          <div className="mt-3 border-t border-line pt-3">
            <div className="label mb-1.5">Versiones</div>
            <ul className="space-y-1 text-xs">{versions.map((v) => <li key={v.model_version} className="flex justify-between"><span className="mono">{v.model_version}</span><span className="text-ink-3">{v.active ? "activo" : fmtDate(v.created_at)}</span></li>)}</ul>
          </div>
        </Section>
        <Section title="Integración de IA (API)" description={aiEnabled ? `${AI_PROVIDERS[ai.provider]} · ${ai.model}` : "Heurística NLP local (active Claude o ChatGPT en Configuración › IA y MCP)"}>
          <ul className="space-y-1.5 text-xs">
            {providers.map((p) => <li key={p.p} className="flex justify-between"><span className="mono">{p.p}</span><span className="mono text-ink-2">{p.n} análisis</span></li>)}
            <li className="flex justify-between"><span>Intentos de inyección detectados</span><span className="mono">{injections}</span></li>
            <li className="flex justify-between"><span>Caché de evaluaciones (control de costo)</span><span className="mono">{(await all<{ n: number }>("SELECT COUNT(*) n FROM ai_cache"))[0].n}</span></li>
          </ul>
          <p className="mt-3 text-xs text-ink-3">Niveles: {Object.values(LEVEL_LABEL).join(" · ")}. La IA nunca accede a la base de datos ni ejecuta acciones.</p>
        </Section>
      </div>

      <Section className="mt-4" title="Controles de seguridad implementados (Tabla 16)" actions={<ShieldCheck className="size-4 text-ink-3" />}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {CONTROLS.map(([t, d]) => (
            <div key={t} className="rounded-lg border border-line p-3">
              <div className="flex items-center gap-2 text-sm font-medium"><Lock className="size-3.5 text-ink-3" />{t}</div>
              <p className="mt-1 text-xs text-ink-2">{d}</p>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}
