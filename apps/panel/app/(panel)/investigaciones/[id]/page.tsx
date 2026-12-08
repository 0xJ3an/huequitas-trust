import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { CheckCircle2, ListChecks, PlayCircle, ShieldCheck, XCircle } from "lucide-react";
import { all, getInvestigation, INVESTIGATION_RULES, recordCustody, reviewInvestigation } from "@huequitas/core";
import { requireSession } from "@/lib/auth";
import { fmtDate, Hash, LevelBadge, PageHeader, Section } from "@/components/ui";
import { ACTION_TEXT } from "@/lib/labels";

export const metadata = { title: "Dictamen IA" };

async function review(formData: FormData) {
  "use server";
  const s = await requireSession();
  const id = String(formData.get("id"));
  const verdict = formData.get("verdict") === "endorsed" ? "endorsed" : "rejected";
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000);
  if (!/^inv_[a-f0-9]{12}$/.test(id) || note.length < 10) redirect(`/investigaciones/${id}?e=1`);
  await reviewInvestigation(id, s.user, verdict, note);
  revalidatePath(`/investigaciones/${id}`);
  redirect(`/investigaciones/${id}`);
}

const DIM_COLOR: Record<string, string> = { textual: "var(--s1)", conductual: "var(--s2)", relacional: "var(--s3)", forense: "var(--node-device)" };

interface Finding { claim: string; dimension: string; evidence_seqs: number[] }
interface Dossier { hypothesis: string; findings: Finding[]; related_accounts: string[]; replicated_pattern: boolean; suggested_priority: string; confidence: number; limitations: string; recommended_human_action: string }
interface Trace { step: number; tool: string; args: Record<string, unknown>; ok: boolean; summary: string; ms: number; mcp_request_id?: string }

export default async function InvestigationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ e?: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  const { e } = await searchParams;
  if (!/^inv_[a-f0-9]{12}$/.test(id)) notFound();
  const inv = await getInvestigation(id);
  if (!inv) notFound();
  await recordCustody(inv.case_id, null, s.user, "consulta_dictamen", "Revisión del dictamen de IA", { investigation_id: id });
  const d = inv.dossier as unknown as Dossier;
  const v = inv.validation as { evidence_cap?: string; dimensions_cited?: string[]; cited_events?: number; rules_version?: string; analysis_dimensions?: number; coordinated?: boolean };
  const trace = inv.trace as Trace[];
  const seqs = [...new Set(d.findings.flatMap((f) => f.evidence_seqs))];
  const evs = new Map((await all<{ seq: number; ts: string; type: string; user_hash: string | null; session_id: string | null; hash: string }>(
    `SELECT seq, ts, type, user_hash, session_id, hash FROM events WHERE seq IN (${seqs.map(() => "?").join(",") || "NULL"})`, ...seqs)).map((r) => [r.seq, r]));

  return (
    <>
      <PageHeader eyebrow="Operaciones · dictamen de IA" title={`Dictamen ${id}`}
        description={<>Caso <Link className="mono text-accent" href={`/alertas/${inv.case_id}`}>{inv.case_id}</Link> · agente <span className="mono">{inv.agent}</span> · {inv.provider}{inv.model ? ` (${inv.model})` : ""} · {fmtDate(inv.created_at, true)} · hash <Hash value={inv.hash} n={16} /></>}
        actions={<Link className="btn-primary" href={`/alertas/${inv.case_id}`}>Ir al caso para la decisión final</Link>} />

      <div className="grid gap-3 xl:grid-cols-3">
        <div className="min-w-0 space-y-3 xl:col-span-2">
          <Section title="Hipótesis investigativa" actions={<div className="flex items-center gap-2"><LevelBadge level={d.suggested_priority} size="md" /><span className="mono text-[12px] text-ink-2">conf. {d.confidence.toFixed(2)}</span></div>}>
            <p className="text-[14px] leading-relaxed">{d.hypothesis}</p>
            {d.replicated_pattern && <p className="mt-2 text-[12.5px]" style={{ color: "var(--lvl-high)" }}>Patrón de comportamiento replicado en {d.related_accounts.length} cuentas relacionadas.</p>}
          </Section>

          <Section title={`Hallazgos con evidencia citada (${d.findings.length})`} flush>
            <ol className="divide-y divide-line">
              {d.findings.map((f, i) => (
                <li key={i} className="px-3.5 py-3">
                  <div className="flex items-start gap-2">
                    <span className="mono mt-0.5 text-[11px] text-ink-3">H{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: DIM_COLOR[f.dimension] }}><span className="size-1.5 rounded-full" style={{ background: DIM_COLOR[f.dimension] }} />{f.dimension}</div>
                      <p className="text-[13px]">{f.claim}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {f.evidence_seqs.map((q) => {
                          const ev = evs.get(q);
                          return ev?.session_id ? (
                            <Link key={q} href={`/replay/${ev.session_id}`} className="chip hover:border-accent" title={`${ev.hash}`}>
                              <PlayCircle className="size-3" /><span className="mono">seq {q}</span><span className="text-ink-3">{ACTION_TEXT[ev.type] ?? ev.type}</span><span className="mono text-ink-3">{ev.user_hash?.slice(4, 10)}</span>
                            </Link>
                          ) : <span key={q} className="chip mono">seq {q}</span>;
                        })}
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </Section>

          <div className="grid gap-3 md:grid-cols-2">
            <Section title="Limitaciones declaradas"><p className="text-[12.5px] text-ink-2">{d.limitations}</p></Section>
            <Section title="Acción humana recomendada"><p className="text-[12.5px] text-ink-2">{d.recommended_human_action}</p></Section>
          </div>

          <Section title={`Traza del agente vía MCP (${trace.length} llamadas)`} description="Cada llamada quedó registrada también en la auditoría del servidor MCP" flush>
            <ol className="mono divide-y divide-line text-[11.5px]">
              {trace.map((t) => (
                <li key={t.step} className="grid grid-cols-[26px_200px_1fr_60px] gap-2 px-3.5 py-1.5">
                  <span className="text-ink-3">{t.step}</span>
                  <span className={t.ok ? "text-accent" : "text-[var(--lvl-critical)]"}>{t.tool}</span>
                  <span className="truncate text-ink-2" title={t.summary}>{t.summary}</span>
                  <span className="text-right text-ink-3">{t.ms} ms</span>
                </li>
              ))}
            </ol>
          </Section>
        </div>

        <div className="min-w-0 space-y-3">
          <Section title="Validación de reglas MCP" description={v.rules_version} actions={<ListChecks className="size-4 text-ink-3" />}>
            <ul className="space-y-1.5 text-[12px]">
              {INVESTIGATION_RULES.map((r) => (
                <li key={r.id} className="flex gap-2"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0" style={{ color: "var(--good)" }} /><span><b className="mono">{r.id}</b> {r.title}</span></li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 border-t border-line pt-3 text-[12px]">
              <div className="flex justify-between"><dt className="text-ink-3">Eventos citados verificados</dt><dd className="mono">{v.cited_events}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-3">Dimensiones citadas</dt><dd className="mono">{v.dimensions_cited?.join(", ")}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-3">Tope de prioridad por evidencia</dt><dd className="mono">{v.evidence_cap}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-3">Patrón coordinado verificado</dt><dd className="mono">{v.coordinated ? "sí" : "no"}</dd></div>
            </dl>
          </Section>

          {d.related_accounts.length > 0 && (
            <Section title="Cuentas relacionadas">
              <ul className="space-y-1">{d.related_accounts.map((u) => <li key={u}><Link className="hover:text-accent" href={`/usuarios/${u}`}><Hash value={u} n={20} /></Link></li>)}</ul>
              <Link href={`/grafo?user=${d.related_accounts[0]}`} className="btn-ghost mt-2 w-full justify-center py-1 text-[12px]">Ver red en el grafo</Link>
            </Section>
          )}

          <Section title="Revisión manual del dictamen" actions={<ShieldCheck className="size-4 text-ink-3" />}>
            {inv.status !== "pending_review" ? (
              <div className="text-[12.5px]">
                <div className="flex items-center gap-2 font-medium">{inv.status === "endorsed" ? <CheckCircle2 className="size-4" style={{ color: "var(--good)" }} /> : <XCircle className="size-4" style={{ color: "var(--lvl-critical)" }} />}{inv.status === "endorsed" ? "Respaldado" : "Rechazado"} por {inv.reviewed_by}</div>
                <p className="mt-1 text-ink-2">{inv.review_note}</p>
                <p className="mono mt-1 text-[11px] text-ink-3">{fmtDate(inv.reviewed_at, true)}</p>
              </div>
            ) : (
              <form action={review} className="space-y-2.5">
                <input type="hidden" name="id" value={id} />
                <textarea name="note" rows={3} minLength={10} required className="input" placeholder="Valoración del analista sobre la hipótesis y la evidencia…" />
                {e && <p className="text-[11.5px]" style={{ color: "var(--lvl-critical)" }}>La nota debe tener al menos 10 caracteres.</p>}
                <div className="grid grid-cols-2 gap-2">
                  <button name="verdict" value="endorsed" className="btn-primary justify-center">Respaldar</button>
                  <button name="verdict" value="rejected" className="btn-ghost justify-center">Rechazar</button>
                </div>
                <p className="text-[11px] text-ink-3">Respaldar el dictamen no sanciona a nadie: la decisión sobre la reseña se registra en el caso.</p>
              </form>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
