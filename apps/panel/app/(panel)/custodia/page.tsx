import Link from "next/link";
import { custodyLog, GENESIS, canonicalJson, sha256, configuredTsas, listAnchors, verifyAnchor } from "@huequitas/core";
import { fmtDate, Hash, PageHeader, Section } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { anchorNowAction, verifyAnchorAction } from "./actions";
import { CheckCircle2, XCircle } from "lucide-react";

export const metadata = { title: "Cadena de custodia" };
export const dynamic = "force-dynamic";

type Row = { seq: number; case_id: string | null; subject: string | null; actor: string; action: string; purpose: string; at: string; details: string | null; prev_hash: string; hash: string };

export default async function CustodyPage({ searchParams }: { searchParams: Promise<{ v?: string; e?: string; anclado?: string }> }) {
  const sp = await searchParams;
  const rows = (await custodyLog() as Row[]);
  const [anchors, session] = await Promise.all([listAnchors(30), getSession()]);
  const verification = sp.v ? await verifyAnchor(sp.v) : null;
  const tsas = configuredTsas();
  // Verificación de la cadena de custodia completa (orden ascendente)
  const asc = [...rows].sort((a, b) => a.seq - b.seq);
  let prev = asc[0]?.seq === 1 ? GENESIS : asc[0]?.prev_hash;
  let ok = true;
  for (const r of asc) {
    const body = { case_id: r.case_id, subject: r.subject, actor: r.actor, action: r.action, purpose: r.purpose, at: r.at, details: r.details ? JSON.parse(r.details) : null };
    if (r.prev_hash !== prev || sha256(prev + canonicalJson(body)) !== r.hash) { ok = false; break; }
    prev = r.hash;
  }
  return (
    <>
      <PageHeader title="Cadena de custodia" description="Quién accedió a la evidencia, cuándo y con qué finalidad. Registro encadenado con SHA-256 (NIST SP 800-61r3 · LOPDP)." />
      <div className="mb-4 inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm">
        {ok ? <CheckCircle2 className="size-4" style={{ color: "var(--good)" }} /> : <XCircle className="size-4" style={{ color: "var(--lvl-critical)" }} />}
        {ok ? `Últimos ${rows.length} registros verificados` : "Inconsistencia detectada en la cadena de custodia"}
      </div>
      <div id="anclajes" className="scroll-mt-4" />
      <Section title="Anclajes externos (RFC 3161)" className="mb-4"
        description={<>Cada anclaje sella con una autoridad de sellado de tiempo independiente el resumen SHA-256 de las cabezas de la cadena de eventos y de la cadena de custodia (y del anclaje previo). Solo sale del sistema ese resumen. Un anclaje prueba que el registro existía así en esa fecha: cualquier reescritura posterior deja de coincidir. Autoridades: {tsas.length ? tsas.map((u) => new URL(u).host).join(" · ") : "deshabilitado (ANCHOR_TSA_URLS=off)"} · automático cada {process.env.ANCHOR_INTERVAL_HOURS ?? 6} h si hubo cambios.</>}
        actions={session?.role === "admin" && tsas.length ? <form action={anchorNowAction}><button className="btn-ghost">Anclar ahora</button></form> : null}>
        {sp.e && <p className="mb-3 text-xs" style={{ color: "var(--lvl-critical)" }}>⚠ {sp.e === "origen" ? "Origen no válido" : sp.e}</p>}
        {sp.anclado && <p className="mb-3 text-xs" style={{ color: "var(--good)" }}>✓ {sp.anclado} sello(s) obtenidos y verificados.</p>}
        {verification && (
          <div className={`mb-3 rounded-[3px] border p-3 text-xs ${verification.ok ? "border-[var(--good)]" : "border-[var(--lvl-critical)]"}`}>
            <div className="mb-1 flex items-center gap-2 font-medium">{verification.ok ? <CheckCircle2 className="size-4" style={{ color: "var(--good)" }} /> : <XCircle className="size-4" style={{ color: "var(--lvl-critical)" }} />}
              Anclaje {verification.anchor_id}: {verification.ok ? "verificado de forma independiente" : "NO verificado"}</div>
            <div className="grid gap-x-6 gap-y-0.5 text-ink-2 sm:grid-cols-2">
              <span>Eventos hasta seq {verification.events_seq}: {verification.events_ok ? "coinciden" : "no coinciden"}</span>
              <span>Custodia hasta seq {verification.custody_seq}: {verification.custody_ok ? "coincide" : "no coincide"}</span>
              <span>Resumen recalculado: {verification.digest_ok ? "idéntico" : "distinto"}</span>
              <span>Sello y firma CMS: {verification.token_ok ? "válidos" : "no válidos"} · {verification.chain_trusted ? "cadena a raíz de confianza" : "raíz propia de la TSA"}</span>
              <span>Fecha sellada: {verification.gen_time ? fmtDate(verification.gen_time, true) : "—"}</span>
              <span className="truncate">Firmante: {verification.signer ?? "—"}</span>
            </div>
            {!verification.ok && verification.errors.length > 0 && <p className="mt-1 text-ink-3">{verification.errors.join(" · ")}</p>}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-xs">
            <thead className="border-b border-line text-left text-ink-3">
              <tr>{["Fecha sellada", "Autoridad", "Estado", "Eventos / custodia", "Resumen anclado", "Serie", ""].map((h) => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {anchors.map((a) => (
                <tr key={a.anchor_id}>
                  <td className="mono px-2 py-1.5">{a.gen_time ? fmtDate(a.gen_time, true) : fmtDate(a.created_at, true)}</td>
                  <td className="px-2 py-1.5">{new URL(a.tsa_url).host}</td>
                  <td className="px-2 py-1.5">{a.status === "anchored"
                    ? <span style={{ color: "var(--good)" }}>sellado{a.chain_trusted ? " · raíz de confianza" : ""}</span>
                    : <span style={{ color: "var(--lvl-critical)" }} title={a.error ?? ""}>{a.status === "invalid" ? "sello no válido" : "fallido"}</span>}</td>
                  <td className="mono px-2 py-1.5">#{a.events_seq} / #{a.custody_seq}</td>
                  <td className="px-2 py-1.5"><Hash value={a.digest} /></td>
                  <td className="mono px-2 py-1.5 text-ink-3">{a.serial ? a.serial.slice(0, 16) : "—"}</td>
                  <td className="px-2 py-1.5 text-right">{a.token_b64 && <form action={verifyAnchorAction}><input type="hidden" name="anchor_id" value={a.anchor_id} /><button className="text-accent hover:underline">Verificar</button></form>}</td>
                </tr>
              ))}
              {!anchors.length && <tr><td colSpan={7} className="px-2 py-4 text-center text-ink-3">Sin anclajes todavía.</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-xs">
            <thead className="border-b border-line bg-surface-2 text-left text-ink-3">
              <tr>{["#", "Fecha y hora", "Actor", "Acción", "Finalidad", "Caso / sujeto", "hash"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.seq}>
                  <td className="mono px-3 py-2 text-ink-3">{r.seq}</td>
                  <td className="mono px-3 py-2">{fmtDate(r.at, true)}</td>
                  <td className="px-3 py-2 font-medium">{r.actor}</td>
                  <td className="px-3 py-2">{r.action.replaceAll("_", " ")}</td>
                  <td className="max-w-xs truncate px-3 py-2 text-ink-2">{r.purpose}</td>
                  <td className="px-3 py-2">
                    {r.case_id ? <Link className="mono text-accent hover:underline" href={`/alertas/${r.case_id}`}>{r.case_id}</Link> : r.subject ? <Link href={`/usuarios/${r.subject}`}><Hash value={r.subject} /></Link> : "—"}
                  </td>
                  <td className="px-3 py-2"><Hash value={r.hash} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
