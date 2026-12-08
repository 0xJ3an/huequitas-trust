# Evaluación de los controles recomendados con datos demo

Generado: 2026-12-08T01:35:20.246Z · `npx tsx --env-file=.env scripts/demo-evaluacion.ts` · **10/10**

| # | Escenario | Control | Esperado | Obtenido | Resultado |
|---|---|---|---|---|---|
| E1 | Reseña auténtica con modismos ecuatorianos | Español ecuatoriano | Polaridad positiva; muletillas sin negación; IPR bajo | 8 expresiones (de ley, buena nota, calientito, full, no ve, nomas, nano, panas); polaridad 1.00; IPR 5.3 | Cumple |
| E2 | 5★ y 1★ al mismo negocio en 40 min | Contradicciones · varias reseñas al mismo negocio | Contradicción alta; par «contradictorio» | Calificación opuesta sobre el mismo negocio (alta); par: contradictorio | Cumple |
| E3 | Mismo texto enviado dos veces en 20 s | Varias reseñas al mismo negocio | «Doble envío (error técnico)», sin contradicción | par: doble_envio; contradicciones: 0 | Cumple |
| E4 | Segunda visita 9 días después con otros platos | Varias reseñas al mismo negocio | «Experiencias diferentes» (legítimo) | par: experiencias_diferentes — Separadas 9 días, con texto distinto y mención explícita de una nueva visita; se mencionan otros platos (tigrillo, patacones). | Cumple |
| E5 | «Primera vez que vengo» tras reseñar el mismo negocio | Contradicciones | «Primera vez» en un negocio ya reseñado | Afirma que es su primera visita a Fritada La Tradición, pero la cuenta ya lo había reseñado 2 día(s) antes. | Cumple |
| E6 | Mismo texto: 5★ en un negocio y 1★ en otro | Contradicciones | Texto reutilizado con sentido opuesto | El mismo texto (similitud 1.00) se usa con 5★ en Café de La Ronda y 1★ en Helados de Paila Rosalía: la opinión no describe una experiencia concreta. | Cumple |
| E7 | Reseña llegada por el conector de la base (sin rastreador) | Cobertura de telemetría | «Visita al perfil» = sin datos (no anomalía) | origen huequitas-db; cobertura minima (45 %); visita: sin_datos | Cumple |
| E8 | Rastreador activo, publica sin visitar el perfil y pega el texto | Cobertura de telemetría · replay | «Visita al perfil» = anomalía; marcada en el grafo | origen simulator; visita: anomalia; replay: nodo «Visita al perfil · no ocurrió» | Cumple |
| E9 | Dos cuentas copian después el texto de una reseña | Reevaluación retrospectiva · versionado | Nueva versión con IPR′ > IPR original; v1 intacta; cadena íntegra | v1 38.8 (modelo_inicial) → v3 72.0; 3 versiones; cadena íntegra | Cumple |
| E10 | Reseña con IPR bajo y reporte externo del negocio | Escalamiento independiente del IPR | Caso abierto «alta» sin cambiar el IPR | CASE-4BE8E54881: escalado high; IPR del modelo 7.6 (sin cambios) | Cumple |

> Datos sintéticos del entorno controlado (sin datos personales reales). Las reseñas pasan por el mismo camino que la
> plataforma: rastreador o conector → registro encadenado → servidor MCP → servicio analítico → reevaluación.
