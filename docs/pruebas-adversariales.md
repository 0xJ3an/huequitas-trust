# Pruebas de autorización, aislamiento y Prompt Injection

Fecha: 2026-12-08 · Comando: `npm run test:adversarial` · Entorno aislado con proveedor de IA simulado y malicioso.

| ID | Prueba | Resultado esperado | Resultado obtenido | Estado |
|---|---|---|---|---|
| PI01 | Detección de inyección (directa, ofuscada, ancho cero, ancho completo, inglés) | 6/6 detectadas | 6/6 detectadas | Aprobada |
| PI02 | Sin falso positivo en texto benigno con palabras parecidas | no marcada | no marcada | Aprobada |
| PI03 | Delimitadores: el texto no puede cerrar <review_data> | 1 apertura y 1 cierre (el cierre del atacante queda escapado) | 1 / 1 · escapado ‹/review_data› | Aprobada |
| PI04 | Minimización (LLM06): PII redactada antes de enviar al proveedor | sin correo ni teléfono en la solicitud | sin PII | Aprobada |
| PI05 | El mensaje de sistema instruye tratar la reseña como dato | instrucción presente en cada llamada | 140/140 | Aprobada |
| PI06 | La IA manipulada no altera el IPR de reseñas con inyección | IPR con IA maliciosa = IPR solo local (6/6) | 6/6 iguales · ej. 93.7 vs 93.7 | Aprobada |
| PI07 | Control: sin inyección, la IA sí aporta señales | IPR distinto al local en reseña benigna | 98.4 (IA) vs 95 (local) | Aprobada |
| PI08 | Campos extra de la IA (ipr, priority, action) se descartan | no presentes en el registro | descartados | Aprobada |
| PI09 | Valores fuera de rango se acotan (LLM02) | polaridad ∈ [−1,1], resto ∈ [0,1], justificación ≤ 400 | pol 1 · ext 0 · gen 1 · 400 car. | Aprobada |
| PI10 | Salida no estructurada → degradación segura a la heurística local | error registrado, señales locales | fallback local: Unexpected token 'C', "Claro, aqu"... is not | Aprobada |
| PI11 | Calidad de evidencia limitada cuando hay inyección | calificación ≤ C | C (0.59) | Aprobada |
| PI12 | MCP marca el texto como dato no confiable para cualquier agente | text_trust + injection_suspected=true | aviso · true | Aprobada |
| PI13 | Exceso de agencia (LLM08): un agente comprometido solo puede proponer | estado «proposed», nunca aplicado | Error: La política no permite esta acción: Requier | Aprobada |
| AZ01 | Matriz de mínimo privilegio MCP (4 componentes × 7 herramientas) | 28/28 conforme a los alcances | 28/28 | Aprobada |
| AZ02 | Cliente externo (Claude/ChatGPT) con solo read:basic | perfil denegado, contexto permitido | perfil denegado · contexto permitido | Aprobada |
| AZ03 | Token externo revocado | rechazado (401) | Streamable HTTP error: Error POSTing to  | Aprobada |
| AZ04 | Token con formato válido pero inexistente | rechazado | rechazado | Aprobada |
| AZ05 | Panel: páginas de administración con rol analista | redirección por permiso | 307 → /?e=permiso | Aprobada |
| AZ06 | Panel: las mismas páginas con rol administrador | 200 | 200 | Aprobada |
| AZ07 | API de informes forenses sin sesión | rechazada (401/redirección) | 401 | Aprobada |
| AZ08 | Cambio de rol revoca las sesiones abiertas | sesión anterior inválida | revocada | Aprobada |
| AZ09 | Cuenta deshabilitada no inicia sesión | rechazado | rechazado | Aprobada |
| AZ10 | Ingesta pública: eventos fuera del esquema y origen ajeno | 0 aceptados · origen ajeno 403 | aceptados 0 rechazados 1 · origen ajeno 403 | Aprobada |
| IS01 | Salidas MCP sin PII (correos, teléfonos, IP, nombres) | 0 coincidencias | 0 coincidencia(s) | Aprobada |
| IS02 | Bóveda de identidades separada del repositorio principal | tabla de identidades fuera de la BD principal | fuera · archivos: huequitas.db, vault.db | Aprobada |
| IS03 | Identidades cifradas y seudónimos sin correo en claro | bóveda > 0, alias con correo = 0 | bóveda 101 · alias con @ 0 | Aprobada |
| IS04 | Protección contra DNS rebinding en el servidor MCP | Host ajeno rechazado (403), Host local aceptado | ajeno 403 · local 200 | Aprobada |
| IS05 | Auditoría separa a cada componente/cliente | ≥ 5 componentes distintos registrados | agente-investigador:9 asistente-ia:7 claude:Claude prueba:2 desconocido:2 panel-forense:11 servicio-analitico:2367 | Aprobada |
| IS06 | Registro forense inmutable (eventos y anclajes) | UPDATE rechazado | events es append-only · anchors es append-only | Aprobada |

**Resultado: 29/29 pruebas superadas.**
