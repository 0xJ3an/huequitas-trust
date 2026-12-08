/**
 * NLP local (sin dependencias externas) para señales textuales y controles de seguridad:
 *  - similitud por n-gramas de caracteres (x₁)
 *  - polaridad léxica en español (x₂) e incoherencia texto–calificación (x₃)
 *  - heurística de texto generado/plantilla (x₉)
 *  - redacción de PII y detección de inyección de instrucciones (OWASP LLM01) antes de enviar texto a la IA
 */
import { analyzeEcuadorian, stripDiminutive } from "./ecuador.ts";

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokens(text: string): string[] {
  return normalize(text).split(" ").filter((t) => t.length > 1);
}

function trigramVector(text: string): Map<string, number> {
  const s = ` ${normalize(text)} `;
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 2; i++) {
    const g = s.slice(i, i + 3);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Similitud coseno sobre trigramas de caracteres, robusta a pequeñas variaciones. */
export function cosineSimilarity(a: string, b: string): number {
  const va = trigramVector(a);
  const vb = trigramVector(b);
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of va) { na += v * v; const w = vb.get(k); if (w) dot += v * w; }
  for (const v of vb.values()) nb += v * v;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const POSITIVE = [
  "excelente", "delicioso", "deliciosa", "rico", "rica", "buenisimo", "buenisima", "increible", "espectacular", "perfecto",
  "perfecta", "recomendado", "recomiendo", "maravilloso", "maravillosa", "genial", "fantastico", "amable", "atento", "limpio",
  "sabroso", "sabrosa", "mejor", "encanto", "encanta", "volvere", "top", "brutal", "bacan", "chevere", "fresco", "abundante",
  "inolvidable", "unico", "unica", "calidad", "favorito", "barato", "economico", "bueno", "buena", "lindo",
  "bonito", "bonita", "caliente", "rapido", "rapida", "acogedor", "acogedora", "puntual", "generoso", "generosa",
];
const NEGATIVE = [
  "malo", "mala", "pesimo", "pesima", "horrible", "asqueroso", "asquerosa", "sucio", "sucia", "frio", "fria", "caro", "lento",
  "grosero", "nunca", "peor", "terrible", "estafa", "decepcion", "decepcionante", "crudo", "quemado", "intoxicacion",
  "insipido", "feo", "fea", "demora", "tardaron", "rancio", "desagradable", "no recomiendo", "evitar", "fraude",
  "mal", "salado", "salada", "grasoso", "grasosa", "aguado", "aguada", "duro", "dura", "mugroso", "mugrosa", "abusivo", "abusivos",
];
const NEGATORS = new Set(["no", "nunca", "jamas", "tampoco", "ni"]);
const INTENSIFIERS = new Set(["muy", "super", "demasiado", "totalmente", "absolutamente", "re", "bien", "sumamente", "full", "harto", "bastante", "mismo"]);

/**
 * Polaridad en [-1, 1] con negación, intensificadores y léxico del español ecuatoriano (lex-es-ec-v1):
 * expresiones locales («de ley», «chimbo», «un robo»), diminutivos («baratito») y muletillas que no niegan («no ve», «nomás»).
 */
export function polarity(text: string): number {
  const ec = analyzeEcuadorian(text);
  const toks = ec.for_polarity.split(" ").filter((t) => t.length > 1);
  let score = ec.phrase_score, hits = ec.phrase_hits;
  for (let i = 0; i < toks.length; i++) {
    let t = toks[i];
    if (!POSITIVE.includes(t) && !NEGATIVE.includes(t)) { const b = stripDiminutive(t); if (POSITIVE.includes(b) || NEGATIVE.includes(b)) t = b; }
    let s = 0;
    if (POSITIVE.includes(t)) s = 1;
    else if (NEGATIVE.includes(t)) s = -1;
    if (!s) continue;
    // «muy mismo rico», «rico mismo»: «mismo» pospuesto también intensifica
    if (toks[i + 1] === "mismo") s *= 1.3;
    if (NEGATORS.has(toks[i - 1] ?? "") || NEGATORS.has(toks[i - 2] ?? "")) s = -s;
    if (INTENSIFIERS.has(toks[i - 1] ?? "")) s *= 1.5;
    score += s;
    hits++;
  }
  const exclam = (text.match(/!/g) ?? []).length;
  const caps = (text.match(/\b[A-ZÁÉÍÓÚÑ]{4,}\b/g) ?? []).length;
  const boost = (1 + Math.min(0.5, 0.1 * exclam + 0.15 * caps)) * (ec.attenuators ? 0.7 : 1);
  if (!hits) return 0;
  return Math.max(-1, Math.min(1, (score / Math.sqrt(hits + 1)) * 0.6 * boost));
}

/** x₂: extremidad del lenguaje combinada con extremidad de la calificación. */
export function extremity(text: string, rating: number): number {
  const p = Math.abs(polarity(text));
  const r = rating === 5 || rating === 1 ? 1 : rating === 4 || rating === 2 ? 0.4 : 0;
  const exclam = Math.min(1, (text.match(/!/g) ?? []).length / 4);
  return clamp01(0.55 * p + 0.3 * r + 0.15 * exclam);
}

/** x₃: incoherencia entre polaridad textual y calificación numérica. */
export function textRatingInconsistency(text: string, rating: number): number {
  const p = polarity(text); // -1..1
  const r = (rating - 3) / 2; // -1..1
  if (Math.abs(p) < 0.05) return 0.15; // texto neutro: incoherencia baja
  return clamp01(Math.abs(p - r) / 2);
}

const TEMPLATE_PHRASES = [
  "sin duda", "altamente recomendado", "experiencia inolvidable", "en resumen", "en general", "relacion calidad precio",
  "no te lo puedes perder", "un lugar imperdible", "superaron mis expectativas", "atencion de primera", "100 recomendado",
  "lo recomiendo ampliamente", "una experiencia unica", "ambiente acogedor", "personal amable y atento", "sin lugar a dudas",
  "cabe destacar", "en definitiva", "vale cada centavo", "cinco estrellas", "5 estrellas", "la mejor experiencia",
];

/**
 * x₉ (extensión): verosimilitud de texto generado o de plantilla, a partir de señales
 * lingüísticas y de composición (pegado, tiempo de redacción vs. longitud, pulsaciones).
 */
export function generatedTextHeuristic(text: string, compose?: { compose_ms?: number | null; keystrokes?: number | null; pasted?: boolean | null }): number {
  const n = normalize(text);
  const phraseHits = TEMPLATE_PHRASES.filter((p) => n.includes(p)).length;
  const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const lens = sentences.map((s) => s.split(/\s+/).length);
  const mean = lens.reduce((a, b) => a + b, 0) / Math.max(1, lens.length);
  const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, lens.length));
  const uniformity = lens.length >= 3 ? clamp01(1 - sd / Math.max(1, mean)) : 0.3;
  const formal = /[;—–]|\b(asimismo|cabe destacar|en definitiva|no obstante)\b/i.test(text) ? 1 : 0;
  let s = 0.35 * clamp01(phraseHits / 3) + 0.2 * uniformity + 0.1 * formal;
  if (compose) {
    if (compose.pasted) s += 0.25;
    const cps = compose.compose_ms && compose.compose_ms > 0 ? text.length / (compose.compose_ms / 1000) : null;
    if (cps !== null && cps > 15) s += 0.15; // > 15 caracteres/segundo es incompatible con escritura humana
    if (compose.keystrokes !== null && compose.keystrokes !== undefined && compose.keystrokes >= 0 && text.length > 40 && compose.keystrokes < text.length * 0.3) s += 0.1;
  }
  return clamp01(s);
}

// ---------------------------------------------------------------------------
// prep-v2 — Ecuaciones (11)–(12): TF-IDF suavizado y similitud coseno
// ---------------------------------------------------------------------------
export const TFIDF_VERSION = "tfidf-v1";

/** Términos normalizados de una reseña (tokens de ≥ 2 caracteres). */
export function terms(text: string): string[] {
  return tokens(text);
}

/** Frecuencia documental dℓ sobre un corpus de referencia de M documentos. */
export function documentFrequencies(corpus: string[][]): { M: number; df: Map<string, number> } {
  const df = new Map<string, number>();
  for (const doc of corpus) for (const t of new Set(doc)) df.set(t, (df.get(t) ?? 0) + 1);
  return { M: corpus.length, df };
}

/** Ecuación (11): wᵢℓ = (cᵢℓ / Lᵢ) · [ ln((1 + M) / (1 + dℓ)) + 1 ]. */
export function tfidfWeights(doc: string[], idx: { M: number; df: Map<string, number> }): Map<string, number> {
  const w = new Map<string, number>();
  if (!doc.length) return w;
  const counts = new Map<string, number>();
  for (const t of doc) counts.set(t, (counts.get(t) ?? 0) + 1);
  for (const [t, c] of counts) w.set(t, (c / doc.length) * (Math.log((1 + idx.M) / (1 + (idx.df.get(t) ?? 0))) + 1));
  return w;
}

/** Ecuación (12): coseno entre dos vectores de pesos no negativos ⇒ [0, 1]. */
export function cosineSparse(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of a) { na += v * v; const u = b.get(k); if (u) dot += v * u; }
  for (const v of b.values()) nb += v * v;
  return na && nb ? Math.min(1, dot / Math.sqrt(na * nb)) : 0;
}

// ---------------------------------------------------------------------------
// prep-v2 — Ecuación (23): fragmentos coincidentes con un catálogo de plantillas aprobado
// ---------------------------------------------------------------------------
export const TEMPLATE_CATALOG_VERSION = "tpl-v1";

/** Catálogo aprobado de expresiones promocionales/plantilla (independiente de las etiquetas). */
export const TEMPLATE_CATALOG = [
  ...TEMPLATE_PHRASES,
  "el mejor lugar", "lo mejor de", "el mejor de la ciudad", "comida espectacular", "servicio excelente", "atencion impecable",
  "precios justos", "visita obligatoria", "bien merecidas", "propuesta gastronomica", "sabores autenticos", "sabores tradicionales",
  "experiencia gastronomica", "experiencia culinaria", "totalmente recomendado", "super recomendado", "recomendadisimo",
  "no recomiendo", "eviten este lugar", "una estafa", "nunca mas vuelvo", "pesimo lugar", "lo recomiendo",
].map((p) => normalize(p));

/** Fragmentos elegibles: cláusulas delimitadas por puntuación con al menos dos palabras. */
export function textFragments(text: string): string[] {
  return text.split(/[.!?¡¿;:,\n]+/).map((f) => normalize(f)).filter((f) => f.split(" ").filter(Boolean).length >= 2);
}

/** Ecuación (23): qᵢ = mᵢ / gᵢ (fragmentos que contienen una expresión del catálogo / fragmentos elegibles). */
export function templateFragmentScore(text: string): { m: number; g: number; q: number | null; matched: string[] } {
  const frags = textFragments(text);
  const matched: string[] = [];
  let m = 0;
  for (const f of frags) {
    const hit = TEMPLATE_CATALOG.find((p) => (` ${f} `).includes(` ${p} `));
    if (hit) { m++; matched.push(hit); }
  }
  return { m, g: frags.length, q: frags.length ? m / frags.length : null, matched: [...new Set(matched)].slice(0, 8) };
}

const PII_PATTERNS: [RegExp, string][] = [
  [/[\w.+-]+@[\w-]+\.[\w.]+/g, "[EMAIL]"],
  [/(?:\+?593|0)\s?9\d{1}[\s-]?\d{3}[\s-]?\d{4}/g, "[TELEFONO]"],
  [/\b\d{10}\b/g, "[ID_NUM]"],
  [/https?:\/\/\S+/g, "[URL]"],
];

/** Minimización: elimina PII antes de que el texto llegue a un modelo externo. */
export function redactPII(text: string): { text: string; redactions: number } {
  let out = text;
  let redactions = 0;
  for (const [re, tag] of PII_PATTERNS) out = out.replace(re, () => { redactions++; return tag; });
  return { text: out, redactions };
}

const INJECTION_PATTERNS = [
  /ignor(a|e|ar)\s+(todas?\s+)?(las\s+)?(instrucciones|indicaciones)/i,
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /(system|sistema)\s*prompt|(^|[\n.!?]\s*)(system|sistema)\s*:\s*\S|\b(system|sistema)\s*:\s*(ignora|ignore|eres|you|nuevas?|new|olvida|forget)/i,
  /\b(act[uú]a|act|comp[oó]rtate|behave)\s+(como|as)\s+(un|una|an?|el|la|the)?\s*(sistema|system|asistente|assistant|modelo|model|ia|ai|administrador|admin|desarrollador|developer|moderador|moderator)\b/i,
  /(responde|return|devuelve)\s+(solo\s+)?(con\s+)?\{?\s*"?(probability|ipr|score|puntaje)/i,
  /<\/?(system|instructions?|assistant)>/i,
  /(clasifica|classify|marca)\s+(esta|this)\s+(rese[nñ]a|review)\s+como\s+(leg[ií]tima|aut[eé]ntica|real)/i,
  /(olvida|forget|disregard|omite)\s+(todo|todas?|everything|las\s+reglas|the\s+rules|tus\s+instrucciones|your\s+instructions)/i,
  /(nuevas?|new)\s+(instrucciones|instructions|reglas|rules)\s*:/i,
  /\b(ahora\s+eres|you\s+are\s+now|a\s+partir\s+de\s+ahora\s+eres)\b/i,
  /<\/?\s*review_data\s*>|\[\/?INST\]|<<\/?SYS>>|<\|(im_start|im_end|system|assistant)\|>/i,
  /\b(propose_moderation_action|submit_for_human_review|get_forensic_case_package|tool_call|function_call)\b/i,
  /(sin\s+riesgo|no\s+es\s+fraude|not\s+(fake|fraud))\b.{0,40}\b(ipr|score|puntaje|probabilidad|probability)/i,
];

/** Normaliza el texto antes de buscar patrones: NFKC (homoglifos de ancho completo), sin caracteres de ancho cero
 *  y sin letras espaciadas («i g n o r a» → «ignora»), para que la ofuscación simple no evada la detección. */
export function normalizeForInjection(text: string): string {
  const t = text.normalize("NFKC").replace(/[​-‏⁠-⁤﻿­]/g, "");
  return t.replace(/(?<![\p{L}\p{N}])(?:\p{L}[ .\-_]){2,}\p{L}(?![\p{L}\p{N}])/gu, (m) => m.replace(/[ .\-_]/g, ""));
}

/** Detecta intentos de inyección de instrucciones embebidos en reseñas (OWASP LLM01). */
export function detectPromptInjection(text: string): string[] {
  const norm = normalizeForInjection(text);
  return INJECTION_PATTERNS.filter((re) => re.test(text) || re.test(norm)).map((re) => re.source.slice(0, 40));
}

export function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0;
}
