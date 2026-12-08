import { CopyBox } from "./forms";

const TOOLS: { scope: string; items: [string, string][] }[] = [
  { scope: "read:basic", items: [
    ["get_dashboard_overview", "Estado general: eventos, reseñas, alertas por nivel, cadena"],
    ["list_open_alerts", "Casos priorizados por IPR pendientes de revisión humana"],
    ["get_analysis_result", "x₁…x₉, contribuciones, IPR (Ec. 26) y nivel del caso"],
    ["get_review_context", "Reseña (texto con PII redactada), negocio y composición"],
    ["list_pending_reviews", "Reseñas por analizar"],
    ["get_user_activity_summary", "Antigüedad (x₄), volumen en 24 h (x₅), historial"],
    ["get_business_review_window", "Ráfagas sobre un negocio (x₇)"],
    ["get_similarity_summary", "Similitud TF-IDF con reseñas previas (x₁)"],
    ["get_account_relationship_signal", "Relación entre cuentas S(u,v) (x₈, Ec. 20–22)"],
    ["list_user_sessions · get_session_timeline · get_session_replay", "Reproducción forense de sesiones"],
    ["get_moderation_options", "Medidas de moderación permitidas por la política para un caso"],
    ["verify_event_chain", "Integridad SHA-256 del registro append-only"],
    ["get_model_card · get_investigation_rules", "Modelo lr-v2, umbrales y reglas de la investigación"],
  ] },
  { scope: "read:profile", items: [
    ["list_high_risk_users", "Ranking de cuentas por índice de riesgo de usuario"],
    ["get_user_behavior_profile", "Perfil conductual completo de una cuenta"],
    ["find_behavioral_replicas", "Cuentas con comportamiento replicado"],
    ["get_entity_graph", "Grafo usuario–dispositivo–red–negocio"],
  ] },
  { scope: "read:forensic", items: [["get_forensic_case_package", "Paquete forense del caso (queda en la cadena de custodia)"]] },
  { scope: "write:review_queue", items: [["propose_moderation_action", "Proponer ocultar/cuarentena/suspender (un administrador la aprueba en Moderación)"], ["submit_for_human_review", "Enviar un dictamen (hipótesis) a la cola de revisión humana"]] },
];

const QUESTIONS = [
  "Dame un resumen del estado de Huequitas.com y verifica la integridad de la cadena de eventos.",
  "¿Qué casos críticos hay abiertos? Explica qué variables x₁…x₉ pesan más en cada uno.",
  "Analiza los 5 usuarios con mayor índice de riesgo: ¿hay réplicas conductuales o cuentas relacionadas?",
  "¿Algún negocio recibió una ráfaga de reseñas positivas en menos de 24 horas?",
  "Investiga el caso CASE-… y envíalo a revisión humana con la evidencia citada.",
];

export function ClaudeGuide({ base }: { base: string }) {
  const url = `${base}/api/mcp`;
  return (
    <div className="space-y-5 text-sm">
      <ol className="grid gap-4 lg:grid-cols-3">
        <li className="space-y-2 rounded-[4px] border border-line p-3">
          <div className="font-semibold">1 · Claude Code (terminal)</div>
          <p className="text-xs text-ink-2">Cree una conexión de tipo <em>Claude</em> abajo y ejecute el comando que aparece (incluye su token):</p>
          <CopyBox label="Plantilla" value={`claude mcp add --transport http huequitas ${url} --header "Authorization: Bearer hqt_…"`} />
          <p className="text-xs text-ink-3">Compruebe con <span className="mono">claude mcp list</span> y luego pida: “usa el prompt analisis_completo”.</p>
        </li>
        <li className="space-y-2 rounded-[4px] border border-line p-3">
          <div className="font-semibold">2 · Claude Desktop</div>
          <p className="text-xs text-ink-2">Ajustes › Desarrollador › Editar configuración, pegue el bloque JSON que genera el panel y reinicie Claude Desktop. Requiere Node.js (usa <span className="mono">mcp-remote</span>).</p>
          <p className="text-xs text-ink-2">Alternativa sin JSON: Ajustes › Conectores › <em>Añadir conector personalizado</em> con la URL que incluye el token.</p>
        </li>
        <li className="space-y-2 rounded-[4px] border border-line p-3">
          <div className="font-semibold">3 · claude.ai / ChatGPT</div>
          <p className="text-xs text-ink-2"><strong>claude.ai</strong>: Configuración › Conectores › Añadir conector personalizado › pegue la URL <span className="mono">{base}/api/mcp/k/&lt;token&gt;</span>.</p>
          <p className="text-xs text-ink-2"><strong>ChatGPT</strong>: Configuración › Conectores (modo desarrollador) › Crear › misma URL, autenticación “ninguna”.</p>
        </li>
      </ol>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <div className="label mb-2">Herramientas disponibles según los alcances de la conexión</div>
          <div className="space-y-3">
            {TOOLS.map((g) => (
              <div key={g.scope}>
                <div className="mono mb-1 text-[11px] font-semibold">{g.scope}</div>
                <ul className="space-y-0.5">
                  {g.items.map(([n, d]) => <li key={n} className="text-xs"><span className="mono">{n}</span> <span className="text-ink-3">— {d}</span></li>)}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <div>
            <div className="label mb-1">Prompts del servidor</div>
            <ul className="space-y-0.5 text-xs">
              <li><span className="mono">analisis_completo</span> <span className="text-ink-3">— recorrido integral conforme a la metodología</span></li>
              <li><span className="mono">investigar_caso</span> <span className="text-ink-3">— investigación de un caso y dictamen para revisión humana</span></li>
            </ul>
          </div>
          <div>
            <div className="label mb-1">Preguntas de ejemplo</div>
            <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{QUESTIONS.map((q) => <li key={q}>{q}</li>)}</ul>
          </div>
          <p className="rounded-[4px] border border-line bg-surface-2 p-2 text-[11px] text-ink-3">
            Garantías: el asistente solo lee datos seudonimizados vía MCP, cada llamada queda en la auditoría MCP con el nombre de la conexión, el acceso forense se registra en la cadena de custodia y los dictámenes son hipótesis que decide un humano.
          </p>
        </div>
      </div>
    </div>
  );
}
