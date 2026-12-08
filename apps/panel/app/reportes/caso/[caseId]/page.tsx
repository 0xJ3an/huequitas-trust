import { notFound } from "next/navigation";
import { caseReport, DECISIONS, investigationsForCase, type Decision } from "@huequitas/core";
import { requireSession } from "@/lib/auth";
import { ReportShell, RSection, type ReportHeader } from "@/components/report-shell";
import { fmtDate, LevelBadge, ScoreBar } from "@/components/ui";
import { ACTION_TEXT } from "@/lib/labels";

export const metadata = { title: "Informe de caso" };

export default async function CaseReportPage({ params }: { params: Promise<{ caseId: string }> }) {
  const s = await requireSession();
  const { caseId } = await params;
  if (!/^CASE-[A-F0-9]{10}$/.test(caseId)) notFound();
  const report = await caseReport(caseId, s.user, "Consulta de informe de caso en el panel");
  if (!report) notFound();
  const b = report.body;
  const a = b.analysis;
  const versions = b.review_versions as unknown as { version: number; rating: number; text: string; recorded_at: string; text_sha256: string }[];

  return (
    <ReportShell back={`/alertas/${caseId}`} title={`Informe forense ${caseId}`} header={report.header as ReportHeader} hash={report.integrity.content_hash}
      subtitle={<>Reseña <span className="mono">{a.review_id}</span> · usuario <span className="mono">{a.user_hash}</span></>}>
      <RSection title="1. Resultado del servicio analítico">
        <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
          <div><div className="text-5xl font-semibold tnum">{a.ipr.toFixed(1)}</div><div className="mt-2"><LevelBadge level={a.priority_level} size="md" /></div></div>
          <div className="space-y-2 text-sm text-ink-2">
            <ScoreBar value={a.ipr} />
            <p>pᵢ = {a.probability_suspicious} · {a.model_version} / {a.preprocessing_version} / {a.threshold_version} · {a.dimensions} dimensión(es) correlacionada(s).</p>
            <p>Señales principales: {a.main_signals.join("; ") || "—"}.</p>
            {a.level_adjustment && <p>{a.level_adjustment}</p>}
            <p>Acción recomendada: {a.recommended_action}</p>
            <p className="font-medium text-ink">{a.decision_notice}</p>
          </div>
        </div>
      </RSection>

      <RSection title="2. Vector de características y contribuciones">
        <table className="w-full text-xs"><thead className="text-left text-ink-3"><tr><th className="py-1">Variable</th><th className="text-right">xⱼ</th><th className="text-right">βⱼ</th><th className="text-right">βⱼ·x̃ⱼ</th><th>Efecto</th></tr></thead>
          <tbody className="divide-y divide-line">{a.feature_contributions.map((c) => <tr key={c.key}><td className="py-1">{c.key} — {c.label}</td><td className="mono text-right">{c.value}</td><td className="mono text-right">{c.beta}</td><td className="mono text-right">{c.contribution}</td><td>{c.effect === "increases_priority" ? "aumenta" : c.effect === "decreases_priority" ? "reduce" : "neutro"}</td></tr>)}</tbody></table>
        <p className="mt-2 text-xs text-ink-3">Evaluación textual: {a.ai.provider}{a.ai.model ? ` (${a.ai.model})` : ""}{a.ai.rationale ? ` — “${a.ai.rationale}”` : ""}{a.ai.injection_suspected ? " · intento de inyección detectado" : ""}.</p>
      </RSection>

      <RSection title="3. Versiones preservadas de la reseña">
        {versions.map((v) => (
          <div key={v.version} className="mb-2 rounded-lg border border-line p-3 text-sm">
            <div className="mb-1 text-xs text-ink-3">v{v.version} · {v.rating}★ · {fmtDate(v.recorded_at, true)} · SHA-256 <span className="mono">{v.text_sha256.slice(0, 24)}…</span></div>
            {v.text}
          </div>
        ))}
      </RSection>

      <RSection title={`4. Línea de tiempo con marca temporal (${b.timeline.length} eventos)`}>
        <table className="w-full text-xs"><thead className="text-left text-ink-3"><tr><th className="py-1">seq</th><th>Marca temporal (UTC−5)</th><th>Evento</th><th>Usuario</th><th>hash</th></tr></thead>
          <tbody className="divide-y divide-line">{b.timeline.map((e) => <tr key={e.seq}><td className="mono py-1 text-ink-3">{e.seq}</td><td className="mono">{fmtDate(e.ts, true)}</td><td>{ACTION_TEXT[e.type] ?? e.type}</td><td className="mono">{e.user_hash?.slice(0, 14) ?? "—"}</td><td className="mono text-ink-3">{e.hash.slice(0, 16)}</td></tr>)}</tbody></table>
      </RSection>

      <RSection title="5. Integridad de la evidencia">
        <p className="text-sm text-ink-2">Raíz de Merkle registrada <span className="mono text-xs">{b.integrity.evidence_root_recorded}</span>; recalculada <span className="mono text-xs">{b.integrity.evidence_root_recomputed}</span> — {b.integrity.evidence_intact ? "COINCIDEN" : "NO COINCIDEN"}. Hash del paquete forense <span className="mono text-xs">{b.package_hash}</span>.</p>
      </RSection>

      <RSection title="6. Dictámenes del agente de IA (vía MCP, reglas R1–R10)">
        {(await investigationsForCase(caseId)).length === 0 ? <p className="text-sm text-ink-3">Sin dictámenes de IA.</p> : (await investigationsForCase(caseId)).map((i) => {
          const d = i.dossier as { hypothesis: string; findings: { claim: string; dimension: string; evidence_seqs: number[] }[]; limitations: string };
          return (
            <div key={i.investigation_id} className="mb-3 rounded-[3px] border border-line p-3 text-sm">
              <div className="mb-1 text-xs text-ink-3"><span className="mono">{i.investigation_id}</span> · {i.provider}{i.model ? ` (${i.model})` : ""} · {fmtDate(i.created_at, true)} · prioridad sugerida {i.suggested_priority} · confianza {i.confidence} · estado {i.status === "pending_review" ? "pendiente de revisión" : i.status === "endorsed" ? `respaldado por ${i.reviewed_by}` : `rechazado por ${i.reviewed_by}`}</div>
              <p className="font-medium">{d.hypothesis}</p>
              <ul className="mt-1 list-disc pl-5 text-ink-2">{d.findings.map((f, k) => <li key={k}>[{f.dimension}] {f.claim} <span className="mono text-xs text-ink-3">(seq {f.evidence_seqs.join(", ")})</span></li>)}</ul>
              <p className="mt-1 text-xs text-ink-3">Limitaciones: {d.limitations}</p>
              {i.review_note && <p className="mt-1 text-xs">Nota del analista: {i.review_note}</p>}
            </div>
          );
        })}
      </RSection>

      <RSection title="7. Revisión humana del caso">
        {(b.human_reviews as { id: string; reviewer: string; decision: Decision; justification: string; recorded_at: string; hash: string }[]).length === 0
          ? <p className="text-sm text-ink-3">Pendiente de revisión humana.</p>
          : (b.human_reviews as { id: string; reviewer: string; decision: Decision; justification: string; recorded_at: string; hash: string }[]).map((h) => (
            <p key={h.id} className="text-sm"><span className="font-medium">{DECISIONS[h.decision]}</span> — {h.justification} <span className="text-xs text-ink-3">({h.reviewer}, {fmtDate(h.recorded_at, true)}, {h.hash.slice(0, 16)})</span></p>
          ))}
      </RSection>
    </ReportShell>
  );
}
