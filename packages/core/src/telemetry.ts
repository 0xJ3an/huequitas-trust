/**
 * Cobertura de telemetría: separa la ausencia de información del comportamiento anómalo.
 *
 * «Publicó sin visitar el perfil» solo es una anomalía si había instrumentación capaz de registrar la visita.
 * Una reseña puede llegar por el conector de la base de Huequitas (huequitas-db), que no ve la navegación. También
 * puede venir de una sesión cuyo rastreador no cargó en las páginas previas. En esos casos el dato falta y no es una señal.
 *
 * Canales medidos para cada reseña:
 *   - origen del evento de publicación
 *   - sesión vinculada
 *   - navegación previa
 *   - composición del texto
 *   - dispositivo, red y agente de usuario
 *   - autenticación
 *   - calidad de los eventos de la sesión
 */
import { all, get } from "./db.ts";

export type ChannelKey = "sesion" | "navegacion" | "composicion" | "dispositivo" | "red" | "agente" | "autenticacion" | "calidad";
export interface TelemetryChannel { key: ChannelKey; label: string; present: boolean; detail: string }
export type SignalStatus = "anomalia" | "normal" | "sin_datos";
export interface SignalReading { signal: string; status: SignalStatus; note: string }
export interface TelemetryCoverage {
  review_id: string; origin: string; instrumented: boolean; channels: TelemetryChannel[]; coverage: number;
  level: "completa" | "parcial" | "minima" | "ausente"; readings: SignalReading[]; summary: string;
}

/** Orígenes que ejecutan el rastreador en el navegador (pueden observar la navegación). */
export const INSTRUMENTED_SOURCES = new Set(["tracker", "simulator"]);
const NAV_TYPES = new Set(["page.view", "search", "business.view"]);

export async function telemetryCoverage(reviewId: string): Promise<TelemetryCoverage | null> {
  const r = await get<{ review_id: string; user_hash: string; business_hash: string; session_id: string | null; created_at: string; compose_ms: number | null; keystrokes: number | null; pasted: number | null; text: string }>(
    "SELECT review_id, user_hash, business_hash, session_id, created_at, compose_ms, keystrokes, pasted, text FROM reviews WHERE review_id=?", reviewId);
  if (!r) return null;
  const createEv = await get<{ source: string; seq: number; ts: string }>("SELECT source, seq, ts FROM events WHERE review_id=? AND type='review.create' ORDER BY seq LIMIT 1", reviewId);
  const origin = createEv?.source ?? "desconocido";
  const instrumented = INSTRUMENTED_SOURCES.has(origin);
  const sess = r.session_id ? await get<{ device_hash: string | null; net_hash: string | null; ua_family: string | null; started_at: string }>("SELECT device_hash, net_hash, ua_family, started_at FROM sessions WHERE session_id=?", r.session_id) : undefined;
  const evs = r.session_id ? await all<{ type: string; ts: string; seq: number; quality: string; business_hash: string | null; source: string }>(
    "SELECT type, ts, seq, quality, business_hash, source FROM events WHERE session_id=? AND source<>'system' ORDER BY ts, seq", r.session_id) : [];
  const createIdx = evs.findIndex((e) => e.type === "review.create");
  const before = createIdx >= 0 ? evs.slice(0, createIdx) : evs;
  const nav = before.filter((e) => NAV_TYPES.has(e.type));
  // ¿El rastreador registró navegación en algún momento de la sesión? (si nunca lo hizo, no había instrumentación de navegación)
  const navAnywhere = evs.some((e) => NAV_TYPES.has(e.type)) || (await get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM events WHERE user_hash=? AND type IN ('page.view','search','business.view') AND source IN ('tracker','simulator')`, r.user_hash))!.n > 0;
  // Si el rastreador registró otros eventos de la sesión antes de publicar (acceso, formulario), estaba activo
  // y habría registrado la navegación: su ausencia sí es informativa.
  const trackerActiveBefore = before.some((e) => INSTRUMENTED_SOURCES.has(e.source));
  const navInstrumented = instrumented && (navAnywhere || trackerActiveBefore);
  const composition = (r.compose_ms ?? -1) > 0 || (r.keystrokes ?? -1) >= 0;
  const invalid = evs.filter((e) => e.quality !== "valid").length;

  const channels: TelemetryChannel[] = [
    { key: "sesion", label: "Sesión vinculada", present: !!sess, detail: sess ? `${evs.length} eventos en la sesión` : origin === "huequitas-db" ? "Llega por el conector de la base (sin sesión de navegador)" : "Sin sesión" },
    { key: "navegacion", label: "Navegación previa", present: navInstrumented, detail: navInstrumented ? `${nav.length} evento(s) de navegación antes de publicar` : instrumented ? "El rastreador no registró navegación de esta cuenta" : "El origen no observa la navegación" },
    { key: "composicion", label: "Composición del texto", present: composition, detail: composition ? `${r.compose_ms && r.compose_ms > 0 ? (r.compose_ms / 1000).toFixed(0) + " s" : "tiempo n/d"} · ${r.keystrokes ?? "n/d"} pulsaciones${r.pasted ? " · pegado" : ""}` : "Sin métricas de escritura" },
    { key: "dispositivo", label: "Dispositivo", present: !!sess?.device_hash, detail: sess?.device_hash ? "Huella de dispositivo seudonimizada" : "No registrado" },
    { key: "red", label: "Red", present: !!sess?.net_hash, detail: sess?.net_hash ? "Red seudonimizada (/24)" : "No registrada" },
    { key: "agente", label: "Agente de usuario", present: !!sess?.ua_family, detail: sess?.ua_family ?? "No registrado" },
    { key: "autenticacion", label: "Autenticación", present: evs.some((e) => e.type.startsWith("auth.")), detail: evs.some((e) => e.type.startsWith("auth.")) ? "Inicio de sesión o alta registrados" : "Sin eventos de acceso en la sesión" },
    { key: "calidad", label: "Calidad de eventos", present: evs.length > 0 && invalid === 0, detail: evs.length ? (invalid ? `${invalid} evento(s) con calidad distinta de «valid»` : "Todos los eventos válidos") : "Sin eventos" },
  ];
  const W: Record<ChannelKey, number> = { sesion: 0.2, navegacion: 0.2, composicion: 0.2, dispositivo: 0.1, red: 0.1, agente: 0.05, autenticacion: 0.05, calidad: 0.1 };
  const coverage = Math.round(channels.reduce((s, c) => s + (c.present ? W[c.key] : 0), 0) * 1000) / 1000;
  const level = coverage >= 0.85 ? "completa" : coverage >= 0.5 ? "parcial" : coverage > 0 ? "minima" : "ausente";

  // Lecturas: cada señal conductual se interpreta solo si su canal existe
  const readings: SignalReading[] = [];
  const visited = before.some((e) => e.type === "business.view" && e.business_hash === r.business_hash);
  readings.push(!navInstrumented
    ? { signal: "Visita al perfil antes de publicar", status: "sin_datos", note: "No hay telemetría de navegación: no se puede afirmar que no visitó el perfil." }
    : visited ? { signal: "Visita al perfil antes de publicar", status: "normal", note: "Visitó el perfil del negocio antes de publicar." }
    : { signal: "Visita al perfil antes de publicar", status: "anomalia", note: "Con el rastreador activo, publicó sin abrir el perfil del negocio." });
  readings.push(!navInstrumented
    ? { signal: "Navegación previa en la sesión", status: "sin_datos", note: "Ausencia de información, no de actividad." }
    : nav.length ? { signal: "Navegación previa en la sesión", status: "normal", note: `${nav.length} evento(s) antes de publicar.` }
    : { signal: "Navegación previa en la sesión", status: "anomalia", note: "La sesión empieza directamente en la publicación." });
  const L = r.text.length;
  if (!composition) readings.push({ signal: "Composición del texto", status: "sin_datos", note: "Sin métricas de escritura: no se evalúa pegado ni velocidad." });
  else {
    const cps = r.compose_ms && r.compose_ms > 0 ? L / (r.compose_ms / 1000) : null;
    const anomalous = !!r.pasted || (cps !== null && cps > 15) || (r.keystrokes !== null && r.keystrokes >= 0 && L > 40 && r.keystrokes < L * 0.3);
    readings.push({ signal: "Composición del texto", status: anomalous ? "anomalia" : "normal", note: anomalous ? `${r.pasted ? "Texto pegado" : ""}${cps !== null && cps > 15 ? ` · ${cps.toFixed(0)} car/s` : ""}`.replace(/^ · /, "") || "Pocas pulsaciones para la longitud" : "Compatible con escritura humana." });
  }
  readings.push(!sess?.device_hash
    ? { signal: "Dispositivo compartido", status: "sin_datos", note: "Sin huella de dispositivo." }
    : { signal: "Dispositivo compartido", status: "normal", note: "Disponible para la señal relacional (x₈)." });

  const missing = channels.filter((c) => !c.present).map((c) => c.label.toLowerCase());
  const sinDatos = readings.filter((x) => x.status === "sin_datos").length;
  return {
    review_id: reviewId, origin, instrumented, channels, coverage, level, readings,
    summary: level === "completa" ? "Telemetría completa: la ausencia de un evento sí es informativa."
      : `Telemetría ${level} (${Math.round(coverage * 100)} %). Falta: ${missing.join(", ")}. ${sinDatos} señal(es) quedan «sin datos» en vez de anómalas.`,
  };
}

/** Distribución de la cobertura por origen (monitorización). */
export async function telemetryOverview(limit = 400) {
  const rows = await all<{ review_id: string }>("SELECT review_id FROM reviews ORDER BY created_at DESC LIMIT ?", limit);
  const items = (await Promise.all(rows.map((r) => telemetryCoverage(r.review_id)))).filter((x): x is TelemetryCoverage => !!x);
  const by = (k: TelemetryCoverage["level"]) => items.filter((i) => i.level === k).length;
  const origins = [...new Set(items.map((i) => i.origin))].map((o) => {
    const xs = items.filter((i) => i.origin === o);
    return { origin: o, n: xs.length, mean_coverage: Math.round((xs.reduce((s, i) => s + i.coverage, 0) / xs.length) * 1000) / 1000 };
  });
  const sinDatos = items.flatMap((i) => i.readings).filter((r) => r.status === "sin_datos").length;
  return { n: items.length, levels: { completa: by("completa"), parcial: by("parcial"), minima: by("minima"), ausente: by("ausente") }, origins, readings_without_data: sinDatos };
}
