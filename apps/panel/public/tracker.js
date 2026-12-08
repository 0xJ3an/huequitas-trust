/*!
 * Huequitas Trust — rastreador de eventos v1 (Fase 2: instrumentación y captura)
 * - Solo eventos del catálogo evt-v1 dentro de la plataforma (sin terceros, sin cookies de rastreo).
 * - Identificador de sesión aleatorio en sessionStorage; el servidor lo seudonimiza (HMAC).
 * - Señales de composición de reseñas: tiempo de redacción, pulsaciones y pegado.
 * - Envío por lotes con reintento y sendBeacon al ocultar la página.
 */
(function () {
  "use strict";
  // Instalación en Huequitas.com: <script src="https://<panel>/tracker.js" data-endpoint="https://<panel>/api/collect"></script>
  var me = document.currentScript;
  var ENDPOINT = (me && me.getAttribute("data-endpoint")) || (me && me.src ? new URL("/api/collect", me.src).href : "/api/collect");
  var queue = [];
  var userRef = null;

  function rid() {
    var a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }
  function uuid() { return crypto.randomUUID ? crypto.randomUUID() : rid(); }
  function session() {
    try {
      var s = sessionStorage.getItem("ht_sid");
      if (!s) { s = "s-" + rid(); sessionStorage.setItem("ht_sid", s); }
      return s;
    } catch (e) { return "s-" + rid(); }
  }
  function device() {
    return {
      ua: navigator.userAgent.slice(0, 400),
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
      screen: screen.width + "x" + screen.height + "@" + (window.devicePixelRatio || 1),
      lang: navigator.language || "",
      automation: navigator.webdriver === true,
    };
  }

  function track(type, opts) {
    opts = opts || {};
    var ev = { event_id: uuid(), type: type, ts: new Date().toISOString(), session_token: session(), device: device(), data: opts.data || {} };
    if (userRef) ev.user_ref = userRef;
    if (opts.business) ev.business_ref = opts.business;
    if (opts.review) ev.review_ref = opts.review;
    queue.push(ev);
    if (queue.length >= 10 || type.indexOf("review.") === 0 || type.indexOf("auth.") === 0) flush();
  }

  function flush(useBeacon) {
    if (!queue.length) return;
    var batch = queue.splice(0, 50);
    var body = JSON.stringify({ events: batch });
    if (useBeacon && navigator.sendBeacon) {
      navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "application/json" }));
      return;
    }
    fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: body, keepalive: true, credentials: "same-origin" })
      .then(function (r) { if (r.status >= 500) queue = batch.concat(queue); })
      .catch(function () { queue = batch.concat(queue); });
  }

  /** Mide la composición de un formulario de reseña. */
  function composition(textarea) {
    var state = { start: 0, keys: 0, pasted: false, pastedChars: 0 };
    textarea.addEventListener("focus", function () { if (!state.start) state.start = performance.now(); });
    textarea.addEventListener("keydown", function () { state.keys++; });
    textarea.addEventListener("paste", function (ev) {
      state.pasted = true;
      try { state.pastedChars += ((ev.clipboardData || window.clipboardData).getData("text") || "").length; } catch (e) { /* sin acceso al portapapeles */ }
    });
    return {
      snapshot: function () {
        return { compose_ms: state.start ? Math.round(performance.now() - state.start) : 0, keystrokes: state.keys, pasted: state.pasted, pasted_chars: state.pastedChars };
      },
      reset: function () { state = { start: 0, keys: 0, pasted: false, pastedChars: 0 }; },
    };
  }

  setInterval(function () { flush(false); }, 2000);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(true); });

  window.HuequitasTracker = {
    identify: function (ref) { userRef = ref; },
    reset: function () { userRef = null; try { sessionStorage.removeItem("ht_sid"); } catch (e) {} },
    track: track,
    flush: flush,
    composition: composition,
  };
})();
