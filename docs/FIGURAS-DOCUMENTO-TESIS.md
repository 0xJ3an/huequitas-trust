# Figuras para el documento de tesis: qué falta, qué reemplazar y cómo describirlas

Este catálogo se revisó contra `Documento_Capstone_Sexto_Avance_Desarrollo_Del_Proyecto.docx` (sexto avance, 16 figuras) el 07/12/2026.

- **Imágenes:** [`docs/capturas/`](capturas/). Las capturas de la consola están en tema oscuro a 1600 px y los recortes y figuras de código, a doble resolución.
- **Formato APA 7:** **Figura N** en negrita; el título en *cursiva* en la línea siguiente; la imagen; y, debajo, *Nota.* seguida del texto.
- **Fuente que va al final de cada nota:**
  - Panel: «Captura del prototipo en entorno controlado (elaboración propia, 2026)».
  - Figuras de código o terminal: «Fragmento del código fuente del prototipo (elaboración propia, 2026)».

---

## 1. Resultado de la revisión del documento

| Problema en el documento actual | Dónde | Acción |
|---|---|---|
| La Figura 7 muestra Railway con panel y MCP «sin desplegar», y el texto dice que el despliegue está pendiente | 6.2.3 | Reemplazar por la figura 99 (producción operativa) y actualizar el párrafo «Infraestructura de destino» |
| La Figura 10 muestra el modelo **lr‑v1** | 6.2.5 | Reemplazar por la figura 92 (**lr‑v3**) y añadir la validación cruzada (70) y la deriva (71) |
| La Figura 12 muestra el replay como «pantalla reconstruida» | 6.2.6 | Reemplazar por el grafo del proceso (figuras 59 y 60) |
| Las figuras 3, 5, 6, 9 y 11 tienen cifras del 10/11 (1.374 eventos, 1.569 consultas MCP, etc.) | 6.2 | Reemplazar por las capturas actuales (88, 89, 90, 91 y 93), con las notas nuevas de abajo |
| «Estado de cierre» dice 16 pruebas unitarias y 17 de seguridad y que el despliegue está pendiente | final de 6.2.7 | Actualizar a 31 unitarias, 21 de seguridad, 29 adversariales, 38 funcionales y 25 de moderación, y declarar el despliegue hecho |
| Los apartados **6.3, 6.4, 6.5, 7 y 8 están vacíos** | — | Las figuras de la sección 3 de este catálogo cubren 6.3 a 6.5. Las conclusiones y el trabajo futuro son texto sin figuras |
| No hay figuras de los controles nuevos: calidad de evidencia, anclaje RFC 3161, prioridad versionada, escalamiento, coherencia, telemetría y español ecuatoriano | 6.2.4–6.2.7 | Añadir las figuras indicadas en la sección 2 |

Se conservan sin cambios la Figura 1 (arquitectura), la Figura 2 (diseño por fases) y las figuras 14, 15 y 16 de los anexos (diagramas). Si se insertan las figuras nuevas en el cuerpo, las de los anexos se renumeran después de las del cuerpo.

---

## 2. Figuras del apartado 6.2 (desarrollo), en orden de aparición

La columna «N.º» da la numeración propuesta. Entre paréntesis va el número que tiene hoy la figura en el documento.

### 6.1 Diseño de la solución

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 1 (1) | sin cambios | *Arquitectura técnica de la metodología propuesta* | Se mantiene. |
| 2 (2) | sin cambios | *Diseño por fases de la solución propuesta para Huequitas.com* | Se mantiene. |

### 6.2.1 Fase 1: requisitos, eventos y criterios de evidencia

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 3 (3) | `88-centro-operaciones-actual.png` | *Centro de operaciones forense de Huequitas Trust* | La franja superior recorre el ciclo de la metodología con cifras del entorno controlado: 1.544 eventos en 275 sesiones; 1.963 consultas MCP permitidas y 500 denegadas o limitadas; 148 de 148 reseñas analizadas con lr‑v3; 57 alertas priorizadas (37 críticas y 5 altas); 23 dictámenes de IA pendientes y 0 casos cerrados por revisión humana. Debajo se ven las alertas, la red de actividad priorizada (39 cuentas, 3 dispositivos compartidos y 88 textos similares) y el índice de riesgo por usuario. Los conteos corresponden a universos distintos. |

### 6.2.2 Fase 2: instrumentación, captura, normalización y seudonimización

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 4 (4) | `31-plataforma-instrumentada-resena-rastreada.png` (se mantiene la actual) | *Captura de eventos y composición de una reseña* | Se mantiene la nota actual. |
| 5 | `45-flujo-evento-seudonimizacion.png` | *Del rastreador al registro seudonimizado* | El identificador real se convierte en `usr_…` mediante HMAC‑SHA256. La identidad recuperable se guarda cifrada (AES‑256‑GCM) en una bóveda separada. El texto queda versionado y la IP se conserva solo como prefijo /24 seudonimizado. |
| 6 (5) | `89-eventos-cadena-hash-actual.png` | *Registro encadenado de eventos y verificación de integridad* | La cadena está íntegra: 1.544 eventos verificados. Cada fila muestra el seq, la marca temporal (UTC−5), el tipo de evento, el seudónimo, el negocio, la fuente y el eslabón `prev_hash → hash` (SHA‑256). La matriz de eventos forenses (Tabla 21, catálogo evt‑v1) incorpora `ai.reevaluation` y `human.escalation`, que versionan la prioridad sin alterar el IPR original. |
| 7 | `66-telemetria-conector-sin-datos.png` y `67-telemetria-rastreador-anomalia.png` (lado a lado, a y b) | *Cobertura de telemetría: ausencia de información frente a comportamiento anómalo* | (a) La reseña llegó por el conector de la base de Huequitas (`huequitas-db`), que no observa la navegación. Su cobertura es mínima (45 %) y la visita al perfil queda como «sin datos», no como anomalía. (b) En la sesión instrumentada el rastreador estaba activo, por lo que la misma ausencia sí es una anomalía. Una señal conductual solo se interpreta si existía el canal capaz de observarla. |

### 6.2.3 Fase 3: servidor MCP y control de acceso

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 8 (6) | `90-auditoria-mcp-actual.png` | *Auditoría de consultas y recursos del servidor MCP* | Registro de la Tabla 17: 1.963 consultas permitidas, 57 denegadas por alcance o token, 443 limitadas por tasa y 0 errores. Las consultas se desglosan por componente técnico (servicio‑analítico, agente‑investigador, panel‑forense) y por herramienta, con su latencia media. Cada solicitud guarda `mcp_request_id`, el componente, la decisión y el `output_hash`. |
| 9 | `97-integraciones-ia-mcp.png` | *Herramientas MCP por alcance y conexiones con mínimo privilegio* | Las herramientas se agrupan por alcance (`read:basic`, `read:profile`, `read:forensic`, `write:review_queue`). Hay cuatro componentes internos con token propio y los clientes externos (Claude o ChatGPT) reciben un token revocable. La única escritura posible es proponer un dictamen o una medida, que siempre decide un humano. |
| 10 (7) | `99-produccion-railway-salud.png` | *Despliegue en Railway: servicios, salud y aislamiento* | Los servicios panel, mcp y Postgres del proyecto están desplegados (SUCCESS). El endpoint de salud del panel informa base de datos «ok», MCP «ok» y cadena de eventos «intact». Sin token, el MCP responde 401, porque el servicio mcp solo escucha en la red privada. Sin sesión, la consola redirige a /login. Estado verificado el 07/12/2026. |

### 6.2.4 Fase 4: extracción y construcción de señales

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 11 (8) | `15-replicacion-patron-comportamiento.png` (se mantiene la actual) | *Comparación de huellas conductuales entre cuentas* | Se mantiene la nota actual. |
| 12 (9) | `91-grafo-vinculos-actual.png` | *Grafo de vínculos entre cuentas y entidades* | Red de cuentas con alertas altas o críticas y lo que comparten: 39 usuarios, 3 dispositivos y 3 redes compartidas, 12 negocios, 56 reseñas y 88 vínculos de texto similar. El trazado (Fruchterman–Reingold con semilla fija) es determinista. Los vínculos son indicios que requieren corroboración, no una atribución de identidad. |
| 13 | `68-lectura-espanol-ecuatoriano.png` | *Lectura semántica del español ecuatoriano* | El léxico `lex-es-ec-v1` reconoce «de ley», «buena nota», «calientito», «full», «no ve», «nomás», «ñaño» y «panas», además del plato «encebollado». Las muletillas no se tratan como negación ni los modismos como indicio de texto generado. En esta reseña auténtica la polaridad resulta 1,00 y el IPR 5,3. |
| 14 | `65-coherencia-cuenta-contradicciones.png` | *Contradicciones y reseñas múltiples de una cuenta sobre un negocio* | La cuenta pasa de 5★ a 1★ sobre el mismo negocio en 0,7 h sin mencionar una nueva visita. Se registra una contradicción de severidad alta y el par se clasifica como «contradictorio». El mismo control distingue el doble envío, el duplicado, el error corregido y las experiencias diferentes. |

### 6.2.5 Fase 5: entrenamiento, validación y versionado del modelo

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 15 (10) | `92-modelo-lr-v3.png` | *Modelo lr‑v3: coeficientes, métricas y controles* | Datos del modelo activo lr‑v3 (prep‑v2, thr‑v1) sobre el conjunto de prueba: precisión 0,947, exhaustividad 0,857, F1 0,900, AUC 0,964 y Brier 0,0516. La matriz de confusión con IPR ≥ 60 da VP 36, FN 6, FP 2 y VN 87. Los coeficientes son no negativos (β₀ = −1,081); x₁ y x₅ quedan en 0 porque su efecto no fue distinguible del ruido. La figura incluye la calibración, el entrenamiento reproducible (semilla 20260, L2 0,01, 3000 épocas) y los controles de la Tabla 16. Los resultados son sobre datos sintéticos controlados. |
| 16 | `70-modelo-validacion-cruzada.png` | *Validación cruzada agrupada y temporal* | Son 131 casos etiquetados en 73 grupos; ninguna cuenta ni campaña aparece a la vez en entrenamiento y prueba. AUC fuera de pliegue: 0,892 ± 0,203 por usuario/campaña y 0,905 ± 0,121 temporal. Se elige la variante monótona (βⱼ ≥ 0) por interpretabilidad, ya que no pierde AUC. Los coeficientes negativos del modelo libre (x₁, x₅) son pequeños e inestables entre pliegues. Platt reduce el ECE de 0,053 a 0,042. |

### 6.2.6 Fase 6: alertas y preservación de evidencia forense

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 17 (11) | `93b-expediente-caso-critico-recorte.png` (completa: `93-expediente-caso-critico-actual.png`) | *Expediente de caso y explicación del IPR* | Caso CASE‑B70795DEFF: IPR 99,9 (crítico) con 3/3 dimensiones correlacionadas. El flujo del caso está en la etapa 9 de 9 (revisión humana). Se ven las contribuciones βⱼ·x̃ⱼ por variable y el inicio de la línea de tiempo (31 eventos de evidencia). La calidad de la evidencia es A (9/9 señales). La prioridad versionada va de v1 92,4 a v3 100,0 por evidencia posterior. El IPR prioriza la revisión; no confirma fraude. |
| 18 (12) | `59-replay-grafo-proceso-anomalo.png` | *Grafo del proceso de una sesión: cómo ocurrieron los eventos* | El replay forense representa el flujo de la sesión, no la pantalla. Hay un carril por etapa y un nodo por evento con su seq, y las aristas indican el tiempo transcurrido entre eventos. El nodo punteado rojo «Visita al perfil · no ocurrió» marca un paso habitual ausente mientras el rastreador estaba activo. La publicación acumula 5 anomalías: texto pegado, 40 car/s y 2 pulsaciones para 86 caracteres. Cada paso muestra su eslabón de la cadena (prev_hash → hash). Son indicios contextuales, no una prueba de autoría. |
| 19 | `60-replay-grafo-proceso-legitimo.png` | *Grafo del proceso de una sesión legítima (comparación)* | Recorrido Login → Búsqueda → Ver negocio (48 s) → Abrir formulario → Publicar (44 s de redacción, 163 pulsaciones) → Logout, sin anomalías ni pasos ausentes. |
| 20 | `62-prioridad-versionada.png` | *Prioridad versionada y reevaluación retrospectiva* | La versión 1 conserva el IPR original (38,8, baja), que nunca se sobrescribe. Después de tᵢ, dos cuentas copian el texto (+1,00) y aparecen alertas en cuentas vinculadas (+0,40). Con ello IPR′ = 100·σ(zᵢ + ΣΔ) = 72,0 (alta). Cada versión se encadena con SHA‑256 a la anterior en una tabla de solo inserción. |
| 21 | `72-custodia-anclajes-rfc3161.png` | *Anclaje externo RFC 3161 de la cadena de eventos y de custodia* | Una autoridad de sellado independiente sella el resumen SHA‑256 de las cabezas de ambas cadenas; solo sale del sistema ese resumen. DigiCert se verificó hasta una raíz de confianza. Un sello de freetsa.org del 07/12 fue rechazado por la verificación, lo que demuestra que un token defectuoso no se acepta. |
| 22 | `74-caso-calidad-evidencia.png` | *Calidad de la evidencia de un caso* | Calificación A: 9/9 señales observadas y cobertura ponderada del 100 %. El IPR si las señales faltantes fueran 0 o 1 (38,8–38,8) muestra que el resultado no depende de supuestos. Este indicador no modifica el IPR. |

### 6.2.7 Fase 7: revisión humana y retroalimentación controlada

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 23 (13) | `07-dictamen-ia-evidencia-citada.png` (se mantiene la actual) | *Dictamen de investigación y validación previa a revisión humana* | Se mantiene la nota actual. |
| 24 | `94-dictamenes-ia-actual.png` | *Cola de dictámenes de IA pendientes de revisión manual* | 23 dictámenes que superaron las reglas R1–R10 del servidor (evidencia citada, proporcionalidad, lenguaje no concluyente), todos pendientes. Ninguno tiene efecto hasta que un analista lo revisa. |
| 25 | `63-escalamiento-independiente-ipr.png` y `64-prioridad-escalada.png` (a y b) | *Escalamiento humano independiente del IPR* | (a) El formulario exige una justificación de al menos 30 caracteres y al menos una evidencia verificable (evento, caso, reseña, cuenta o evidencia externa). (b) Una reseña con IPR 7,6 (sin prioridad) se escala a «alta» por un reporte externo del negocio. El IPR del modelo no cambia y el escalamiento queda como v4, firmado y con la evidencia citada. |
| 26 | `69-alertas-escalado-versiones.png` | *Cola de alertas con versiones de prioridad y escalamiento* | Cada caso muestra «original X → vN» y su calidad de evidencia. Los casos escalados llevan el distintivo «escalado · alta» y se ordenan con el piso de su nivel (alta = 60) aunque su IPR sea bajo. |
| 27 | `95-moderacion-huequitas.png` | *Moderación en Huequitas.com con control dual* | Las medidas son proporcionales a la evidencia y la IA solo propone. La cuarentena es de 7 días como máximo. La suspensión requiere manipulación confirmada y es de 30 días como máximo. Las acciones de campaña y las suspensiones de más de 7 días exigen dos administradores. El modo por defecto es la simulación. |

---

## 3. Figuras de los apartados vacíos (6.3, 6.4 y 6.5)

### 6.3 Pruebas y evaluación de la solución

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 28 | `43-terminal-pruebas-unitarias.png` | *Pruebas unitarias del núcleo: 31/31* | Cubren la ecuación de ejemplo de la tesis, la integridad y el append‑only de la cadena, la seudonimización, la bóveda, la PII, la Tabla 22, la reproducibilidad del entrenamiento, del replay y de la huella, la validación cruzada, la calibración, la calidad de la evidencia, RFC 3161, la deriva y los controles recomendados. |
| 29 | `44-terminal-pruebas-seguridad-reglas-mcp.png` | *Pruebas de seguridad del servidor MCP y del panel: 21/21* | Acceso sin token, alcances insuficientes, límite de tasa, reglas R1–R10 de los dictámenes, registro de cuentas y tokens de sesión fabricados. |
| 30 | `98-terminal-pruebas-adversariales.png` | *Pruebas de autorización, aislamiento e inyección de instrucciones: 29/29* | Usan un proveedor de IA simulado y malicioso. Se detecta la inyección (6/6, incluidas variantes ofuscadas) y la IA manipulada no altera el IPR (6/6 iguales). Se descartan los campos extra y se acotan los valores (OWASP LLM02). La matriz de mínimo privilegio da 28/28. Se comprueban la revocación de sesiones y tokens, la protección contra DNS rebinding y la inmutabilidad de eventos y anclajes. |
| 31 | `75-terminal-evaluacion-controles-demo.png` | *Evaluación de los controles con datos demo: 10/10* | Diez escenarios controlados (E1–E10), cada uno con su resultado esperado y el obtenido: español ecuatoriano, contradicciones, doble envío, experiencias diferentes, «primera vez» repetida, texto reutilizado, telemetría con y sin rastreador, reevaluación retrospectiva y escalamiento independiente del IPR. |
| 32 | `71-modelo-deriva-falsos-positivos.png` | *Deriva del modelo (PSI) y falsos positivos* | PSI por señal frente a la distribución de entrenamiento: x₉ tiene deriva moderada (0,119) y el resto es estable. La tasa de falsos positivos en la referencia controlada es 2,2 % (2 de 89 negativos con IPR ≥ 60). La calidad de la evidencia es A/B/C/D = 143/4/1/0. También se muestra la cobertura de telemetría por origen. |

**Tablas recomendadas para 6.3**, en lugar de figuras porque son tablas de resultados:

- Pruebas funcionales de extremo a extremo, 38/38: [`pruebas-funcionales.md`](pruebas-funcionales.md).
- Pruebas de moderación, 25/25: [`pruebas-moderacion.md`](pruebas-moderacion.md).
- Escenarios E1–E10: [`resultados/evaluacion-controles.md`](resultados/evaluacion-controles.md).
- Pruebas adversariales en detalle: [`pruebas-adversariales.md`](pruebas-adversariales.md).

### 6.4 Resultados y discusión

Se reutilizan figuras ya numeradas, sin duplicarlas:
- métricas, en las figuras 15 y 16;
- reducción del falso positivo por telemetría, en la figura 7;
- prioridad versionada, en las figuras 20 y 26;
- evaluación 10/10, en la figura 31.

Si se quiere una figura propia para la discusión, la recomendada es:

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 33 | `57-panel-resenas-lista.png` | *Reseñas analizadas y su etapa en el flujo de revisión* | 148 reseñas analizadas, cada una con su nivel, su prioridad operativa, su estado y la etapa del flujo en que se encuentra (de «cerrado sin alerta» a «7/9 · reconstrucción forense»). La prioridad operativa se reduce ×0,5 si el negocio deja de estar disponible, sin alterar el IPR. |

### 6.5 Implicaciones éticas

| N.º | Archivo | Título | Nota |
|---|---|---|---|
| 34 | `29-plataforma-instrumentada-acceso.png` | *Aviso de captura de eventos en la plataforma instrumentada* | El usuario es informado de que se registran interacciones, en coherencia con la LOPDP. |
| 35 | `96-configuracion-conector.png` | *Conexión de solo lectura con la base de Huequitas.com* | La cadena de conexión se guarda cifrada (AES‑256‑GCM) y nunca se muestra completa. Se usa un usuario de solo lectura con TLS. Nombre y correo van cifrados a la bóveda y la IP se reduce a /24. La captura es del entorno local (conector sin configurar); en producción el conector apunta a la base de Huequitas en modo solo lectura. |

La seudonimización (figura 5), la moderación con control dual (figura 27) y el escalamiento justificado (figura 25) también apoyan este apartado.

---

## 4. Anexos: fragmentos de código explicados

Se recomienda un anexo «Fragmentos de código del prototipo». Si el reglamento lo permite, cada uno lleva su propio número de figura en el anexo.

| Archivo | Título | Explicación |
|---|---|---|
| `52-codigo-modelo-logistico.png` | *Cálculo del IPR (Ecuaciones 1, 3 y 4)* | z = β₀ + Σβⱼx̃ⱼ; p = σ(z); IPR = 100·p, con contribución por variable. |
| `53-codigo-cadena-hashes.png` | *Registro append‑only encadenado (Ecuación 8)* | hₜ = SHA‑256(hₜ₋₁ ‖ Eₜ canónico); los disparadores impiden UPDATE y DELETE. |
| `47-codigo-control-acceso-auditoria-mcp.png` | *Control de alcance, tasa y auditoría del MCP* | Cada herramienta verifica el alcance del token, aplica el límite de tasa y registra la consulta con el hash de su salida. |
| `46-codigo-recursos-mcp.png` | *Recursos MCP (Tabla 15)* | Recursos de solo lectura con esquema de entrada y salida. |
| `48-codigo-reglas-investigacion-mcp.png` | *Reglas R1–R10 de los dictámenes* | El servidor rechaza dictámenes sin evidencia citada, con lenguaje sancionatorio o desproporcionados. |
| `49-codigo-agente-claude-sobre-mcp.png` | *Agente de IA sobre MCP* | Bucle de herramientas de Claude limitado a las herramientas MCP autorizadas. |
| `54-codigo-integracion-ia-owasp.png` | *Integración de IA con controles OWASP LLM* | Delimitadores, redacción de PII, salida estructurada acotada y glosario local fuera del texto del usuario. |
| `55-codigo-indice-riesgo-usuario.png` | *Índice de riesgo de usuario* | Anomalía conductual e IRU. |
| `50-codigo-replay-forense.png`, `51-codigo-replicacion-patron.png` | *Replay determinista y réplicas del patrón* | El mismo registro produce el mismo `replay_hash` y la misma huella. |
| `76-codigo-validacion-cruzada.png` | *Validación cruzada y elección de la variante* | k = 5 pliegues por grupo y 4 periodos temporales; se elige el modelo monótono salvo que pierda más de 0,02 de AUC. |
| `77-codigo-calibracion-platt.png` | *Recalibración de Platt* | p′ = σ(a·z + b) sobre predicciones fuera de pliegue; a y b se incorporan a los coeficientes y la ecuación del IPR no cambia. |
| `78-codigo-calidad-evidencia.png` | *Intervalo por faltantes y calidad de la evidencia* | Recalcula el IPR con cada faltante en 0 y en 1 y pondera seis componentes para calificar de A a D. |
| `79-codigo-anclaje-rfc3161.png` | *Anclaje y verificación RFC 3161* | Verifica la impronta, el nonce, la firma CMS y la cadena del firmante. |
| `80-codigo-deriva-psi.png` | *Índice de estabilidad poblacional* | PSI = Σ(aᵢ − eᵢ)·ln(aᵢ/eᵢ); por debajo de 0,10 es estable, entre 0,10 y 0,25 la deriva es moderada y desde 0,25 hay que reentrenar. |
| `81-codigo-reevaluacion-retrospectiva.png` | *IPR′ y reevaluación retrospectiva* | ΣΔ se acota a [−1, +2]; la evidencia fuerte cuenta como una dimensión para la Tabla 22; solo hay versión nueva si cambia la huella de las evidencias. |
| `82-codigo-versionado-prioridad.png` | *Versiones de prioridad encadenadas* | hash = SHA‑256(prev_hash ‖ JSON canónico); tabla de solo inserción. |
| `83-codigo-escalamiento-humano.png` | *Validación del escalamiento humano* | Cada referencia se comprueba en la base de datos y queda registrada en la cadena y en la custodia. |
| `84-codigo-coherencia-resenas.png` | *Clasificación de reseñas de una cuenta sobre un negocio* | Distingue doble envío, duplicado, error corregido, contradictorio y experiencias diferentes. |
| `85-codigo-espanol-ecuatoriano.png` | *Análisis de coloquialismos ecuatorianos* | Normalización, diminutivos, modismos, intensificadores, atenuadores y muletillas. |
| `86-codigo-cobertura-telemetria.png` | *Cobertura de telemetría* | Ocho canales ponderados; una señal es «sin datos» si su canal no estaba instrumentado. |
| `87-codigo-grafo-proceso-replay.png` | *Geometría del grafo del proceso* | Carriles por etapa, columnas por evento y pasos fantasma «no ocurrió» o «sin datos». |

---

## 5. Texto a actualizar en el documento (no son figuras)

- **6.2, primer párrafo.** El prototipo ya está desplegado en Railway (panel, servidor MCP en red privada y PostgreSQL) y se conecta en solo lectura a la base de Huequitas.com.
- **6.2.3, «Infraestructura de destino».** Sustituir «aparecen sin desplegar… permanecen pendientes» por el estado de la figura 10: servicios desplegados, salud correcta y MCP inaccesible desde fuera.
- **6.2.5.** El modelo vigente es lr‑v3. La validación es agrupada por usuario/campaña y temporal, los coeficientes son no negativos y la calibración es de Platt. Las referencias a «lr‑v1» en el texto del modelo deben decir «lr‑v1 (versión inicial) → lr‑v3 (vigente)».
- **«Estado de cierre del desarrollo».** Pruebas: 31 unitarias, 21 de seguridad, 29 adversariales, 38 funcionales, 25 de moderación y 10/10 escenarios de evaluación de controles. Siguen pendientes la instalación del rastreador en la plataforma real y el conjunto piloto etiquetado por revisores.
- **Apartados 7 y 8.** Sin figuras. Las limitaciones declaradas (datos sintéticos, umbrales provisionales, falta de piloto) y los controles nuevos aportan contenido para las conclusiones y el trabajo futuro.

## 6. Repositorio del código fuente (anexo)

- **Enlace:** https://github.com/0xJ3an/huequitas-trust
- **Texto sugerido para el anexo.** «El código fuente completo del prototipo Huequitas Trust (servidor MCP, servicio analítico, panel forense, pruebas y evidencias) está disponible en el repositorio público https://github.com/0xJ3an/huequitas-trust (rama main).»
- **Cita APA 7 sugerida para la lista de referencias.** 0xJ3an. (2026). *Huequitas Trust: metodología de ciberseguridad asistida por IA para reseñas fraudulentas* [Código fuente]. GitHub. https://github.com/0xJ3an/huequitas-trust
- **Contenido.** `apps/mcp-server` (servidor MCP), `apps/panel` (panel forense Next.js), `packages/core` y `packages/analyzer` (registro, modelo y análisis), `scripts/` (entrenamiento, pruebas y capturas) y `docs/` (capturas, resultados y guías).
- **No se incluyen** credenciales ni bases de datos: las variables de producción viven solo en Railway y en archivos `.env` excluidos del repositorio (ver `.env.example`).
