# Controles recomendados: implementación

Fecha: 2026-12-06. Pruebas: `packages/core/test/controls.test.ts`, que forma parte de `npm test` (31/31).

| Control | Objetivo | Implementación | Dónde se ve |
|---|---|---|---|
| Detección de contradicciones entre reseñas de una misma cuenta | Identificar cambios incompatibles de opinión | `consistency.ts` → `userConsistency()` (ver lista 1) | Ficha del caso, perfil del usuario, página de la reseña, MCP `analysis_result.consistency` |
| Reevaluación retrospectiva | Actualizar la prioridad cuando aparezcan nuevas evidencias | `priority.ts` → `reevaluateCase()` (ver lista 2) | Ficha del caso («Prioridad versionada», botón «Reevaluar ahora») |
| Análisis semántico del español ecuatoriano | Reconocer coloquialismos y expresiones locales | `ecuador.ts` (`lex-es-ec-v1`) (ver lista 3) | «Lectura en español ecuatoriano» (caso y reseña), MCP `analysis_result.language` |
| Validación de múltiples reseñas del mismo usuario sobre un negocio | Distinguir duplicaciones, errores y experiencias diferentes | `classifyPair()` (ver lista 4) | Coherencia de la cuenta (caso, usuario, reseña) |
| Medición de cobertura de telemetría | Diferenciar ausencia de información de comportamiento anómalo | `telemetry.ts` → `telemetryCoverage()` (ver lista 5) | Caso y reseña; resumen en «Deriva y falsos positivos» |
| Escalamiento independiente del IPR | Permitir investigaciones humanas justificadas por evidencias adicionales | `escalateCase()` / `deescalateCase()` (ver lista 6) | Formulario en el caso y en la página de la reseña; distintivo «escalado» en Alertas |
| Versionado de prioridades | Conservar el IPR original y las reevaluaciones posteriores | Tabla `priority_versions` (ver lista 7) | «Prioridad versionada» en el caso; «original X → vN» en Alertas; MCP `analysis_result.priority` |

## Detalle de cada control

1. **Contradicciones entre reseñas de una misma cuenta.** `userConsistency()` detecta seis tipos:
   - calificación opuesta sobre el mismo negocio sin indicio de una nueva visita;
   - el mismo texto con sentido opuesto en negocios distintos;
   - «primera vez» en un negocio que la cuenta ya había reseñado;
   - procedencias declaradas incompatibles (ciudades del Ecuador);
   - presencia simultánea en zonas distintas;
   - opinión invertida mediante edición.

   Cada contradicción lleva una severidad.

2. **Reevaluación retrospectiva.** Se calcula IPR′ = 100·σ(zᵢ + ΣΔ), con el ajuste acotado a [−1, +2]. La evidencia que se suma:
   - contradicciones;
   - copias posteriores del texto;
   - ráfaga de reseñas en las 24 h siguientes;
   - cuentas vinculadas confirmadas o alertadas;
   - duplicados;
   - decisiones exculpatorias, que restan prioridad.

   Se ejecuta tras cada análisis y cada 30 min en el planificador. El IPR del modelo no se modifica.

3. **Español ecuatoriano** (`lex-es-ec-v1`).
   - Reconoce modismos («de ley», «bacán», «chimbo», «un robo», «achachay»), intensificadores («full», «harto», «mismo») y atenuadores («maso», «medio»).
   - Las muletillas «no ve» y «nomás» no se tratan como negación.
   - También maneja diminutivos, abreviaturas de chat, letras alargadas y platos típicos.
   - Alimenta la polaridad (x₂, x₃) y un glosario local que se envía a la IA fuera del texto del usuario.

4. **Varias reseñas del mismo usuario sobre un negocio.** `classifyPair()` clasifica cada par consecutivo como:
   - doble envío;
   - duplicado;
   - error corregido;
   - contradictorio;
   - experiencias diferentes (separación en el tiempo, mención de una nueva visita u otros platos);
   - indeterminado.

5. **Cobertura de telemetría.** `telemetryCoverage()` mide ocho canales: sesión, navegación, composición, dispositivo, red, agente, autenticación y calidad.
   - Cada señal conductual se lee como «anomalía», «normal» o «sin datos».
   - El replay ya no marca «publicó sin visitar el perfil» cuando el origen (conector `huequitas-db`) no puede observar la navegación.

6. **Escalamiento independiente del IPR.**
   - Exige una justificación de al menos 30 caracteres y al menos una evidencia verificable: evento, caso, reseña, cuenta o evidencia externa.
   - Puede abrir un caso aunque el modelo no lo haya alertado.
   - El orden de la cola usa un piso por nivel: media 40, alta 60, crítica 85.
   - Queda registrado en la cadena de eventos (`human.escalation`) y en la custodia.

7. **Versionado de prioridades.**
   - La tabla `priority_versions` es de solo inserción y está encadenada con SHA-256.
   - La versión 1 es el IPR original y nunca se sobrescribe.
   - Cada reanálisis, reevaluación y escalamiento añade una versión nueva.
   - `alerts.original_ipr` y `alerts.original_level` conservan el valor original.
   - Los casos analizados antes de este cambio se completan desde sus análisis con un backfill idempotente.

## Replay: grafo del proceso

La «Pantalla reconstruida» se sustituyó por un **grafo del proceso**:
- Hay un carril por etapa: acceso, navegación, búsqueda, perfil del negocio, redacción, publicación y salida.
- Cada evento es un nodo. Las aristas siguen el orden temporal, con el Δ entre eventos.
- Se marcan las acciones a menos de 1 s y los eventos con anomalías.
- Se dibujan con borde punteado los pasos habituales que no ocurrieron (por ejemplo, «Visita al perfil · no ocurrió»). Si falta telemetría se indica como «sin datos».
- El grafo se recorre con la reproducción paso a paso. El detalle de cada nodo incluye su eslabón de la cadena (seq, prev_hash, hash).
