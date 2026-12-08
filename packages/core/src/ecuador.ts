/**
 * Análisis semántico del español ecuatoriano (léxico versionado lex-es-ec-v1).
 *
 * Reconoce coloquialismos, expresiones locales, abreviaturas de chat, diminutivos y muletillas que un léxico
 * genérico interpreta mal. Ejemplos: «bacán», «de ley», «full rico», «chimbo», «achachay», «¿no ve?», «nomás»,
 * y los diminutivos («baratito», «calientito»).
 * Las muletillas «no ve» y «nomás» no niegan nada. «Simple», dicho de una comida, significa insípida, y «un robo» quiere decir carísimo.
 *
 * Se usa para calcular la polaridad (x₂, x₃) y para explicar al analista qué expresiones se reconocieron.
 */

export const EC_LEXICON_VERSION = "lex-es-ec-v1";

export type ExprEffect = "positivo" | "negativo" | "intensificador" | "atenuador" | "muletilla" | "local";

export interface EcExpression { re: RegExp; gloss: string; effect: ExprEffect; weight?: number }

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Abreviaturas y escritura de chat frecuentes en reseñas ecuatorianas → forma estándar. */
const ABBREV: [RegExp, string][] = [
  [/\b(xq|pq|porq|xk)\b/g, "porque"], [/\bq\b/g, "que"], [/\bk\b/g, "que"], [/\bbn\b/g, "bien"], [/\b(tb|tmb|tbn)\b/g, "tambien"],
  [/\bx\b/g, "por"], [/\bgrax\b/g, "gracias"], [/\bdnd\b/g, "donde"], [/\bnd\b/g, "nada"], [/\bsta\b/g, "esta"], [/\bpa\b/g, "para"],
  [/\bmaso\b/g, "mas o menos"], [/\bbacansisim([oa])\b/g, "bacan"], [/\bchevere+\b/g, "chevere"],
];

/**
 * Expresiones multipalabra y locales (se evalúan sobre el texto normalizado, sin tildes).
 * Pesos: +1 / −1 como una palabra de polaridad; los intensificadores multiplican la siguiente palabra.
 */
export const EC_EXPRESSIONS: EcExpression[] = [
  // Positivas
  { re: /\bde ley\b/, gloss: "«de ley»: con seguridad, de verdad (valoración positiva)", effect: "positivo" },
  { re: /\bbacan(es)?\b/, gloss: "«bacán»: excelente, muy bueno", effect: "positivo" },
  { re: /\bchever[ea]s?\b/, gloss: "«chévere»: bueno, agradable", effect: "positivo" },
  { re: /\bbuenaz[oa]s?\b/, gloss: "«buenazo»: muy bueno", effect: "positivo", weight: 1.3 },
  { re: /\b(riquisim[oa]|sabrosisim[oa]|deliciosisim[oa])s?\b/, gloss: "superlativo de sabor", effect: "positivo", weight: 1.3 },
  { re: /\bbuena nota\b/, gloss: "«buena nota»: buena persona, buen trato", effect: "positivo" },
  { re: /\bde lujo\b/, gloss: "«de lujo»: excelente", effect: "positivo" },
  { re: /\blo maximo\b/, gloss: "«lo máximo»: lo mejor", effect: "positivo" },
  { re: /\b(10|diez) de (10|diez)\b/, gloss: "calificación máxima en palabras", effect: "positivo" },
  { re: /\bcalientit[oa]s?\b/, gloss: "«calientito»: bien caliente (positivo en comida)", effect: "positivo" },
  { re: /\bse pasaron de buen[oa]s\b/, gloss: "«se pasaron de buenos»: superaron lo esperado", effect: "positivo", weight: 1.3 },
  { re: /\bvale la pena\b/, gloss: "merece la pena", effect: "positivo" },
  // Negativas
  { re: /\bchimb[oa]s?\b/, gloss: "«chimbo»: de mala calidad, falso", effect: "negativo" },
  { re: /\bmala nota\b/, gloss: "«mala nota»: mala persona, mal trato", effect: "negativo" },
  { re: /\bno vale\b/, gloss: "«no vale»: no sirve, es malo", effect: "negativo" },
  { re: /\bnada que ver\b/, gloss: "«nada que ver»: no corresponde, decepciona", effect: "negativo" },
  { re: /\bun robo\b/, gloss: "«un robo»: carísimo", effect: "negativo" },
  { re: /\bse pasaron de car[oa]s\b/, gloss: "«se pasaron de caros»: abusivo en precio", effect: "negativo", weight: 1.3 },
  { re: /\bcarer[oa]s?\b/, gloss: "«carero»: cobra demasiado", effect: "negativo" },
  { re: /\b(sopa|caldo|comida|plato|seco|locro|encebollado|arroz)( [a-z]+){0,2} (estaba|esta|bien|medio) (simple|aguad[oa]|desabrid[oa])\b/, gloss: "«simple / aguado» en comida: insípido", effect: "negativo" },
  { re: /\bdesabrid[oa]s?\b/, gloss: "«desabrido»: sin sabor", effect: "negativo" },
  { re: /\bachachay\b/, gloss: "«achachay»: ¡qué frío! (en comida o local, negativo)", effect: "negativo", weight: 0.7 },
  { re: /\barrarray\b/, gloss: "«arrarray»: ¡quema!", effect: "negativo", weight: 0.5 },
  { re: /\bchuta\b/, gloss: "«chuta»: expresión de disgusto o sorpresa", effect: "negativo", weight: 0.5 },
  { re: /\bni de vainas\b/, gloss: "«ni de vainas»: de ninguna manera", effect: "negativo", weight: 1.3 },
  { re: /\bnunca mas\b/, gloss: "«nunca más»: rechazo definitivo", effect: "negativo", weight: 1.5 },
  { re: /\bya no es lo mismo\b/, gloss: "«ya no es lo mismo»: empeoró", effect: "negativo" },
  { re: /\bnada del otro mundo\b/, gloss: "«nada del otro mundo»: corriente, decepcionante", effect: "negativo", weight: 0.6 },
  { re: /\bno es la gran cosa\b/, gloss: "«no es la gran cosa»: mediocre", effect: "negativo", weight: 0.6 },
  { re: /\b(sapo|sapa)\b/, gloss: "«sapo»: abusivo, aprovechado (en trato)", effect: "negativo", weight: 0.7 },
  // Intensificadores y atenuadores
  { re: /\bfull\b/, gloss: "«full»: muy (intensificador)", effect: "intensificador" },
  { re: /\bharto\b/, gloss: "«harto»: mucho, muy", effect: "intensificador" },
  { re: /\bque bestia\b/, gloss: "«qué bestia»: ¡impresionante! (intensificador)", effect: "intensificador" },
  { re: /\bpucha\b/, gloss: "«pucha»: exclamación (intensifica)", effect: "intensificador" },
  { re: /\bmas o menos\b|\bni fu ni fa\b/, gloss: "«maso / ni fu ni fa»: regular", effect: "atenuador" },
  { re: /\bmedio (feo|fea|frio|fria|caro|cara|lento|lenta|simple|salado|salada)\b/, gloss: "«medio …»: algo (atenúa)", effect: "atenuador" },
  // Muletillas que NO niegan ni califican
  { re: /\bno ve\b|\bnove\b/, gloss: "«¿no ve?»: muletilla, no es negación", effect: "muletilla" },
  { re: /\bno mas\b|\bnomas\b/, gloss: "«nomás»: muletilla («pase nomás»), no es negación", effect: "muletilla" },
  { re: /\bmande\b/, gloss: "«¿mande?»: ¿cómo dice? (cortesía)", effect: "muletilla" },
  { re: /\bda(me|nos|le) (haciendo|pasando|trayendo|cambiando|calentando)\b/, gloss: "«dar + gerundio»: pedido cortés típico de la Sierra", effect: "muletilla" },
  // Términos locales (sin polaridad; útiles para el contexto y la validación de visitas distintas)
  { re: /\b(hueca|huequita|huecas)\b/, gloss: "«hueca»: local popular de comida", effect: "local" },
  { re: /\b(jama|jamear|jameamos)\b/, gloss: "«jama»: comida", effect: "local" },
  { re: /\b(pana|panas|nano|nana|nanito)\b/, gloss: "«pana / ñaño»: amigo, hermano", effect: "local" },
];

/** Platos y productos típicos (identifican de qué se habla en cada visita). */
export const EC_DISHES = [
  "encebollado", "bolon", "hornado", "fritada", "guatita", "llapingacho", "llapingachos", "seco de pollo", "seco de chivo", "ceviche", "tigrillo",
  "mote", "humita", "humitas", "tamal", "quimbolito", "empanada de viento", "churrasco", "menestra", "patacon", "patacones", "colada morada",
  "canelazo", "locro", "yahuarlocro", "caldo de bola", "caldo de gallina", "cuy", "chugchucara", "bandera", "corviche", "maduro", "chifles", "pristinos",
  "almuerzo", "desayuno", "cafe", "jugo", "batido", "pizza", "hamburguesa", "salchipapa", "pollo", "parrillada", "sushi",
];

/** Normaliza escritura informal: tildes, alargamientos («riiico»), abreviaturas y muletillas. */
export function normalizeEc(text: string): string {
  let s = strip(text).replace(/[^\p{L}\p{N}\s]/gu, " ");
  s = s.replace(/([a-z])\1{2,}/g, "$1"); // «riiiico» → «rico», «buenooo» → «bueno»
  for (const [re, rep] of ABBREV) s = s.replace(re, rep);
  return s.replace(/\s+/g, " ").trim();
}

/** Diminutivo → base («baratito» → «barato», «calientita» → «caliente» queda como expresión). */
export function stripDiminutive(tok: string): string {
  const m = tok.match(/^(.{3,}?)(?:c)?it([oa])s?$/);
  if (!m) return tok;
  return m[1] + m[2];
}

export interface EcAnalysis {
  lexicon_version: string;
  normalized: string;
  expressions: { match: string; gloss: string; effect: ExprEffect }[];
  dishes: string[];
  /** Proporción de expresiones locales respecto a las palabras (0–1). */
  dialect_density: number;
  /** Texto con las muletillas neutralizadas, listo para la polaridad. */
  for_polarity: string;
  /** Contribuciones de las expresiones multipalabra a la polaridad. */
  phrase_score: number; phrase_hits: number; intensifiers: number; attenuators: number;
}

export function analyzeEcuadorian(text: string): EcAnalysis {
  const normalized = normalizeEc(text);
  let rest = ` ${normalized} `;
  const expressions: EcAnalysis["expressions"] = [];
  let phrase_score = 0, phrase_hits = 0, intensifiers = 0, attenuators = 0;
  for (const e of EC_EXPRESSIONS) {
    const g = new RegExp(e.re.source, "g");
    for (const m of rest.matchAll(g)) {
      expressions.push({ match: m[0].trim(), gloss: e.gloss, effect: e.effect });
      const w = e.weight ?? 1;
      if (e.effect === "positivo") { phrase_score += w; phrase_hits++; }
      else if (e.effect === "negativo") { phrase_score -= w; phrase_hits++; }
      else if (e.effect === "intensificador") intensifiers++;
      else if (e.effect === "atenuador") attenuators++;
    }
    // Se elimina la expresión para que sus palabras sueltas no se cuenten dos veces («no vale», «nunca mas», «no ve»)
    if (e.effect !== "intensificador" && e.effect !== "local") rest = rest.replace(g, " ");
  }
  const dishes = EC_DISHES.filter((d) => new RegExp(`\\b${d}\\b`).test(normalized));
  const words = normalized.split(" ").filter(Boolean).length || 1;
  return {
    lexicon_version: EC_LEXICON_VERSION, normalized, expressions, dishes,
    dialect_density: Math.round(Math.min(1, expressions.filter((x) => x.effect !== "intensificador").length / words) * 1000) / 1000,
    for_polarity: rest.replace(/\s+/g, " ").trim(), phrase_score, phrase_hits, intensifiers, attenuators,
  };
}

/** Marcadores de una visita distinta (revisitas legítimas). */
export const REVISIT_RE = /\b(volvi|volvimos|regrese|regresamos|otra vez|de nuevo|segunda vez|tercera vez|esta vez|ahora si|ahora ya|la ultima vez|la vez pasada|mejoraron|empeoraron|cambio la|cambiaron|nueva administracion|actualizo|actualizacion|edito)\b/;
/** Afirmación de primera visita. */
export const FIRST_VISIT_RE = /\b(primera vez|por primera vez|nunca habia (venido|ido|probado)|recien (conoci|descubri)|no conocia)\b/;
/** Afirmación de presencia inmediata. */
export const PRESENCE_RE = /\b(hoy|ahorita|acabo de|recien (sali|comi|almorce)|estoy aqui|estamos aqui|en este momento)\b/;
/** Ciudades/cantones del Ecuador para autodeclaraciones de procedencia. */
export const EC_CITIES = [
  "quito", "guayaquil", "cuenca", "ambato", "manta", "loja", "machala", "portoviejo", "riobamba", "esmeraldas", "ibarra", "latacunga",
  "santo domingo", "salinas", "montanita", "banos", "otavalo", "tena", "puyo", "babahoyo", "quevedo", "milagro", "duran", "samborondon",
  "cumbaya", "tumbaco", "sangolqui", "galapagos",
];
/** «soy de X», «vivo en X», «aquí en X», «somos de X», «desde X». */
export function declaredCities(text: string): string[] {
  const n = normalizeEc(text);
  const out = new Set<string>();
  for (const c of EC_CITIES) if (new RegExp(`\\b(soy de|somos de|vivo en|vivimos en|aqui en|desde|nacido en|nacida en) ${c}\\b`).test(n)) out.add(c);
  return [...out];
}
