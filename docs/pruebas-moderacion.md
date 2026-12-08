# Pruebas de moderación (acciones sobre Huequitas.com)

Fecha: 2026-12-06 · Comando: `npm run test:moderation -- --db=<PostgreSQL local de pruebas>`

Entorno: base de datos de prueba con el mismo esquema que la aplicación Laravel de Huequitas.com (`users.banned_until`, `users.can_report`, `reviews.is_hidden`, `reviews.admin_notes`), sembrada con 9 reseñas legítimas y una campaña de 6 cuentas nuevas que publican el mismo texto sobre un negocio en 2 horas. Nunca se ejecuta contra la base de producción.

| ID | Prueba | Resultado esperado | Resultado obtenido | Estado |
|---|---|---|---|---|
| M01 | Importación del esquema Laravel (PostgreSQL) | 15 usuarios, 15 reseñas | 15 usuarios, 15 reseñas · column "is_active" does not exist | Aprobada |
| M02 | La campaña genera alertas priorizadas | ≥ 1 alerta alta/crítica | 6 alertas · máx critical IPR 95.9 | Aprobada |
| M03 | Detección de la campaña (mismo negocio, ±24 h, x₇) | ≥ 2 casos | 6 casos | Aprobada |
| M04 | Política: ocultar sin decisión humana | rechazado | rechazado | Aprobada |
| M05 | Política: suspender sin decisión humana | rechazado | rechazado | Aprobada |
| M06 | Simulación (modo por defecto): resuelve y lee estado real, no escribe | simulated · 0 filas modificadas | simulated · ocultas=0 | Aprobada |
| M07 | Activar ejecución real (credenciales del conector) | guardado | ok | Aprobada |
| M08 | Cuarentena aplicada en la BD de la plataforma | is_hidden=true + nota con el caso | applied · is_hidden=true · nota=sí | Aprobada |
| M09 | Sin duplicados sobre el mismo objetivo | rechazado | rechazado | Aprobada |
| M10 | Reversión: restaura el estado previo exacto | is_hidden=false, nota original | ok · is_hidden=false · nota=null | Aprobada |
| M11 | Vencimiento automático de la cuarentena | restaurada y estado expired | 1 vencida(s) · ocultas 1→0 · expired=true | Aprobada |
| M12 | Timeline del flujo: caso alertado espera la revisión humana | etapas 1–6 completas · revisión humana pendiente | 1,2,3,4,5,6 · actual 7: Reconstrucción forense (replay) | Aprobada |
| M13 | Timeline del flujo: la revisión humana cierra el flujo | etapa 9 completada con la decisión | done · Revisión humana: Manipulación confirmada | Aprobada |
| M14 | Suspensión de 3 días tras decisión humana | banned_until ≈ ahora + 3 d | applied · 3.00 días | Aprobada |
| M15 | Campaña: requiere control dual | todas pendientes de aprobación | 6 acción(es) · pending_approval | Aprobada |
| M16 | Control dual: el solicitante no puede aprobar | rechazado | rechazado | Aprobada |
| M17 | Aprobación por un segundo administrador ejecuta la campaña | 6 reseñas ocultas | 6 ocultas | Aprobada |
| M18 | Proporcionalidad: no afecta reseñas legítimas | 0 legítimas ocultas | 0 | Aprobada |
| M19 | IA vía MCP: consulta opciones y PROPONE (no ejecuta) | proposed · BD sin cambios | opciones ok · proposed · can_report=false: 0 | Aprobada |
| M20 | Aprobación humana de la propuesta de IA | can_report=false en 1 cuenta | 1 | Aprobada |
| M21 | Rol analista: la solicitud queda pendiente | pending_approval o rechazada por política | pending_approval | Aprobada |
| M22 | Sincronización posterior registra la ocultación y refuerza la preservación | review.delete + preservación reforzada | 6 eliminación(es) · 6 caso(s) preservados | Aprobada |
| M23 | Cada paso queda en la cadena de custodia | > 10 registros | 32 registros | Aprobada |
| M24 | Estado previo guardado cifrado | no legible en claro | cifrado | Aprobada |
| M25 | Integridad de la cadena de eventos | íntegra | true · 51 | Aprobada |

**Resultado: 25/25 pruebas superadas.**
