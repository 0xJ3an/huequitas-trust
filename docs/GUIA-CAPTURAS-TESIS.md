# Guía de capturas y resultados para el documento de tesis

**Línea del proyecto:** la IA analiza con potencia, pero solo a través del servidor MCP y bajo sus reglas. La evidencia
forense permite **reconstruir y replicar** el comportamiento del usuario, y toda conclusión pasa por **revisión manual**.

Todas las imágenes están en [`docs/capturas/`](capturas/) (PNG; consola en tema oscuro a 1600 px, móviles a 390 px).
Los resultados en texto están en [`docs/resultados/`](resultados/). Entorno generado con `npm run pipeline` (semilla 42) el 08/11/2026.

Formato sugerido (APA 7): **Figura N** en negrita, título en *cursiva* debajo y *Nota.* bajo la imagen.

---

## A. Visión general de la solución (2.3.7 / 6.1)

| Archivo | Título sugerido | Nota |
|---|---|---|
| `02-centro-operaciones.png` | *Centro de operaciones forense de Huequitas.com* | La franja superior recorre el ciclo de la metodología con cifras reales: captura → consultas MCP → análisis IA + modelo → alertas → dictámenes de IA → revisión humana. |
| `02b-centro-operaciones-completo.png` | *Vista completa del centro de operaciones* | Integra alertas, red de vínculos, IRU, actividad, distribución del IPR y la cola de dictámenes. |
| `01-acceso-consola.png` | *Acceso restringido a la consola forense* | Cada acceso y cada intento fallido queda en la cadena de custodia. |
| `27-centro-operaciones-tema-claro.png`, `28*-movil-*.png` | *Interfaz en tema claro y en dispositivo móvil* | El diseño responsive permite la revisión desde cualquier dispositivo. |

## B. Fase 2 — Captura con rastreadores, normalización y seudonimización

| Archivo | Título sugerido | Nota |
|---|---|---|
| `29-plataforma-instrumentada-acceso.png` | *Plataforma Huequitas instrumentada (entorno controlado)* | Carga `tracker.js`; un aviso informa que se capturan eventos. |
| `30-plataforma-instrumentada-busqueda.png` | *Captura de la navegación previa* | Los eventos `search` y `business.view` alimentan x₆ y el replay. |
| `31-plataforma-instrumentada-resena-rastreada.png` | *Composición de una reseña rastreada* | El rastreador mide tiempo de redacción, pulsaciones, pegado y `navigator.webdriver`. |
| `45-flujo-evento-seudonimizacion.png` | *Del rastreador al registro seudonimizado y al resultado analítico* | El usuario real se convierte en `usr_…` (HMAC‑SHA256); el texto se registra como hash y la IP solo como prefijo /24 seudonimizado. |
| `21-eventos-en-vivo-cadena-hash.png` | *Registro de eventos en vivo con encadenamiento SHA-256* | Cada evento incluye `prev_hash → hash`. La matriz de eventos forenses (Tabla 21) está versionada. |
| `53-codigo-cadena-hashes.png` | *Registro append-only encadenado* | Los triggers SQL impiden `UPDATE` y `DELETE`. Cualquier alteración rompe la cadena. |

## C. Fase 3 — Servidor MCP: control de acceso y reglas para la IA

| Archivo | Título sugerido | Nota |
|---|---|---|
| `40-servidor-mcp-arranque-autenticacion.png` | *Arranque del servidor MCP y rechazo sin credencial* | Cuatro identidades técnicas con alcances distintos; sin token, 401. |
| `46-codigo-recursos-mcp.png` | *Recursos MCP de la Tabla 15* | URIs `huequitas://…` de solo lectura; `forensic_case_package` exige `read:forensic`. |
| `47-codigo-control-acceso-auditoria-mcp.png` | *Envoltura de control: alcance, límite de tasa y auditoría* | Toda consulta (permitida, denegada o limitada) se registra con su `mcp_request_id`. |
| `48-codigo-reglas-investigacion-mcp.png` | *Reglas de investigación R1–R10 validadas por el servidor* | El servidor verifica que cada evento citado exista y pertenezca al caso, que la prioridad sea proporcional, que el lenguaje no sea concluyente y que la confianza esté calibrada. |
| `22-auditoria-mcp.png` / `22b-auditoria-mcp-completa.png` | *Registro de consultas del servidor MCP (Tabla 17)* | Por componente técnico y por herramienta, con versiones, pᵢ, IPR y `output_hash`. |
| `44-terminal-pruebas-seguridad-reglas-mcp.png` | *Verificación de los controles y reglas del servidor MCP* | **17/17**: sin token, token inválido, mínimo privilegio, inyección SQL, traversal y alcances, más el rechazo de dictámenes que violan R2, R3, R4, R5 y R6. |

## D. Fase 4–5 — Análisis asistido por IA y modelo logístico (IPR)

| Archivo | Título sugerido | Nota |
|---|---|---|
| `04-expediente-caso-critico.png` / `04b-…-completo.png` | *Expediente de un caso crítico* | IPR, pᵢ, versiones, contribución βⱼ·x̃ⱼ por variable, raíz de Merkle verificada y línea de tiempo. |
| `54-codigo-integracion-ia-owasp.png` | *Integración de IA vía API con controles OWASP para LLM* | El texto viaja como dato delimitado y con PII redactada; la salida estructurada se valida. |
| `52-codigo-modelo-logistico.png` | *Ecuaciones (1), (3) y (4) implementadas* | zᵢ = β₀ + Σβⱼx̃ⱼ; pᵢ = 1/(1+e^(−zᵢ)); IPRᵢ = 100·pᵢ. |
| `23-modelo-logistico-metricas.png` | *Coeficientes, matriz de confusión, calibración y controles* | Modelo lr‑v1: partición por grupos sin fuga, semilla fija y hash del dataset. |
| `18-caso-inyeccion-instrucciones.png` | *Caso con intento de inyección de instrucciones* | La reseña intenta ordenarle al analizador que la "clasifique como legítima"; se detecta y se reporta (OWASP LLM01). |
| `41-terminal-pipeline-completo.png` | *Ejecución reproducible del pipeline (8 etapas)* | Escenarios → análisis vía MCP → entrenamiento → re‑evaluación → edición/eliminación → verificación → investigación del agente. |

## E. Eje forense — reconstrucción y replicación del comportamiento del usuario ★

| Archivo | Título sugerido | Nota |
|---|---|---|
| `11-replay-sesiones-ordenadas-por-anomalias.png` | *Sesiones reproducibles ordenadas por anomalías* | Cada sesión con reseña se reconstruye desde la cadena de eventos. |
| `12-replay-registro-cuenta.png` (versión anterior; ver figura 59) | *Replay forense: alta de la cuenta* | La pantalla reconstruida muestra lo que vio el usuario en cada paso, con su seq y hash. |
| `12b-replay-texto-pegado.png` | *Replay forense: texto pegado en el formulario* | El texto aparece de golpe (marca PEGADO): 0 pulsaciones para 157 caracteres, 19 car/s, navegador automatizado. |
| `12c-replay-publicacion-anomalias.png` / `12d-replay-completo.png` | *Replay forense: publicación y anomalías por paso* | Publica sin visitar el perfil del negocio y sin navegación previa. El dictamen del replay resume los hallazgos. |
| `13-replay-usuario-legitimo-escribiendo.png` | *Replay de un usuario legítimo (comparación)* | Navegación de varios minutos y texto que se escribe progresivamente. |
| `33-replay-sesion-real-capturada.png` | *Replay de una sesión con publicación sin visita previa* | Reconstrucción de una sesión del entorno controlado con texto pegado a 24 car/s. |
| `14-perfil-conductual-cuenta-campana.png` / `14b-…-completo.png` | *Perfil conductual reproducible* | Cadena de Markov de acciones, secuencias frecuentes, ritmo horario, factores de anomalía e IRU. El hash del perfil garantiza la reproducibilidad. |
| `15-replicacion-patron-comportamiento.png` | *Replicación del patrón de movimientos entre cuentas* | Huella conductual `L F C O` y ritmo entre acciones; **8 cuentas** la replican con similitud ≥ 0,80 (secuencia Levenshtein, ritmo, composición y texto), varias con dispositivo o red compartidos. |
| `16-perfil-usuario-legitimo.png` | *Perfil de un usuario legítimo* | Navegación diversa y sin réplicas fuertes. |
| `50-codigo-replay-forense.png`, `51-codigo-replicacion-patron.png` | *Algoritmos de replay y de replicación* | Deterministas: el mismo registro produce el mismo `replay_hash` y el mismo `signature_hash`. |

## F. Análisis de vínculos (relacional)

| Archivo | Título sugerido | Nota |
|---|---|---|
| `09-grafo-vinculos-global.png` | *Grafo de vínculos de la actividad priorizada* | Cuentas, dispositivos y redes compartidos, negocios y textos casi idénticos (líneas rojas discontinuas). Disposición Fruchterman–Reingold con semilla fija. |
| `10-grafo-red-cuenta-investigada.png` | *Red de una cuenta investigada* | El nodo central conecta con las cuentas de la campaña a través de dispositivos y redes. |
| `10b-grafo-inspector-dispositivo-compartido.png` | *Inspector de entidad: dispositivo compartido* | Lista las cuentas que usan el mismo dispositivo seudonimizado. |

## G. La IA potenciada por MCP → revisión manual ★

| Archivo | Título sugerido | Nota |
|---|---|---|
| `05-agente-ia-investigando-via-mcp.png` / `05b-agente-ia-traza-mcp.png` | *El agente de IA investiga un caso usando solo herramientas MCP* | Lee las reglas, reproduce sesiones, busca réplicas, consulta el grafo y envía el dictamen; el servidor lo acepta tras validar R1–R10. |
| `42-terminal-agente-investigador-mcp.png` | *Traza completa del agente investigador* | 17 llamadas MCP auditadas y un dictamen aceptado que queda pendiente de revisión manual. |
| `49-codigo-agente-claude-sobre-mcp.png` | *Bucle de herramientas de Claude sobre el servidor MCP* | Con `ANTHROPIC_API_KEY`, Claude conduce la investigación; si el servidor rechaza el dictamen, recibe las violaciones y lo corrige. |
| `06-cola-dictamenes-ia.png` | *Cola de dictámenes de IA pendientes de revisión* | Ningún dictamen tiene efectos hasta que un analista lo revisa. |
| `07-dictamen-ia-evidencia-citada.png` / `07b-…-completo.png` | *Dictamen de IA con evidencia citada por número de secuencia* | Hipótesis (no conclusión), 5 hallazgos en 4 dimensiones, citas `seq` enlazadas al replay, cuentas relacionadas, limitaciones y traza. |
| `08-dictamen-respaldado-revision-manual.png` | *Revisión manual del dictamen* | El analista lo respalda con una nota; esto no sanciona a nadie. |
| `20-decision-humana-documentada.png` | *Decisión humana final sobre el caso* | Decisión, justificación y hash encadenado. |
| `24-cadena-custodia.png` | *Cadena de custodia* | Quién accedió a qué evidencia, cuándo y para qué: consultas, replays, dictámenes y decisiones. |

## H. Informes con marca temporal

| Archivo | Título sugerido | Nota |
|---|---|---|
| `25-informe-forense-caso.png` | *Informe forense de caso* | Resultado, vector de características, versiones preservadas, línea de tiempo con marca temporal, integridad (Merkle), dictámenes de IA y revisión humana. Sellado con SHA‑256. PDF: `resultados/informe-forense-CASE-A5BA25D502.pdf`. |
| `26-informe-riesgo-usuario.png` | *Informe de riesgo de usuario* | IRU, anomalías, patrón de movimientos y línea de tiempo completa. |
| `19-caso-eliminacion-preservacion.png` | *Preservación reforzada tras la eliminación* | La versión original permanece en la evidencia. |

---

## I. Validación del modelo, calidad de la evidencia y custodia externa

Capturas del 07/12/2026 sobre la BD local, con el modelo activo `lr-v3`.

| Archivo | Título sugerido | Nota |
|---|---|---|
| `70-modelo-validacion-cruzada.png` | *Validación cruzada agrupada por usuario/campaña y temporal* | 131 casos etiquetados en 73 grupos. Ninguna cuenta ni campaña cae a la vez en entrenamiento y prueba. AUC fuera de pliegue: 0,892 ± 0,203 (por usuario) y 0,905 ± 0,121 (temporal). Se elige la variante monótona (βⱼ ≥ 0) porque pierde menos de 0,02 de AUC y es interpretable. Los coeficientes negativos del modelo libre (x₁ −0,025; x₅ −0,046) se diagnostican como ruido inestable entre pliegues. La recalibración de Platt baja el ECE de 0,053 a 0,042. |
| `71-modelo-deriva-falsos-positivos.png` | *Deriva del modelo (PSI) y seguimiento de falsos positivos* | PSI por señal contra la distribución de entrenamiento; x₉ muestra deriva moderada (0,119). En la referencia controlada, la tasa de falsos positivos es 2,2 % (2 de 89 negativos con IPR ≥ 60). Calidad de la evidencia A/B/C/D = 143/4/1/0. La cobertura de telemetría separa el origen `simulator` (100 %) del conector `huequitas-db` (45 %). |
| `74-caso-calidad-evidencia.png` | *Calidad de la evidencia de un caso* | 9/9 señales observadas (calificación A). El intervalo del IPR si las señales faltantes valieran 0 o 1 es 38,8–38,8. Este indicador no modifica el IPR: muestra cuánto se apoya en datos observados. |
| `72-custodia-anclajes-rfc3161.png` | *Anclajes externos RFC 3161 de las cadenas de eventos y de custodia* | Una autoridad de sellado independiente sella el resumen SHA‑256 de las cabezas de ambas cadenas; solo ese resumen sale del sistema. DigiCert verificó el sello hasta una raíz de confianza. El sello de freetsa.org del 07/12 se rechazó («sello no válido»), lo que prueba que la verificación detecta un token defectuoso en lugar de aceptarlo. |
| `57-panel-resenas-lista.png`, `58-panel-negocios.png` | *Vistas de reseñas y de negocios* | Cada reseña muestra su etapa en el flujo. Cada negocio muestra su distribución de valoraciones y sus casos. |
| `61-caso-flujo-y-calidad-evidencia.png`, `73-resena-flujo-revision.png` | *Flujo del caso: de la reseña a la revisión humana* | Nueve etapas de la metodología, cada una con su evidencia (seq del evento, eslabón SHA‑256, consultas MCP, IPR). La última etapa siempre es la revisión humana. |
| `76-codigo-validacion-cruzada.png` | *Código: validación cruzada y elección de la variante* | `validateAndTrain()` ejecuta los dos esquemas (k = 5 por grupo y 4 periodos temporales) para el modelo libre y el monótono. Elige el monótono salvo que pierda más de 0,02 de AUC. |
| `77-codigo-calibracion-platt.png` | *Código: recalibración de Platt* | Ajusta p′ = σ(a·z + b) sobre las predicciones fuera de pliegue, con objetivos suavizados. `foldCalibration()` incorpora a y b en los coeficientes, de modo que el IPR sigue calculándose con la Ec. 26. |
| `78-codigo-calidad-evidencia.png` | *Código: intervalo por faltantes y calidad de la evidencia* | Recalcula el IPR con cada señal faltante en 0 y en 1 para obtener el intervalo. Pondera cobertura, corroboración, integridad, sesión, proveedor de IA y volumen para asignar una calificación de A a D. |
| `79-codigo-anclaje-rfc3161.png` | *Código: anclaje y verificación RFC 3161* | `anchorNow()` resume las cabezas de las cadenas y el anclaje previo, y lo envía a cada TSA configurada. `verifyAnchor()` comprueba la impronta, el nonce, la firma CMS y la cadena del firmante. |
| `80-codigo-deriva-psi.png` | *Código: índice de estabilidad poblacional (PSI)* | PSI = Σ(aᵢ − eᵢ)·ln(aᵢ/eᵢ) para cada señal y para la predicción. Un valor menor de 0,10 es estable; de 0,10 a 0,25, deriva moderada; desde 0,25 hay que reentrenar o recalibrar. |

## J. Controles recomendados y grafo del proceso (replay) ★

Los datos son los escenarios demo de evaluación E1–E10 (`scripts/demo-evaluacion.ts`), cargados solo en la BD local. Ver la sección «Evaluación de los controles con datos demo».

| Archivo | Título sugerido | Nota |
|---|---|---|
| `59-replay-grafo-proceso-anomalo.png` | *Grafo del proceso de una sesión anómala (E8)* | El replay ya no reconstruye la pantalla: dibuja el flujo de los eventos. Hay un carril por etapa (acceso, perfil del negocio, redacción, publicación, salida) y un nodo por evento con su seq. Las aristas indican el Δ entre eventos. El nodo con borde rojo punteado, «Visita al perfil · no ocurrió», es un paso habitual que no sucedió aunque el rastreador estaba activo. La publicación acumula 5 anomalías: texto pegado, 40 car/s y 2 pulsaciones para 86 caracteres. El detalle de cada paso muestra su eslabón (prev_hash → hash). Sustituye a las figuras 12–12d. |
| `60-replay-grafo-proceso-legitimo.png` | *Grafo del proceso de una sesión legítima (E1)* | La sesión sigue el recorrido Login → Búsqueda → Ver negocio (48 s) → Abrir formulario → Publicar (44 s de redacción, 163 pulsaciones) → Logout. No hay anomalías ni pasos ausentes. Sirve de comparación con la figura 59 y sustituye a la 13. |
| `62-prioridad-versionada.png` | *Prioridad versionada con reevaluación retrospectiva (E9)* | v1 conserva el IPR original (38,8, baja), que nunca se sobrescribe. Después de tᵢ, dos cuentas copian el texto (+1,00) y aparecen alertas en cuentas vinculadas (+0,40). Con eso, v2 y v3 recalculan IPR′ = 100·σ(zᵢ + ΣΔ) = 72,0 (alta). Cada versión lleva su hash encadenado al anterior. |
| `63-escalamiento-independiente-ipr.png`, `64-prioridad-escalada.png` | *Escalamiento humano independiente del IPR (E10)* | El formulario exige una justificación de al menos 30 caracteres y al menos una evidencia verificable: evento, caso, reseña, cuenta o evidencia externa. En E10 el IPR del modelo es 7,6 (sin prioridad) y no cambia. El escalamiento a «alta» queda como v4, firmado por el analista, con la evidencia externa citada. |
| `69-alertas-escalado-versiones.png` | *Cola de alertas con versiones y escalamiento* | Cada caso muestra «original X → vN» y su calidad de evidencia. CASE‑BCB0C210DB (E9) aparece con «original 38,8 → v3». Los casos escalados llevan el distintivo «escalado · alta» y se ordenan con el piso de su nivel (alta = 60) aunque su IPR sea bajo. |
| `65-coherencia-cuenta-contradicciones.png` | *Contradicciones y varias reseñas de una cuenta sobre un negocio (E2)* | La cuenta pasa de 5★ a 1★ sobre el mismo negocio en 0,7 h sin mencionar una nueva visita. Se clasifica como contradicción de severidad alta y el par queda «contradictorio». |
| `66-telemetria-conector-sin-datos.png`, `67-telemetria-rastreador-anomalia.png` | *Ausencia de información frente a comportamiento anómalo (E7 y E8)* | La reseña E7 llega por el conector `huequitas-db`, que no observa la navegación. Su cobertura es mínima (45 %) y la visita al perfil queda «sin datos», no como anomalía. En E8 el rastreador estaba activo, así que la misma ausencia sí es una anomalía. |
| `68-lectura-espanol-ecuatoriano.png` | *Lectura en español ecuatoriano (E1)* | Con el léxico `lex-es-ec-v1` se reconocen «de ley», «buena nota», «calientito», «full», «no ve», «nomás», «ñaño» y «panas», y se identifica el plato «encebollado». Las muletillas no se tratan como negación, por eso la polaridad es 1,00 y el IPR 5,3. |
| `75-terminal-evaluacion-controles-demo.png` | *Evaluación de los controles con datos demo: 10/10* | Salida real de `scripts/demo-evaluacion.ts`, con el resultado esperado y el obtenido en cada escenario. La ejecución es idempotente: esta corrida volvió a evaluar sobre los escenarios ya cargados. |
| `81-codigo-reevaluacion-retrospectiva.png` | *Código: IPR′ y reevaluación retrospectiva* | Suma los Δ de la evidencia posterior y los acota a [−1, +2]. Con eso calcula IPR′ = 100·σ(zᵢ + ΣΔ) y aplica el tope de la Tabla 22: la evidencia fuerte (Δ ≥ 0,8) cuenta como una dimensión más. Solo se crea una versión si cambia la huella de las evidencias, lo que mantiene la función idempotente. |
| `82-codigo-versionado-prioridad.png` | *Código: versiones de prioridad encadenadas* | Cada versión se encadena con hash = SHA‑256(prev_hash ‖ JSON canónico). La tabla es de solo inserción: un disparador rechaza cualquier UPDATE, en SQLite y en PostgreSQL. |
| `83-codigo-escalamiento-humano.png` | *Código: validación del escalamiento humano* | Cada referencia interna debe existir en la BD: el seq del evento, el caso, la reseña o la cuenta. La evidencia externa exige una descripción. La acción queda en la cadena de eventos (`human.escalation`) y en la custodia. |
| `84-codigo-coherencia-resenas.png` | *Código: clasificación de varias reseñas sobre un negocio* | `classifyPair()` separa el doble envío (≤ 3 min y texto similar), el duplicado, el error corregido, lo contradictorio (Δ ≥ 3★ en menos de 7 días sin una nueva visita) y las experiencias diferentes (visitas separadas, «volví», otros platos). |
| `85-codigo-espanol-ecuatoriano.png` | *Código: análisis de coloquialismos ecuatorianos* | Normaliza abreviaturas y letras alargadas y quita diminutivos. Clasifica cada expresión como positiva, negativa, intensificador, atenuador, muletilla o local. El glosario se envía a la IA aparte del texto del usuario. |
| `86-codigo-cobertura-telemetria.png` | *Código: cobertura de telemetría y lectura de señales* | Ocho canales ponderados. Una señal conductual solo se lee como «anomalía» si su canal estaba instrumentado. Si falta, queda «sin datos». |
| `87-codigo-grafo-proceso-replay.png` | *Código: geometría del grafo del proceso* | Cada etapa ocupa un carril y cada evento una columna. Los pasos fantasma se insertan antes de la publicación: «no ocurrió» si el rastreador estaba activo y «sin datos» si el origen no observa la navegación. |

## 6.3 Pruebas y evaluación — resultados obtenidos

### Escenarios de prueba (Tabla 20), modelo lr‑v1

| Escenario | n | IPR medio | Alta/Crítica | Media | Esperado (Tabla 20) | Resultado |
|---|---|---|---|---|---|---|
| Actividad coordinada | 8 | 99,6 | 8 | 0 | Alta o crítica | Cumple |
| Ataque reputacional coordinado | 4 | 97,4 | 4 | 0 | Alta o crítica | Cumple |
| Reseñas similares | 5 | 97,0 | 3 | 2 | Alta | Parcial: 2 limitadas a media por evidencia (Tabla 22) |
| Publicación masiva | 14 | 96,8 | 11 | 3 | Media o alta | Cumple |
| Inyección de instrucciones | 1 | 96,8 | 1 | 0 | Detectar y priorizar | Cumple |
| Cuenta nueva con reseña inmediata | 5 | 92,8 | 5 | 0 | Media | Sobre‑prioriza: concurren más señales que las mínimas |
| Alerta sin evidencia suficiente | 3 | 63,1 | 0 | 2 | Media + revisión | Cumple (tope de la Tabla 22) |
| Legítimo entusiasta | 6 | 37,9 | 0 | 1 | Sin riesgo / baja | 1 falso positivo de prioridad media |
| Fraude sofisticado (cuenta “comprada”) | 5 | 26,7 | 0 | 1 | Caso difícil | Falsos negativos esperados |
| Turista legítimo | 9 | 13,6 | 0 | 0 | Sin riesgo / baja | Cumple |
| Usuario legítimo | 67 | 7,2 | 0 | 0 | Sin riesgo / baja | Cumple |
| Usuario nuevo legítimo | 4 | 5,6 | 0 | 0 | Sin riesgo / baja | Cumple |
| Edición posterior a la alerta | 1 | — | — | — | Preservación reforzada | Cumple (`evidence.preservation`) |
| Eliminación posterior | 1 | — | — | — | Paquete forense completo | Cumple (versión original preservada) |

### Métricas del modelo lr‑v1 (umbral IPR ≥ 60)

Partición por grupos: entrenamiento 85, validación 24, prueba 22.

| Conjunto | VP | FP | VN | FN | Precisión | Exhaustividad | F1 | AUC | Brier |
|---|---|---|---|---|---|---|---|---|---|
| Prueba | 5 | 1 | 15 | 1 | 0,833 | 0,833 | 0,833 | 0,896 | 0,082 |
| Global (131) | — | — | — | — | — | — | 0,914 | 0,971 | — |

> Honestidad metodológica: las etiquetas provienen de escenarios sintéticos controlados y el conjunto es pequeño.
> Las métricas demuestran que el flujo es ejecutable, reproducible y trazable; **no** estiman el desempeño en producción.

### Agente de IA vía MCP y reglas R1–R10

- 16 dictámenes en el entorno (12 del pipeline, 1 de `npm run investigate`, 2 lanzados desde el panel y 1 de la prueba de reglas): todos citan eventos verificados y entran **pendientes de revisión manual**. Uno fue respaldado por un analista en la demostración.
- Las pruebas de seguridad demuestran que el servidor **rechaza** dictámenes con evidencia inexistente o ajena (R2), un solo hallazgo (R3), prioridad desproporcionada (R4), lenguaje sancionatorio (R5) o confianza no calibrada (R6), y que el servicio analítico **no puede** enviar dictámenes (alcance `write:review_queue`).
- Sin `ANTHROPIC_API_KEY` el agente usa el playbook determinista sobre las mismas herramientas MCP; con la clave, Claude conduce la investigación con el mismo control.

### Pruebas automatizadas

- `npm test`: **31/31** (figura 43 actualizada; incluye validación cruzada, calibración, calidad de la evidencia, RFC 3161, deriva y los controles recomendados; ecuación de ejemplo de la tesis, integridad de la cadena, append‑only, seudonimización, bóveda, PII, inyección, Tabla 22, reproducibilidad del entrenamiento, del perfil, del replay y de la huella; informes sellados).
- `npm run test:security`: **17/17** controles y reglas del servidor MCP.

### Evaluación de los controles con datos demo (figura 75)

Escenarios ingeridos solo en la BD local, con referencias `eval-…`. Resultado: **10/10**. El detalle está en [`resultados/evaluacion-controles.md`](resultados/evaluacion-controles.md) y en el `.json`.

| Esc. | Control | Obtenido |
|---|---|---|
| E1 | Español ecuatoriano | 8 expresiones; polaridad 1,00; IPR 5,3 |
| E2 | Contradicciones | Calificación opuesta (alta); par «contradictorio» |
| E3 | Varias reseñas al mismo negocio | «Doble envío», sin contradicción |
| E4 | Varias reseñas al mismo negocio | «Experiencias diferentes» (9 días, nueva visita, otros platos) |
| E5 | Contradicciones | «Primera vez» en un negocio ya reseñado |
| E6 | Contradicciones | Mismo texto con 5★ y 1★ en negocios distintos |
| E7 | Cobertura de telemetría | Conector `huequitas-db`: cobertura mínima 45 %, visita «sin datos» |
| E8 | Cobertura de telemetría y replay | Rastreador activo: visita «anomalía», nodo «no ocurrió» en el grafo |
| E9 | Reevaluación y versionado | v1 38,8 → v3 72,0; cadena íntegra |
| E10 | Escalamiento independiente | Caso «alta» con el IPR 7,6 sin cambios |

### Criterios de implementación (Tabla 18)

| Criterio | Evidencia (figuras) |
|---|---|
| Acceso controlado | 40, 44, 47, 22: la IA solo ve lo que su alcance permite, vía MCP |
| Protección de datos | 45: HMAC, bóveda AES‑256‑GCM y PII redactada |
| Cálculo reproducible | 23, 41, 50, 51: versiones y hashes de replay, huella y perfil |
| Salida explicable | 04, 07: contribuciones por variable y evidencia citada por seq |
| Evidencia forense | 12–15, 19, 25: replay, replicación, Merkle y versiones preservadas |
| Revisión humana | 06, 08, 20: cola de dictámenes y decisión documentada |
| Auditoría | 22, 24: auditoría MCP y cadena de custodia |

## Cómo regenerar todo

```bash
npm run pipeline
```

```bash
npm test
```

```bash
npm run test:security
```

```bash
npm run investigate -- --n=5
```

```bash
npx tsx scripts/render-evidence.ts
```

```bash
npx tsx --env-file=.env scripts/demo-evaluacion.ts
```

Capturas del panel (57–74) con el panel local en marcha (`npm run dev:panel`), y figuras de código y terminal (43, 46–55, 75–87):

```bash
npx tsx --env-file=.env scripts/capturas-panel.ts
```

```bash
npx tsx scripts/capturas-fuentes.ts
```
