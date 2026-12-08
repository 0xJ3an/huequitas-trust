/**
 * Primitivas criptográficas de la metodología.
 *  - Seudonimización con HMAC-SHA256 (LOPDP: minimización + seudonimización).
 *  - Hash canónico SHA-256 para integridad de eventos, resultados y evidencia.
 *  - Bóveda de identidades cifrada con AES-256-GCM (correspondencia separada y protegida).
 */
import { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";

const DEV_FALLBACK = "dev-only-insecure-key-change-me-0000000000";

function secret(name: string): string {
  const v = process.env[name];
  if (!v || v.length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(`${name} debe definirse (>= 32 caracteres) en producción`);
    }
    return `${DEV_FALLBACK}:${name}`;
  }
  return v;
}

/** Serialización JSON canónica (claves ordenadas) para que el hash sea reproducible. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object" && !(v instanceof Date)) {
    return Object.fromEntries(
      Object.keys(v as Record<string, unknown>)
        .sort()
        .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
        .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

export function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function hashObject(value: unknown): string {
  return sha256(canonicalJson(value));
}

/**
 * Seudónimo determinista: el mismo identificador real produce siempre el mismo token,
 * lo que permite correlacionar eventos sin exponer el dato original.
 */
/**
 * Ecuación (7): u* = HMAC-SHA256(K, enc(d, u)). Se registran versión de esquema y de clave (nunca el secreto).
 * enc(d, u) = "<dominio>:<identificador>" en UTF-8; el seudónimo es "<dominio>_" + 16 hex del MAC.
 * Ecuación (44): nodo de Merkle h_ab = SHA-256(h_a ‖ h_b) con hashes hex concatenados; nivel impar ⇒ se duplica el último.
 */
export const PSEUDONYM_SCHEME = {
  version: "pse-v1",
  algorithm: "HMAC-SHA256",
  encoding: "enc(d,u) = d + ':' + u (UTF-8)",
  output: "d + '_' + hex(MAC)[0..16]",
  key_version: process.env.PSEUDONYM_KEY_VERSION ?? "k1",
  merkle: "h_ab = SHA-256(h_a || h_b) (hex), impar ⇒ duplica el último",
} as const;

export function pseudonymize(kind: "usr" | "ses" | "biz" | "rev" | "dev" | "net", raw: string): string {
  const mac = createHmac("sha256", secret("PSEUDONYM_KEY")).update(`${kind}:${raw}`).digest("hex");
  return `${kind}_${mac.slice(0, 16)}`;
}

/** IP → prefijo de red seudonimizado (/24 IPv4, /48 IPv6). Nunca se guarda la IP. */
export function networkPrefixHash(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const clean = ip.replace(/^::ffff:/, "");
  let prefix: string;
  if (clean.includes(".")) prefix = clean.split(".").slice(0, 3).join(".") + ".0/24";
  else prefix = clean.split(":").slice(0, 3).join(":") + "::/48";
  return pseudonymize("net", prefix);
}

function vaultKey(): Buffer {
  return createHash("sha256").update(secret("VAULT_KEY")).digest();
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", vaultKey(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

export function decrypt(token: string): string {
  const [iv, tag, data] = token.split(".");
  const d = createDecipheriv("aes-256-gcm", vaultKey(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}

export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function hmacSign(payload: string, keyName = "SESSION_SECRET"): string {
  return createHmac("sha256", secret(keyName)).update(payload).digest("base64url");
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(6).toString("hex")}`;
}

/** Raíz de Merkle simple sobre hashes de eventos: integridad del paquete forense. */
export function merkleRoot(hashes: string[]): string {
  if (hashes.length === 0) return sha256("");
  let level = hashes.slice();
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) next.push(sha256(level[i] + (level[i + 1] ?? level[i])));
    level = next;
  }
  return level[0];
}
