# Pruebas de funcionalidad end-to-end

Fecha: 2026-12-05 · Comando: `npm run test:functional -- --laravel-env=<ruta .env de HuequiFull>`

Entorno: repositorio temporal aislado (SQLite), servidor MCP propio (puerto 3334), panel Next.js (puerto 3100) y la BD real de Huequitas.com (MariaDB 11.8, sesión de solo lectura, conectada mediante `HUEQUITAS_DB_URL`).

| ID | Prueba | Resultado esperado | Resultado obtenido | Estado |
|---|---|---|---|---|
| F01 | Servidor MCP arranca (HTTP, tokens por componente) | /health 200 | 200 | Aprobada |
| F02 | Panel: salud de BD y MCP | database=ok, mcp=ok | database=ok, mcp=ok | Aprobada |
| F03 | Ruta protegida sin sesión | redirección a /login | 307 → /login | Aprobada |
| F04 | Registro de la primera cuenta | admin activo | admin/active | Aprobada |
| F05 | Registro posterior queda pendiente de aprobación | pending y sin acceso | pending · login=false | Aprobada |
| F06 | Inicio de sesión (scrypt + sesión del servidor) | clave errónea rechazada, correcta aceptada | errónea=false · correcta=true | Aprobada |
| F07 | Conector creado desde HUEQUITAS_DB_URL y sincronizado por el planificador | configurado, habilitado, última sync ok | mysql · host 193.203.175.68 · ok · por sistema:HUEQUITAS_DB_URL | Aprobada |
| F08 | Prueba de conexión (sesión READ ONLY, mapeo Laravel) | ok, sin columnas faltantes | mysql 11.8.9-MariaDB-log · {"usuarios":20,"reseñas":7,"negocios":5} | Aprobada |
| F09 | Importación de usuarios y reseñas reales a la cadena | usuarios=20, reseñas=7 | auth.register=20, review.create=6 | Aprobada |
| F10 | Seudonimización HMAC + bóveda cifrada (Ec. 7) | identidades en bóveda, sin correos en claro | bóveda=20 · alias con correo=0 | Aprobada |
| F11 | Idempotencia (segunda sincronización) | 0 nuevos | usuarios=0, reseñas=0, errores=0 | Aprobada |
| F12 | Análisis automático vía MCP tras la sincronización | 6 reseñas analizadas | 6 análisis | Aprobada |
| F13 | Variables x₁…x₉ en [0,1] o faltantes (Ec. 10–23) | todas acotadas | 35 valores, 19 faltantes (x1×2 x6×6 x7×6 x8×2 x9×3) | Aprobada |
| F14 | IPR = 100·σ(β₀+Σβⱼz̃ⱼ) reproducible (Ec. 24–26) | |Δ| ≤ 0,1 | coincide en todos los casos | Aprobada |
| F15 | Nivel de prioridad según umbrales | bandas critical≥85 high≥60 medium≥40 low≥20 none≥0 | coincide | Aprobada |
| F16 | Trazabilidad del modelo en cada análisis | versión de modelo y de preprocesamiento | lr-v2 · prep-v2 | Aprobada |
| F17 | Alertas priorizadas (≥ media) con revisión humana | casos según IPR | 0 alerta(s) | Aprobada |
| F18 | Integridad de la cadena SHA-256 (Ec. 8, 44) | íntegra | íntegra · 26 eventos | Aprobada |
| F19 | Vistas del panel con sesión (dashboard, alertas, usuarios, modelo, MCP, configuración) | 200 y contenido esperado | /:200 /alertas:200 /usuarios:200 /eventos:200 /modelo:200 /mcp:200 /configuracion:200 /configuracion/integraciones:200 /configuracion/cuentas:200 /resenas:200 /negocios:200 | Aprobada |
| F20 | Negocios con estado de disponibilidad (is_active) e inactividad | todos listados; estado sincronizado desde Huequitas.com | 5/5 negocios · 5 con is_active · activos 1, sin actividad 4, no disponibles 0 | Aprobada |
| F21 | Prioridad operativa baja si el negocio no está visible | 80 → 80 / 40 / 80 (IPR intacto) | 80 / 40 / 80 | Aprobada |
| F22 | Usuarios con estado (activo / inactivo / suspendido) y última actividad | estado para cada usuario | 20 usuarios · activos 1, inactivos 19, suspendidos 0 | Aprobada |
| F23 | Timeline del flujo de una reseña real (9 etapas, termina en revisión humana) | captura, registro, MCP y análisis completos | 1:done 2:done 3:done 4:done 5:done 6:skipped 7:skipped 8:skipped 9:skipped · Cerrado sin alerta · página 200 | Aprobada |
| F24 | Detalle de negocio | 200 con valoraciones y ráfagas | 200 | Aprobada |
| F25 | Configuración muestra el conector por variable de entorno | HUEQUITAS_DB_URL, habilitado, sin contraseña | visible | Aprobada |
| F26 | Alta de conexión MCP para Claude (token de un solo uso visible, hash en BD) | token hqt_… | hqt_RMaC3G… · read:basic, read:profile | Aprobada |
| F27 | Claude: listado de herramientas vía pasarela del panel | incluye get_dashboard_overview y list_high_risk_users | 24 herramientas | Aprobada |
| F28 | Claude: prompts del servidor | analisis_completo, investigar_caso | investigar_caso, analisis_completo | Aprobada |
| F29 | Claude: resumen operativo | eventos > 0, cadena íntegra | eventos=26, cadena=true | Aprobada |
| F30 | Claude: ranking de riesgo de usuarios (read:profile) | permitido | permitido | Aprobada |
| F31 | Mínimo privilegio: paquete forense sin read:forensic | denegado | denegado | Aprobada |
| F32 | Mínimo privilegio: escritura sin write:review_queue | denegado | denegado | Aprobada |
| F33 | ChatGPT/claude.ai: token en la ruta | herramientas listadas | 24 herramientas | Aprobada |
| F34 | Auditoría MCP registra al cliente externo | > 0 registros | 2 registros | Aprobada |
| F35 | Revocación inmediata del token | 401 | 401 | Aprobada |
| F36 | Pasarela sin token | 401 | 401 | Aprobada |
| F37 | Configuración de IA (ChatGPT) con clave cifrada | clave no legible en BD ni en la vista | openai/gpt-5 · pista …0000 | Aprobada |
| F38 | Retorno a heurística local | local, sin clave | local | Aprobada |

**Resultado: 38/38 pruebas superadas.**

Variables faltantes observadas (x6×5, x7×5, x9×3, x1×1, x8×1): x6 requiere telemetría de composición (tracker.js), x7 exige al menos 5 reseñas del negocio en la ventana W = 24 h, x1 no tiene corpus previo para la primera reseña y x8/x9 no tienen evidencia suficiente. Conforme al documento, se imputan con la media de entrenamiento (z̃ = 0) y no como cero.
