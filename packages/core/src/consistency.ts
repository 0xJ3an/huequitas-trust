/**
 * Coherencia de las reseñas de una misma cuenta.
 *
 *  1. Detección de contradicciones: cambios de opinión incompatibles entre reseñas de la cuenta.
 *     - Calificación opuesta sobre el mismo negocio sin indicio de una nueva visita.
 *     - El mismo texto reutilizado con el sentido opuesto.
 *     - «Primera vez» en un negocio que la cuenta ya había reseñado.
 *     - Procedencias declaradas incompatibles («soy de Quito» / «vivo en Guayaquil»).
 *     - Presencia simultánea en negocios distintos.
 *     - Opinión invertida mediante una edición posterior.
 *  2. Validación de varias reseñas del mismo usuario sobre un negocio. Cada par consecutivo se clasifica como
 *     doble envío, duplicado, error corregido, experiencias diferentes, contradictorio o indeterminado.
 *
 * Solo se usan reseñas con created_at ≤ cutoff (por defecto, ahora).
 * El resultado es evidencia explicable: no modifica el IPR del modelo y alimenta la reevaluación retrospectiva.
 */
import { all } from "./db.ts";
import { cosineSimilarity, polarity } from "./text.ts";
import { analyzeEcuadorian, declaredCities, FIRST_VISIT_RE, normalizeEc, PRESENCE_RE, REVISIT_RE } from "./ecuador.ts";

export type Severity = "alta" | "media" | "baja";
export interface Contradiction {
  type: "calificacion_opuesta" | "texto_reutilizado_opuesto" | "primera_visita_repetida" | "procedencia_incompatible" | "presencia_simultanea" | "opinion_invertida_por_edicion";
  label: string; severity: Severity; reviews: string[]; explanation: string; at: string;
}
export type PairClass = "doble_envio" | "duplicado" | "error_corregido" | "experiencias_diferentes" | "contradictorio" | "indeterminado";
export const PAIR_TEXT: Record<PairClass, string> = {
  doble_envio: "Doble envío (error técnico)", duplicado: "Duplicado", error_corregido: "Error corregido",
  experiencias_diferentes: "Experiencias diferentes", contradictorio: "Contradictorio", indeterminado: "Indeterminado",
};
export interface SameBusinessGroup {
  business_hash: string; business: string; zone: string;
  reviews: { review_id: string; rating: number; created_at: string; status: string; excerpt: string; session_id: string | null }[];
  pairs: { a: string; b: string; class: PairClass; reason: string; hours_apart: number; similarity: number; rating_delta: number }[];
  verdict: PairClass;
}
export interface ConsistencyReport {
  user_hash: string; cutoff: string; reviews: number; contradictions: Contradiction[]; same_business: SameBusinessGroup[];
  summary: { contradictions: number; high: number; duplicates: number; legit_revisits: number };
}

type Row = { review_id: string; business_hash: string; rating: number; text: string; created_at: string; status: string; session_id: string | null; version: number; name: string; zone: string };

const H = 3600_000;
const hoursBetween = (a: string, b: string) => Math.abs(Date.parse(b) - Date.parse(a)) / H;
const excerpt = (t: string) => (t.length > 90 ? t.slice(0, 87) + "…" : t);
const LABEL: Record<Contradiction["type"], string> = {
  calificacion_opuesta: "Calificación opuesta sobre el mismo negocio",
  texto_reutilizado_opuesto: "Mismo texto con sentido opuesto",
  primera_visita_repetida: "«Primera vez» en un negocio ya reseñado",
  procedencia_incompatible: "Procedencias declaradas incompatibles",
  presencia_simultanea: "Presencia simultánea en negocios distintos",
  opinion_invertida_por_edicion: "Opinión invertida por edición",
};

/** Clasifica un par consecutivo de reseñas de la misma cuenta sobre el mismo negocio. */
export function classifyPair(a: Pick<Row, "text" | "rating" | "created_at" | "status" | "session_id">, b: typeof a): { class: PairClass; reason: string; hours: number; sim: number; delta: number } {
  const hours = hoursBetween(a.created_at, b.created_at);
  const sim = cosineSimilarity(a.text, b.text);
  const delta = Math.abs(a.rating - b.rating);
  const revisit = REVISIT_RE.test(normalizeEc(b.text));
  const dishesA = new Set(analyzeEcuadorian(a.text).dishes), dishesB = analyzeEcuadorian(b.text).dishes;
  const newDishes = dishesB.filter((d) => !dishesA.has(d));
  const sameSession = !!a.session_id && a.session_id === b.session_id;
  if (hours <= 0.05 && sim >= 0.8) return { class: "doble_envio", reason: `Dos envíos casi idénticos con ${Math.round(hours * 3600)} s de diferencia${sameSession ? " en la misma sesión" : ""}: compatible con un doble clic o un reintento técnico.`, hours, sim, delta };
  if (sim >= 0.9 && hours <= 24 * 7) return { class: "duplicado", reason: `Texto prácticamente igual (similitud ${sim.toFixed(2)}) publicado de nuevo a las ${hours.toFixed(1)} h: duplicación de contenido.`, hours, sim, delta };
  if (hours <= 0.5 && (a.status === "deleted" || b.status === "deleted" || sim >= 0.6)) return { class: "error_corregido", reason: `Segunda reseña a los ${Math.round(hours * 60)} min${a.status === "deleted" ? " tras eliminar la primera" : ""}: parece una corrección de un error de redacción o calificación.`, hours, sim, delta };
  if (delta >= 3 && hours < 24 * 7 && !revisit) return { class: "contradictorio", reason: `Pasa de ${a.rating}★ a ${b.rating}★ en ${hours.toFixed(1)} h sin mencionar una nueva visita.`, hours, sim, delta };
  if (hours >= 20 && sim < 0.6 && (revisit || newDishes.length || delta <= 2))
    return { class: "experiencias_diferentes", reason: `Separadas ${hours >= 48 ? Math.round(hours / 24) + " días" : hours.toFixed(0) + " h"}, con texto distinto${revisit ? " y mención explícita de una nueva visita" : ""}${newDishes.length ? `; se mencionan otros platos (${newDishes.join(", ")})` : ""}.`, hours, sim, delta };
  return { class: "indeterminado", reason: `Separadas ${hours.toFixed(1)} h, similitud ${sim.toFixed(2)}, diferencia de ${delta}★: sin un patrón concluyente.`, hours, sim, delta };
}

const PAIR_RANK: PairClass[] = ["contradictorio", "duplicado", "doble_envio", "error_corregido", "indeterminado", "experiencias_diferentes"];

export async function userConsistency(userHash: string, cutoff = new Date().toISOString()): Promise<ConsistencyReport> {
  const rows = await all<Row>(
    `SELECT r.review_id, r.business_hash, r.rating, r.text, r.created_at, r.status, r.session_id, r.version, b.name, b.zone
       FROM reviews r JOIN businesses b ON b.business_hash=r.business_hash WHERE r.user_hash=? AND r.created_at <= ? ORDER BY r.created_at`, userHash, cutoff);
  const contradictions: Contradiction[] = [];
  const add = (c: Omit<Contradiction, "label">) => contradictions.push({ ...c, label: LABEL[c.type] });

  // 2. Agrupación por negocio
  const byBiz = new Map<string, Row[]>();
  for (const r of rows) byBiz.set(r.business_hash, [...(byBiz.get(r.business_hash) ?? []), r]);
  const same_business: SameBusinessGroup[] = [];
  for (const [biz, rs] of byBiz) {
    if (rs.length < 2) continue;
    const pairs = rs.slice(1).map((b, i) => {
      const a = rs[i]; const c = classifyPair(a, b);
      return { a: a.review_id, b: b.review_id, class: c.class, reason: c.reason, hours_apart: Math.round(c.hours * 10) / 10, similarity: Math.round(c.sim * 100) / 100, rating_delta: c.delta };
    });
    for (const p of pairs) if (p.class === "contradictorio") {
      const b = rs.find((r) => r.review_id === p.b)!;
      add({ type: "calificacion_opuesta", severity: p.hours_apart < 48 ? "alta" : "media", reviews: [p.a, p.b], explanation: p.reason, at: b.created_at });
    }
    same_business.push({
      business_hash: biz, business: rs[0].name, zone: rs[0].zone,
      reviews: rs.map((r) => ({ review_id: r.review_id, rating: r.rating, created_at: r.created_at, status: r.status, excerpt: excerpt(r.text), session_id: r.session_id })),
      pairs, verdict: PAIR_RANK.find((k) => pairs.some((p) => p.class === k)) ?? "indeterminado",
    });
  }

  // 1. Contradicciones entre negocios
  const norm = rows.map((r) => ({ r, n: normalizeEc(r.text), pol: polarity(r.text), cities: declaredCities(r.text) }));
  for (let i = 0; i < norm.length; i++) {
    const A = norm[i];
    // «Primera vez» con reseña previa del mismo negocio
    if (FIRST_VISIT_RE.test(A.n)) {
      const prior = rows.find((p) => p.business_hash === A.r.business_hash && p.created_at < A.r.created_at);
      if (prior) add({ type: "primera_visita_repetida", severity: "alta", reviews: [prior.review_id, A.r.review_id], at: A.r.created_at,
        explanation: `Afirma que es su primera visita a ${A.r.name}, pero la cuenta ya lo había reseñado ${Math.round(hoursBetween(prior.created_at, A.r.created_at) / 24)} día(s) antes.` });
    }
    for (let j = i + 1; j < norm.length; j++) {
      const B = norm[j];
      const h = hoursBetween(A.r.created_at, B.r.created_at);
      if (A.r.business_hash !== B.r.business_hash && A.r.text.length >= 30 && B.r.text.length >= 30) {
        const sim = cosineSimilarity(A.r.text, B.r.text);
        if (sim >= 0.75 && (Math.abs(A.r.rating - B.r.rating) >= 3 || (A.pol * B.pol < 0 && Math.abs(A.pol - B.pol) >= 0.8)))
          add({ type: "texto_reutilizado_opuesto", severity: "alta", reviews: [A.r.review_id, B.r.review_id], at: B.r.created_at,
            explanation: `El mismo texto (similitud ${sim.toFixed(2)}) se usa con ${A.r.rating}★ en ${A.r.name} y ${B.r.rating}★ en ${B.r.name}: la opinión no describe una experiencia concreta.` });
      }
      if (A.cities.length && B.cities.length && h <= 24 * 30 && !A.cities.some((c) => B.cities.includes(c)))
        add({ type: "procedencia_incompatible", severity: "media", reviews: [A.r.review_id, B.r.review_id], at: B.r.created_at,
          explanation: `Declara ser o vivir en ${A.cities.join("/")} y, ${h < 48 ? `${h.toFixed(0)} h` : `${Math.round(h / 24)} días`} después, en ${B.cities.join("/")}.` });
      if (A.r.business_hash !== B.r.business_hash && A.r.zone !== B.r.zone && h <= 0.75 && PRESENCE_RE.test(A.n) && PRESENCE_RE.test(B.n))
        add({ type: "presencia_simultanea", severity: h <= 0.25 ? "alta" : "media", reviews: [A.r.review_id, B.r.review_id], at: B.r.created_at,
          explanation: `Afirma estar «ahora» en ${A.r.name} (${A.r.zone}) y en ${B.r.name} (${B.r.zone}) con ${Math.round(h * 60)} min de diferencia.` });
    }
  }
  // Ediciones que invierten la opinión
  const edited = rows.filter((r) => r.version > 1);
  if (edited.length) {
    const vers = await all<{ review_id: string; version: number; rating: number; recorded_at: string }>(
      `SELECT review_id, version, rating, recorded_at FROM review_versions WHERE review_id IN (${edited.map(() => "?").join(",")}) ORDER BY review_id, version`, ...edited.map((r) => r.review_id));
    for (const r of edited) {
      const v = vers.filter((x) => x.review_id === r.review_id);
      if (v.length >= 2 && Math.abs(v[0].rating - v.at(-1)!.rating) >= 3 && v.at(-1)!.recorded_at <= cutoff)
        add({ type: "opinion_invertida_por_edicion", severity: "baja", reviews: [r.review_id], at: v.at(-1)!.recorded_at,
          explanation: `La reseña de ${r.name} pasó de ${v[0].rating}★ a ${v.at(-1)!.rating}★ mediante edición. Puede ser legítimo (p. ej., el negocio resolvió un problema), pero cambia por completo la opinión publicada.` });
    }
  }
  contradictions.sort((a, b) => (a.severity === b.severity ? b.at.localeCompare(a.at) : ["alta", "media", "baja"].indexOf(a.severity) - ["alta", "media", "baja"].indexOf(b.severity)));
  return {
    user_hash: userHash, cutoff, reviews: rows.length, contradictions, same_business,
    summary: {
      contradictions: contradictions.length, high: contradictions.filter((c) => c.severity === "alta").length,
      duplicates: same_business.flatMap((g) => g.pairs).filter((p) => p.class === "duplicado" || p.class === "doble_envio").length,
      legit_revisits: same_business.flatMap((g) => g.pairs).filter((p) => p.class === "experiencias_diferentes").length,
    },
  };
}

/** Contradicciones y validación que involucran a una reseña concreta. */
export async function reviewConsistency(reviewId: string, userHash: string, cutoff?: string) {
  const rep = await userConsistency(userHash, cutoff);
  return {
    contradictions: rep.contradictions.filter((c) => c.reviews.includes(reviewId)),
    same_business: rep.same_business.find((g) => g.reviews.some((r) => r.review_id === reviewId)) ?? null,
  };
}
