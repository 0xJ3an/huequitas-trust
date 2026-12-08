import Link from "next/link";
import { activeModel, FEATURES, type ValidationReport } from "@huequitas/core";
import { PageHeader, Section, Stat } from "@/components/ui";
import { FoldTable, fx, Reliability } from "@/components/model-ui";

export const metadata = { title: "Validación del modelo" };
export const dynamic = "force-dynamic";

export default async function ValidationPage() {
  const m = await activeModel();
  const cfg = m.training_config as { validation_report?: ValidationReport; calibration?: { a: number; b: number; method: string }; nonnegative?: boolean; uncalibrated?: { intercept: number; coefficients: number[] } };
  const v = cfg.validation_report;
  if (!v) {
    return (<>
      <PageHeader title="Validación del modelo" description={`El modelo activo (${m.model_version}) se entrenó antes de la validación cruzada. Reentrene con «npm run train» para generar el informe.`} />
    </>);
  }
  const chosen = v.chosen === "constrained" ? v.constrained : v.unconstrained;
  return (
    <>
      <PageHeader eyebrow={`Modelo activo ${m.model_version} · ${new Date(v.created_at).toLocaleDateString("es-EC")}`} title="Validación cruzada, coeficientes y calibración"
        description={<>Validación agrupada por <b>usuario/campaña</b> (ninguna cuenta ni campaña aparece a la vez en entrenamiento y prueba) y <b>temporal</b> con ventana creciente (se entrena con el pasado y se evalúa en el periodo siguiente). Las métricas son fuera de pliegue. <Link href="/modelo" className="text-accent hover:underline">← Modelo e IA</Link></>} />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Casos etiquetados" value={v.n} hint={`${v.positives} positivos · ${v.groups} grupos`} />
        <Stat label="AUC por usuario" value={fx(chosen.user.mean.auc)} hint={`± ${fx(chosen.user.sd.auc)}`} />
        <Stat label="AUC temporal" value={fx(chosen.temporal.mean.auc)} hint={`± ${fx(chosen.temporal.sd.auc)}`} />
        <Stat label="F1 por usuario" value={fx(chosen.user.mean.f1)} hint="umbral IPR 60" />
        <Stat label="ECE (calibración)" value={`${fx(v.calibration.ece_before)} → ${fx(v.calibration.ece_after)}`} hint="antes → después de Platt" />
      </div>

      <Section title="Variante elegida" className="mb-4">
        <p className="text-sm">{v.choice_reason}</p>
        <div className="mt-3 grid gap-3 text-xs md:grid-cols-2">
          {([["Sin restricción", v.unconstrained], ["Monótona (βⱼ ≥ 0)", v.constrained]] as const).map(([t, s]) => (
            <div key={t} className={`rounded-[3px] border p-3 ${(t.startsWith("Mon") ? "constrained" : "unconstrained") === v.chosen ? "border-accent" : "border-line"}`}>
              <div className="mb-1 font-medium">{t}{(t.startsWith("Mon") ? "constrained" : "unconstrained") === v.chosen && <span className="ml-2 text-accent">· elegida</span>}</div>
              <div className="mono">Usuario: AUC {fx(s.user.mean.auc)} ± {fx(s.user.sd.auc)} · F1 {fx(s.user.mean.f1)} · ECE {fx(s.user.mean.ece)}</div>
              <div className="mono">Temporal: AUC {fx(s.temporal.mean.auc)} ± {fx(s.temporal.sd.auc)} · F1 {fx(s.temporal.mean.f1)} · ECE {fx(s.temporal.mean.ece)}</div>
            </div>
          ))}
        </div>
      </Section>

      <div className="mb-4 grid gap-4 xl:grid-cols-2">
        <Section title={chosen.user.scheme} flush><FoldTable s={chosen.user} /></Section>
        <Section title={chosen.temporal.scheme} flush><FoldTable s={chosen.temporal} /></Section>
      </div>

      <Section title="Diagnóstico de coeficientes (modelo sin restricción)" description="Por qué una señal definida como de riesgo puede salir con β negativo" className="mb-4" flush>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-xs">
            <thead className="border-b border-line text-left text-ink-3">
              <tr>{["Señal", "β libre", "β final", "r univariada", "AUC univariada", "Mayor colinealidad", "Pliegues con β > 0", "β en pliegues (media ± DE)", "Faltantes", "Diagnóstico"].map((h) => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {v.coefficients.map((c, j) => (
                <tr key={c.key} className={c.beta < 0 ? "bg-[color-mix(in_srgb,var(--lvl-high)_8%,transparent)]" : ""}>
                  <td className="px-2 py-1.5"><span className="mono">x{j + 1}</span> {FEATURES[j].label}</td>
                  <td className={`mono px-2 py-1.5 ${c.beta < 0 ? "text-[var(--lvl-high)]" : ""}`}>{fx(c.beta)}</td>
                  <td className="mono px-2 py-1.5">{fx(m.coefficients[j])}</td>
                  <td className="mono px-2 py-1.5">{fx(c.univariate_r)}</td>
                  <td className="mono px-2 py-1.5">{fx(c.univariate_auc)}</td>
                  <td className="px-2 py-1.5"><span className="mono">{fx(c.max_collinearity.r, 2)}</span> <span className="text-ink-3">{c.max_collinearity.with.split("_")[0]}</span></td>
                  <td className="mono px-2 py-1.5">{Math.round(c.fold_positive_share * 100)} %</td>
                  <td className="mono px-2 py-1.5">{fx(c.fold_mean)} ± {fx(c.fold_sd)}</td>
                  <td className="mono px-2 py-1.5">{Math.round(c.missing_rate * 100)} %</td>
                  <td className="max-w-sm px-2 py-1.5 text-ink-2">{c.diagnosis}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-3.5 py-2 text-[11px] text-ink-3">
          {cfg.nonnegative ? "El modelo final restringe βⱼ ≥ 0 (gradiente proyectado): cada xⱼ se define como señal de riesgo, por lo que un coeficiente negativo no tiene interpretación válida; las señales con efecto nulo quedan en 0." : "El modelo final no restringe el signo de los coeficientes."}
        </p>
      </Section>

      <Section title="Recalibración de probabilidades (Platt)" description="Ajuste sobre las predicciones fuera de pliegue; se incorpora a los coeficientes, por lo que IPR = 100·σ(β₀ + Σβⱼx̃ⱼ) sigue siendo la Ec. 26">
        <div className="grid gap-6 md:grid-cols-[1fr_1fr_260px]">
          <div><div className="label mb-2">Antes</div><Reliability rows={v.calibration.reliability_before} /></div>
          <div><div className="label mb-2">Después</div><Reliability rows={v.calibration.reliability_after} /></div>
          <dl className="space-y-1 text-xs">
            <div className="flex justify-between"><dt className="text-ink-3">p′ = σ(a·z + b)</dt><dd className="mono">a = {fx(v.calibration.a)} · b = {fx(v.calibration.b)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-3">ECE</dt><dd className="mono">{fx(v.calibration.ece_before)} → {fx(v.calibration.ece_after)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-3">Brier</dt><dd className="mono">{fx(v.calibration.brier_before)} → {fx(v.calibration.brier_after)}</dd></div>
            {cfg.uncalibrated && <div className="flex justify-between"><dt className="text-ink-3">β₀ sin calibrar → calibrado</dt><dd className="mono">{fx(cfg.uncalibrated.intercept)} → {fx(m.intercept)}</dd></div>}
            <p className="pt-2 text-[11px] text-ink-3">Las etiquetas provienen de escenarios controlados y decisiones humanas; las métricas muestran que el procedimiento es reproducible, no estiman el desempeño en producción.</p>
          </dl>
        </div>
      </Section>
    </>
  );
}
