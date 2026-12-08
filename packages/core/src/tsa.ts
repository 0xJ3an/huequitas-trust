/**
 * Cliente RFC 3161 (Time-Stamp Protocol) sin dependencias: construye la solicitud DER, interpreta la respuesta y
 * verifica el sello (imprint, nonce, digest firmado y firma CMS con el certificado de la TSA incluido en el token).
 * Se envía a la autoridad de sellado SOLO un resumen SHA-256: ningún dato del registro sale del sistema.
 */
import { createHash, randomBytes, verify as cryptoVerify, X509Certificate } from "node:crypto";
import { rootCertificates } from "node:tls";

// ---------------- DER mínimo ----------------
export interface Der { tag: number; len: number; start: number; hdr: number; end: number; buf: Buffer }
export function readDer(buf: Buffer, pos = 0): Der {
  const tag = buf[pos];
  let len = buf[pos + 1], hdr = 2;
  if (len & 0x80) {
    const n = len & 0x7f; len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[pos + 2 + i];
    hdr = 2 + n;
  }
  return { tag, len, start: pos, hdr, end: pos + hdr + len, buf };
}
export const content = (d: Der) => d.buf.subarray(d.start + d.hdr, d.end);
export const raw = (d: Der) => d.buf.subarray(d.start, d.end);
export function children(d: Der): Der[] {
  const out: Der[] = [];
  let p = d.start + d.hdr;
  while (p < d.end) { const c = readDer(d.buf, p); out.push(c); p = c.end; }
  return out;
}
function lenBytes(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const b: number[] = []; while (n > 0) { b.unshift(n & 0xff); n >>= 8; }
  return Buffer.from([0x80 | b.length, ...b]);
}
const tlv = (tag: number, body: Buffer) => Buffer.concat([Buffer.from([tag]), lenBytes(body.length), body]);
const seq = (...items: Buffer[]) => tlv(0x30, Buffer.concat(items));
function oidBytes(oid: string): Buffer {
  const p = oid.split(".").map(Number);
  const out = [40 * p[0] + p[1]];
  for (const v of p.slice(2)) { const b: number[] = [v & 0x7f]; let x = v >> 7; while (x) { b.unshift(0x80 | (x & 0x7f)); x >>= 7; } out.push(...b); }
  return tlv(0x06, Buffer.from(out));
}
export function oidString(d: Der): string {
  const c = content(d); const parts = [Math.floor(c[0] / 40), c[0] % 40]; let v = 0;
  for (const byte of c.subarray(1)) { v = v * 128 + (byte & 0x7f); if (!(byte & 0x80)) { parts.push(v); v = 0; } }
  return parts.join(".");
}
const intBytes = (b: Buffer) => tlv(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
const hex = (b: Buffer) => b.toString("hex");

const OID = {
  sha256: "2.16.840.1.101.3.4.2.1", sha384: "2.16.840.1.101.3.4.2.2", sha512: "2.16.840.1.101.3.4.2.3", sha1: "1.3.14.3.2.26",
  signedData: "1.2.840.113549.1.7.2", tstInfo: "1.2.840.113549.1.9.16.1.4", messageDigest: "1.2.840.113549.1.9.4",
  rsaPss: "1.2.840.113549.1.1.10",
};
const HASH_OF: Record<string, string> = { [OID.sha256]: "sha256", [OID.sha384]: "sha384", [OID.sha512]: "sha512", [OID.sha1]: "sha1" };

/** TimeStampReq (RFC 3161 §2.4.1) para un resumen SHA-256, con nonce y solicitud del certificado de la TSA. */
export function buildTimeStampRequest(digestHex: string): { der: Buffer; nonce: string } {
  const nonce = randomBytes(8); nonce[0] &= 0x7f;
  const der = seq(
    intBytes(Buffer.from([1])),
    seq(seq(oidBytes(OID.sha256), Buffer.from([0x05, 0x00])), tlv(0x04, Buffer.from(digestHex, "hex"))),
    intBytes(nonce),
    Buffer.from([0x01, 0x01, 0xff]),
  );
  return { der, nonce: hex(nonce) };
}

export interface TimeStampVerification {
  ok: boolean; status: number; gen_time: string | null; serial: string | null; policy: string | null; imprint_ok: boolean; nonce_ok: boolean | null;
  digest_ok: boolean; signature_ok: boolean; signer: string | null; chain_trusted: boolean; errors: string[];
}

const genTime = (d: Der) => {
  const s = content(d).toString("latin1"); // YYYYMMDDhhmmss[.fff]Z
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}${s.slice(14).replace("Z", "") || ""}Z`;
};

/** Verifica un token (ContentInfo SignedData) o una respuesta completa (TimeStampResp) frente al resumen esperado. */
export function verifyTimeStamp(tokenOrResp: Buffer, expectedDigestHex: string, expectedNonce?: string): TimeStampVerification {
  const r: TimeStampVerification = { ok: false, status: -1, gen_time: null, serial: null, policy: null, imprint_ok: false, nonce_ok: null, digest_ok: false, signature_ok: false, signer: null, chain_trusted: false, errors: [] };
  try {
    let top = readDer(tokenOrResp);
    let tok = top;
    const first = children(top)[0];
    if (first.tag === 0x30 && children(first)[0]?.tag === 0x02) { // TimeStampResp { status, token }
      r.status = content(children(first)[0]).readUIntBE(0, content(children(first)[0]).length);
      const c = children(top);
      if (r.status > 1 || c.length < 2) { r.errors.push(`La TSA respondió con estado ${r.status}`); return r; }
      tok = c[1];
    } else r.status = 0;
    top = tok;
    const [ctOid, ctBody] = children(top);
    if (oidString(ctOid) !== OID.signedData) throw new Error("El token no es SignedData");
    const sd = children(children(ctBody)[0]);
    const encap = sd[2];
    const [eOid, eExplicit] = children(encap);
    if (oidString(eOid) !== OID.tstInfo) throw new Error("Contenido no es TSTInfo");
    const tstOctet = children(eExplicit)[0];
    const tstDer = content(tstOctet);
    const tst = children(readDer(tstDer));
    r.policy = oidString(tst[1]);
    const imprint = children(tst[2]);
    r.imprint_ok = hex(content(imprint[1])) === expectedDigestHex.toLowerCase() && oidString(children(imprint[0])[0]) === OID.sha256;
    if (!r.imprint_ok) r.errors.push("El resumen sellado no coincide con el esperado");
    r.serial = hex(content(tst[3]));
    r.gen_time = genTime(tst[4]);
    const nonceEl = tst.slice(5).find((x) => x.tag === 0x02);
    if (expectedNonce) { r.nonce_ok = !!nonceEl && hex(content(nonceEl)).replace(/^00/, "") === expectedNonce.replace(/^00/, ""); if (!r.nonce_ok) r.errors.push("Nonce distinto"); }

    // Certificados [0] y SignerInfo (último SET)
    const certsEl = sd.find((x) => x.tag === 0xa0);
    const certs = certsEl ? children(certsEl).filter((c) => c.tag === 0x30).map((c) => new X509Certificate(raw(c))) : [];
    const signerInfo = children(sd[sd.length - 1])[0];
    const si = children(signerInfo);
    const digestAlg = HASH_OF[oidString(children(si[2])[0])];
    const attrsEl = si.find((x) => x.tag === 0xa0);
    if (!attrsEl || !digestAlg) throw new Error("SignerInfo sin atributos firmados o algoritmo no soportado");
    const sigAlgIdx = si.indexOf(attrsEl) + 1;
    const sigAlgOid = oidString(children(si[sigAlgIdx])[0]);
    const signature = content(si[sigAlgIdx + 1]);
    const md = children(attrsEl).map((a) => children(a)).find((a) => oidString(a[0]) === OID.messageDigest);
    const mdVal = md ? hex(content(children(md[1])[0])) : "";
    r.digest_ok = mdVal === createHash(digestAlg).update(tstDer).digest("hex");
    if (!r.digest_ok) r.errors.push("messageDigest no coincide con TSTInfo");
    const signedAttrs = Buffer.from(raw(attrsEl)); signedAttrs[0] = 0x31; // [0] IMPLICIT → SET OF para la firma
    for (const c of certs) {
      try {
        const okSig = sigAlgOid === OID.rsaPss
          ? cryptoVerify(digestAlg, signedAttrs, { key: c.publicKey, padding: 6, saltLength: -2 } as never, signature)
          : cryptoVerify(digestAlg, signedAttrs, c.publicKey, signature);
        if (okSig) { r.signature_ok = true; r.signer = c.subject.replace(/\n/g, ", "); r.chain_trusted = trustedChain(c, certs); break; }
      } catch { /* probar el siguiente */ }
    }
    if (!certs.length) r.errors.push("El token no incluye el certificado de la TSA");
    else if (!r.signature_ok) r.errors.push("Firma CMS no válida con los certificados incluidos");
    r.ok = r.imprint_ok && r.digest_ok && r.signature_ok && r.nonce_ok !== false;
  } catch (e) { r.errors.push((e as Error).message); }
  return r;
}

let roots: X509Certificate[] | null = null;
function trustedChain(leaf: X509Certificate, pool: X509Certificate[]): boolean {
  roots ??= rootCertificates.map((p) => { try { return new X509Certificate(p); } catch { return null; } }).filter((x): x is X509Certificate => !!x);
  let cur = leaf;
  for (let depth = 0; depth < 6; depth++) {
    if (roots.some((r) => cur.checkIssued(r) && cur.verify(r.publicKey))) return true;
    const parent = pool.find((p) => p !== cur && cur.checkIssued(p) && cur.verify(p.publicKey));
    if (!parent) return false;
    cur = parent;
  }
  return false;
}

/** Solicita un sello a la TSA y devuelve el token DER junto con su verificación. */
export async function requestTimeStamp(url: string, digestHex: string, timeoutMs = 20_000) {
  const { der, nonce } = buildTimeStampRequest(digestHex);
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/timestamp-query", accept: "application/timestamp-reply" }, body: new Uint8Array(der), signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`TSA ${new URL(url).host}: HTTP ${res.status}`);
  const resp = Buffer.from(await res.arrayBuffer());
  const verification = verifyTimeStamp(resp, digestHex, nonce);
  const top = readDer(resp);
  const token = children(top)[1] ? Buffer.from(raw(children(top)[1])) : Buffer.alloc(0);
  return { token, nonce, verification };
}
