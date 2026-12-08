/**
 * Fase 4: construcción del vector de características x₁…x₉ (preprocessing_version = prep-v2).
 *
 * Implementa literalmente las Ecuaciones (10)–(23) del documento de desarrollo:
 *   (10) C(a) = min(1, max(0, a))
 *   (11) wᵢℓ = (cᵢℓ/Lᵢ)·[ln((1+M)/(1+dℓ)) + 1]          (12) x₁ = max_{r∈Bᵢ} cos(wᵢ, w_r)
 *   (13) x₂ = |sᵢ|                                      (14) x₃ = |sᵢ − rᵢ*| / 2,  rᵢ* = (rᵢ − 3)/2
 *   (15) dᵢ = (tᵢ − t_alta)/86400, x₄ = C(1 − dᵢ/D)      (16) x₅ = C(nᵤ(tᵢ, W)/Q)
 *   (17) vᵢ = L/T, aᵢ = C(v/V₀), bᵢ = 1 − Iᵢ, cᵢ = C(Pᵢ/L)  (18) x₆ = α·a + γ·b + δ·c
 *   (19) x₇ = n_b(tᵢ, W) / n_total(tᵢ, W)
 *   (20) S(u,v) = 0,40·S_s + 0,25·S_r + 0,15·S_c + 0,20·S_t   (21) S_s = 1 − d_L/max(|A|)   (22) x₈ = max_v S(u,v)
 *   (23) x₉ = C(qᵢ), qᵢ = mᵢ/gᵢ
 *
 * Los valores no disponibles se registran como FALTANTES (null), nunca como cero sin justificación;
 * el modelo los imputa con la media de entrenamiento (x̃ = 0) y la regla de evidencia limita la prioridad.
 * Solo se usan datos con marca temporal ≤ tᵢ (tiempo de corte de la versión evaluada).
 */
import type { FeatureKey, FeatureVector } from "./model.ts";
import type { BusinessReviewWindow, RelationshipSignal, ReviewContext, SessionTimeline, SimilaritySummary, UserActivitySummary } from "./resources.ts";
import { polarity, templateFragmentScore, TEMPLATE_CATALOG_VERSION, TFIDF_VERSION } from "./text.ts";

export const PREPROCESSING_VERSION = "prep-v2";

/** Constantes versionadas de prep-v2 (unidades explícitas). */
export const FEATURE_PARAMS = {
  version: PREPROCESSING_VERSION,
  x1: { method: TFIDF_VERSION, candidates: "Bᵢ = reseñas de otras cuentas con created_at < tᵢ (excluye la propia versión)", corpus: "M = reseñas registradas hasta tᵢ" },
  x4: { D_days: 10 },
  x5: { W_hours: 24, Q: 5 },
  x6: { V0_chars_per_s: 15, alpha: 0.40, gamma: 0.30, delta: 0.30 },
  x7: { W_hours: 24, min_total: 5 },
  x8: { weights: { sequence: 0.40, rhythm: 0.25, composition: 0.15, text: 0.20 }, method: "max_v S(u,v) sobre cuentas elegibles con actividad ≤ tᵢ" },
  x9: { method: TEMPLATE_CATALOG_VERSION, fragment: "cláusula con ≥ 2 palabras" },
  standardization: "μ y σ poblacional (N) sobre entrenamiento; σ = 0 ⇒ σ := 1; faltante ⇒ media de entrenamiento",
} as const;

/** Ecuación (10). */
export const C = (a: number) => (Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 0);

// ---------------- Funciones puras por ecuación (verificables con los ejemplos del documento) ----------------

/** (13) */
export const eqX2 = (s: number) => Math.abs(s);
/** (14) */
export const eqX3 = (s: number, rating: number) => Math.abs(s - (rating - 3) / 2) / 2;
/** (15) — tiempos en milisegundos UTC; devuelve null si las fechas son incoherentes. */
export function eqX4(tMs: number, altaMs: number, D: number = FEATURE_PARAMS.x4.D_days): number | null {
  if (!Number.isFinite(tMs) || !Number.isFinite(altaMs) || tMs < altaMs) return null;
  const d = (tMs - altaMs) / 1000 / 86400;
  return C(1 - d / D);
}
/** (16) */
export const eqX5 = (n: number, Q: number = FEATURE_PARAMS.x5.Q) => C(n / Q);
/** (17)–(18) */
export function eqX6(L: number, Tsec: number, visited: 0 | 1, pastedChars: number, p = FEATURE_PARAMS.x6) {
  const v = L / Tsec;
  const a = C(v / p.V0_chars_per_s);
  const b = 1 - visited;
  const c = C(pastedChars / L);
  return { v, a, b, c, x6: p.alpha * a + p.gamma * b + p.delta * c };
}
/** (19) */
export const eqX7 = (nb: number, ntotal: number) => (ntotal > 0 ? nb / ntotal : null);
/** (20) */
export const eqS = (Ss: number, Sr: number, Sc: number, St: number) => 0.40 * Ss + 0.25 * Sr + 0.15 * Sc + 0.20 * St;
/** (23) */
export const eqX9 = (m: number, g: number) => (g > 0 ? C(m / g) : null);

// ---------------- Construcción del vector ----------------

export interface FeatureInputs {
  review: ReviewContext;
  user: UserActivitySummary;
  session: SessionTimeline | null;
  business: BusinessReviewWindow;
  similarity: SimilaritySummary;
  relationship: RelationshipSignal | null;
}

/** Señales del proveedor NLP: polaridad sᵢ ∈ [−1, 1] y puntuación de plantilla qᵢ. */
export interface TextSignals {
  polarity: number;                 // sᵢ
  template_q: number | null;        // qᵢ = mᵢ/gᵢ (o combinación documentada con el proveedor)
  template_detail: { m: number; g: number; matched: string[] };
  provider: string;
  // Compatibilidad con registros prep-v1 (solo informativo)
  extremity?: number;
  inconsistency?: number;
  generated_likelihood?: number;
}

export interface FeatureDetail {
  vector: FeatureVector;
  missing: FeatureKey[];
  evidence: Record<string, unknown>;
  dimensions: { textual: boolean; conductual: boolean; relacional: boolean; count: number };
  correlated_events: number;
  params: typeof FEATURE_PARAMS;
}

export function localTextSignals(review: Pick<ReviewContext, "text">): TextSignals {
  const t = templateFragmentScore(review.text);
  return {
    polarity: polarity(review.text),
    template_q: t.q,
    template_detail: { m: t.m, g: t.g, matched: t.matched },
    provider: `local-lexicon+${TEMPLATE_CATALOG_VERSION}`,
  };
}

export function buildFeatures(inp: FeatureInputs, text: TextSignals): FeatureDetail {
  const { review, user, session, business, similarity, relationship } = inp;
  const missing: FeatureKey[] = [];
  const tMs = Date.parse(review.created_at);
  const hasText = review.text.trim().length > 0;

  // x₁ (11)–(12)
  const x1 = hasText && similarity.max_similarity !== null ? C(similarity.max_similarity) : null;

  // x₂ (13) y x₃ (14)
  const s = Math.max(-1, Math.min(1, text.polarity));
  const x2 = hasText ? C(eqX2(s)) : null;
  const x3 = hasText ? C(eqX3(s, review.rating)) : null;

  // x₄ (15)
  const x4 = user.registered_at ? eqX4(tMs, Date.parse(user.registered_at)) : null;

  // x₅ (16): publicaciones review.create de la cuenta en (tᵢ − W, tᵢ], incluida la evaluada
  const x5 = user.reviews_in_window !== null && user.reviews_in_window !== undefined ? eqX5(Math.max(1, user.reviews_in_window)) : null;

  // x₆ (17)–(18): exige telemetría completa (tiempo de composición > 0); ausencia ≠ acción inexistente
  let x6: number | null = null;
  const sessionEvidence: Record<string, unknown> = {};
  const T = review.composition.compose_ms !== null && review.composition.compose_ms > 0 ? review.composition.compose_ms / 1000 : null;
  const L = review.text.length;
  if (T !== null && L > 0 && session) {
    const createdIdx = session.events.findIndex((e) => e.review_id === review.review_id_hash && e.type === "review.create");
    const before = createdIdx >= 0 ? session.events.slice(0, createdIdx) : session.events;
    const visited = before.some((e) => e.type === "business.view" && e.business_hash === review.business_id_hash) ? 1 : 0;
    const pastedChars = review.composition.pasted_chars ?? (review.composition.pasted ? Math.max(0, L - Math.max(0, review.composition.keystrokes ?? 0)) : 0);
    const r6 = eqX6(L, T, visited, pastedChars);
    x6 = C(r6.x6);
    Object.assign(sessionEvidence, {
      L_chars: L, T_s: round(T, 3), v_chars_per_s: round(r6.v, 2), a: round(r6.a, 4), I_visited: visited, b: r6.b,
      P_pasted_chars: pastedChars, c: round(r6.c, 4), navigation_events_before: before.filter((e) => e.type === "page.view" || e.type === "search" || e.type === "business.view").length,
      automation: session.ua_family === "automatizado" || session.events.some((e) => (e.payload as { automation_flag?: boolean }).automation_flag),
    });
  }

  // x₇ (19)
  const conc = business.concentration;
  const x7 = conc && conc.n_total >= FEATURE_PARAMS.x7.min_total ? eqX7(conc.n_business, conc.n_total) : null;

  // x₈ (20)–(22)
  const x8 = relationship && relationship.candidates > 0 ? C(relationship.max_score) : null;

  // x₉ (23)
  const x9 = hasText && text.template_q !== null ? C(text.template_q) : null;

  const raw: Record<FeatureKey, number | null> = {
    x1_text_similarity: x1, x2_extreme_polarity: x2, x3_text_rating_inconsistency: x3, x4_recent_account_risk: x4,
    x5_abnormal_review_frequency: x5, x6_session_behavior_risk: x6, x7_business_activity_concentration: x7,
    x8_account_relationship_signal: x8, x9_generated_text_likelihood: x9,
  };
  const vector = {} as FeatureVector;
  for (const [k, v] of Object.entries(raw) as [FeatureKey, number | null][]) {
    if (v === null) missing.push(k);
    vector[k] = v === null ? null : r4(v);
  }

  // Dimensiones correlacionadas (Tabla 22): activa si alguna señal disponible ≥ 0,6
  const hi = (k: FeatureKey) => (vector[k] ?? 0) >= 0.6;
  const textual = hi("x1_text_similarity") || hi("x9_generated_text_likelihood") || hi("x3_text_rating_inconsistency");
  const conductual = hi("x4_recent_account_risk") || hi("x5_abnormal_review_frequency") || hi("x6_session_behavior_risk");
  const relacional = hi("x7_business_activity_concentration") || hi("x8_account_relationship_signal");

  return {
    vector,
    missing,
    params: FEATURE_PARAMS,
    dimensions: { textual, conductual, relacional, count: [textual, conductual, relacional].filter(Boolean).length },
    correlated_events: session?.event_count ?? 0,
    evidence: {
      cutoff_t: review.created_at,
      polarity_s: round(s, 4), rating: review.rating, rating_star: (review.rating - 3) / 2,
      account_age_days: user.registered_at ? round((tMs - Date.parse(user.registered_at)) / 86400000, 3) : null,
      reviews_in_window: user.reviews_in_window, reviews_last_24h: user.reviews_last_24h,
      shared_device_accounts: user.shared_device_accounts, shared_network_accounts: user.shared_network_accounts,
      business_window: conc ? { n_business: conc.n_business, n_total: conc.n_total, window_hours: conc.window_hours, synchronized_accounts: business.synchronized_accounts.length } : null,
      similarity: { max: similarity.max_similarity, compared: similarity.compared, near_duplicates: similarity.near_duplicates, method: similarity.method },
      relationship: relationship ? { max_score: relationship.max_score, components: relationship.components, candidates: relationship.candidates, top_account: relationship.top_account } : null,
      template: { ...text.template_detail, q: text.template_q },
      composition: review.composition,
      session: sessionEvidence,
      text_signal_provider: text.provider,
      missing,
    },
  };
}

const r4 = (x: number) => Math.round(x * 10000) / 10000;
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
