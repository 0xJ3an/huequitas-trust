/**
 * Anclajes criptográficos externos del registro forense (RFC 3161).
 *
 * Cada anclaje compromete el estado de las dos cadenas append-only (eventos y custodia) en un instante:
 *   digest = SHA-256( canonical{ events: {seq, head}, custody: {seq, head}, prev_anchor } )
 * Como cada cabeza de cadena depende de todos los eslabones anteriores, sellar el digest con una autoridad de sellado
 * de tiempo (TSA) independiente prueba ante terceros que el registro hasta ese punto existía en esa fecha y no se reescribió
 * después: una reescritura completa de la cadena (con hashes recalculados) ya no coincidiría con el anclaje externo.
 * A la TSA solo se envía el resumen (32 bytes); ningún dato personal ni del registro sale del sistema.
 */
import { canonicalJson, newId, sha256 } from "./crypto.ts";
import { all, get, run } from "./db.ts";
import { GENESIS, recordCustody, verifyEventChain } from "./events.ts";
import { requestTimeStamp, verifyTimeStamp } from "./tsa.ts";

export const DEFAULT_TSAS = ["http://timestamp.digicert.com", "https://freetsa.org/tsr"];
export function configuredTsas(): string[] {
  const v = process.env.ANCHOR_TSA_URLS?.trim();
  if (v === "off" || v === "0") return [];
  return v ? v.split(",").map((s) => s.trim()).filter(Boolean) : DEFAULT_TSAS;
}

export interface AnchorRow {
  anchor_id: string; created_at: string; events_seq: number; events_head: string; custody_seq: number; custody_head: string; prev_anchor: string | null;
  digest: string; tsa_url: string; status: string; gen_time: string | null; serial: string | null; signer: string | null; chain_trusted: number | null;
  token_b64: string | null; error: string | null; requested_by: string;
}

/** Verifica la cadena de custodia hasta `upTo` (inclusive) y devuelve su cabeza. */
export async function verifyCustodyChain(upTo?: number): Promise<{ ok: boolean; checked: number; head: string; seq: number; first_broken_seq: number | null }> {
  let prev = GENESIS, checked = 0, after = 0, lastSeq = 0;
  for (;;) {
    const rows = await all<{ seq: number; case_id: string | null; subject: string | null; actor: string; action: string; purpose: string; at: string; details: string | null; prev_hash: string; hash: string }>(
      `SELECT * FROM custody WHERE seq > ?${upTo !== undefined ? " AND seq <= ?" : ""} ORDER BY seq LIMIT 2000`, ...(upTo !== undefined ? [after, upTo] : [after]));
    if (!rows.length) break;
    for (const r of rows) {
      const body = { case_id: r.case_id, subject: r.subject, actor: r.actor, action: r.action, purpose: r.purpose, at: r.at, details: r.details ? JSON.parse(r.details) : null };
      const h = sha256(prev + canonicalJson(body));
      if (r.prev_hash !== prev || r.hash !== h) return { ok: false, checked, head: prev, seq: lastSeq, first_broken_seq: Number(r.seq) };
      prev = r.hash; checked++; after = Number(r.seq); lastSeq = after;
    }
  }
  return { ok: true, checked, head: prev, seq: lastSeq, first_broken_seq: null };
}

export const anchorDigest = (s: { events_seq: number; events_head: string; custody_seq: number; custody_head: string; prev_anchor: string | null }) =>
  sha256(canonicalJson({ events: { seq: Number(s.events_seq), head: s.events_head }, custody: { seq: Number(s.custody_seq), head: s.custody_head }, prev_anchor: s.prev_anchor }));

/** Crea un anclaje con cada TSA configurada. Solo ancla si ambas cadenas verifican íntegras. */
export async function anchorNow(actor: string, opts: { tsas?: string[]; onlyIfChanged?: boolean } = {}) {
  const tsas = opts.tsas ?? configuredTsas();
  if (!tsas.length) return { ok: false, error: "Anclaje externo deshabilitado (ANCHOR_TSA_URLS=off)", anchors: [] as AnchorRow[] };
  const ev = await verifyEventChain();
  const cu = await verifyCustodyChain();
  if (!ev.ok || !cu.ok) return { ok: false, error: `No se ancla un registro alterado (eventos ${ev.ok ? "íntegros" : `rotos en seq ${ev.first_broken_seq}`}, custodia ${cu.ok ? "íntegra" : `rota en seq ${cu.first_broken_seq}`})`, anchors: [] };
  const evSeq = Number((await get<{ s: number }>("SELECT MAX(seq) AS s FROM events"))?.s ?? 0);
  const last = await get<{ digest: string; events_seq: number; custody_seq: number }>("SELECT digest, events_seq, custody_seq FROM anchors WHERE status='anchored' ORDER BY created_at DESC LIMIT 1");
  if (opts.onlyIfChanged && last && Number(last.events_seq) === evSeq && Number(last.custody_seq) === cu.seq) return { ok: true, skipped: true, anchors: [] };
  const state = { events_seq: evSeq, events_head: ev.head_hash, custody_seq: cu.seq, custody_head: cu.head, prev_anchor: last?.digest ?? null };
  const digest = anchorDigest(state);
  const created: AnchorRow[] = [];
  for (const url of tsas) {
    const row: AnchorRow = { anchor_id: newId("anc"), created_at: new Date().toISOString(), ...state, digest, tsa_url: url, status: "failed", gen_time: null, serial: null, signer: null, chain_trusted: null, token_b64: null, error: null, requested_by: actor };
    try {
      const { token, verification: v } = await requestTimeStamp(url, digest);
      Object.assign(row, { status: v.ok ? "anchored" : "invalid", gen_time: v.gen_time, serial: v.serial, signer: v.signer, chain_trusted: v.chain_trusted ? 1 : 0, token_b64: token.toString("base64"), error: v.errors.join("; ") || null });
    } catch (e) { row.error = (e as Error).message.slice(0, 300); }
    await run(`INSERT INTO anchors(anchor_id,created_at,events_seq,events_head,custody_seq,custody_head,prev_anchor,digest,tsa_url,status,gen_time,serial,signer,chain_trusted,token_b64,error,requested_by)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, row.anchor_id, row.created_at, row.events_seq, row.events_head, row.custody_seq, row.custody_head, row.prev_anchor,
      row.digest, row.tsa_url, row.status, row.gen_time, row.serial, row.signer, row.chain_trusted, row.token_b64, row.error, row.requested_by);
    created.push(row);
  }
  await recordCustody(null, null, actor, "anclaje_externo", "Sellado de tiempo RFC 3161 de las cabezas de las cadenas de eventos y custodia",
    { digest, events_seq: evSeq, custody_seq: cu.seq, tsas: created.map((c) => ({ tsa: new URL(c.tsa_url).host, status: c.status, gen_time: c.gen_time })) });
  return { ok: created.some((c) => c.status === "anchored"), digest, anchors: created };
}

export async function listAnchors(limit = 50): Promise<AnchorRow[]> {
  return all<AnchorRow>("SELECT * FROM anchors ORDER BY created_at DESC LIMIT ?", limit);
}

/** Verificación independiente de un anclaje: recalcula las cabezas de ambas cadenas en esos puntos y valida el token. */
export async function verifyAnchor(anchorId: string, actor?: string) {
  const a = await get<AnchorRow>("SELECT * FROM anchors WHERE anchor_id=?", anchorId);
  if (!a) return null;
  const evRow = await get<{ hash: string }>("SELECT hash FROM events WHERE seq=?", a.events_seq);
  const chain = await verifyEventChain();
  const eventsOk = !!evRow && evRow.hash === a.events_head && (chain.ok || (chain.first_broken_seq ?? Infinity) > Number(a.events_seq));
  const cu = await verifyCustodyChain(Number(a.custody_seq));
  const custodyOk = cu.ok && cu.head === a.custody_head;
  const digestOk = anchorDigest(a) === a.digest;
  const token = a.token_b64 ? verifyTimeStamp(Buffer.from(a.token_b64, "base64"), a.digest) : null;
  const result = {
    anchor_id: a.anchor_id, tsa: a.tsa_url, gen_time: token?.gen_time ?? a.gen_time, events_seq: Number(a.events_seq), custody_seq: Number(a.custody_seq),
    events_ok: eventsOk, custody_ok: custodyOk, digest_ok: digestOk, token_ok: !!token?.ok, signer: token?.signer ?? null, chain_trusted: !!token?.chain_trusted,
    ok: eventsOk && custodyOk && digestOk && !!token?.ok, errors: token?.errors ?? ["Sin token de sellado"], verified_at: new Date().toISOString(),
  };
  if (actor) await recordCustody(null, null, actor, "verificacion_anclaje", "Verificación independiente de un anclaje externo", { anchor_id: a.anchor_id, ok: result.ok });
  return result;
}

/** Programación: ancla si hubo cambios desde el último anclaje y pasó el intervalo (ANCHOR_INTERVAL_HOURS, 6 h por defecto). */
export async function anchorIfDue(actor = "sistema:anclaje") {
  const hours = Number(process.env.ANCHOR_INTERVAL_HOURS ?? 6);
  if (!configuredTsas().length || !(hours > 0)) return null;
  const last = await get<{ created_at: string }>("SELECT created_at FROM anchors ORDER BY created_at DESC LIMIT 1");
  if (last && Date.now() - Date.parse(last.created_at) < hours * 3600e3) return null;
  return anchorNow(actor, { onlyIfChanged: true });
}
