# Reentrenamiento, calidad de evidencia, anclaje externo y mejora continua

Fecha: 2026-12-06 · Modelo resultante: **lr-v3** (`models/active.json`, `docs/resultados/modelo-lr-v3.json`)

## 1. Reentrenamiento y validación cruzada (`npm run train`)

| Esquema | Variante | AUC | F1 | ECE |
|---|---|---|---|---|
| 5 pliegues por usuario/campaña | sin restricción | 0,874 ± 0,205 | 0,617 | 0,121 |
| 5 pliegues por usuario/campaña | **monótona (βⱼ ≥ 0)** | **0,892 ± 0,203** | 0,708 | 0,090 |
| Temporal, ventana creciente (4 periodos) | sin restricción | 0,893 ± 0,123 | 0,765 | 0,130 |
| Temporal, ventana creciente (4 periodos) | **monótona** | **0,905 ± 0,121** | 0,776 | 0,117 |

- Ninguna cuenta ni campaña coordinada aparece a la vez en entrenamiento y prueba; la validación temporal solo usa el pasado para predecir el periodo siguiente.
- Métricas fuera de pliegue del modelo final: AUC 0,964 · F1 0,90 · precisión 0,947 · sensibilidad 0,857 (131 casos, 42 positivos, 73 grupos).

## 2. Coeficientes negativos y recalibración

- **x1 (similitud textual, β = −0,025)** y **x5 (frecuencia anómala, β = −0,046)**: pequeños e inestables. Su signo cambia entre pliegues (x1 sale positivo solo en el 40 % de ellos), mientras que su correlación y su AUC univariadas son positivas. Además son colineales con x8 y x3. Conclusión: es ruido muestral y no un efecto protector.
- Por eso el modelo final restringe βⱼ ≥ 0 con gradiente proyectado, y x1 y x5 quedan en 0. La variante monótona además valida mejor.
- **Calibración de Platt** sobre las predicciones fuera de pliegue (a = 0,9165, b = −0,0997): ECE 0,053 → 0,042. Se incorpora a β₀ y βⱼ, de modo que el IPR sigue siendo exactamente la Ec. 26.
- Panel: **Analítica → Validación del modelo** (`/modelo/validacion`).

## 3. Cobertura y calidad de la evidencia (IPR e IRU)

- Por IPR se muestran las señales observadas (x/9), la cobertura ponderada por |βⱼ| y el intervalo del IPR si las señales faltantes valieran 0 o 1. También se muestran sus componentes: corroboración, integridad de eventos, sesión, proveedor de IA y volumen. Todo se resume en una calificación A–D.
- Por IRU se muestran la calidad media, el intervalo del IRU y las notas. Con una sola reseña analizada la calificación no puede ser A; con sospecha de inyección queda limitada a C.
- Estas métricas no modifican el IPR ni el IRU. Se exponen en el recurso MCP `analysis_result.evidence_quality`, en la ficha del caso, en el listado de alertas y en el perfil del usuario.

## 4. Anclaje criptográfico externo (RFC 3161)

- El resumen anclado es SHA-256(cabeza de eventos, cabeza de custodia, anclaje previo). Solo ese resumen sale del sistema; ningún dato del registro se envía.
- Autoridades por defecto: DigiCert (cadena a raíz de confianza) y FreeTSA. Se anclan cada 6 h si hubo cambios (`ANCHOR_TSA_URLS`, `ANCHOR_INTERVAL_HOURS`).
- La verificación independiente comprueba: imprint, nonce, messageDigest, firma CMS con el certificado de la TSA, cadena a raíz, cabezas recalculadas y el resumen. La tabla `anchors` es de solo inserción.
- Panel: **Cadena de custodia → Anclajes externos** (anclar ahora y verificar). Cada verificación queda en la custodia.

## 5. Pruebas de autorización, aislamiento e inyección de instrucciones

`npm run test:adversarial` → **29/29** (detalle en `docs/pruebas-adversariales.md`). Hallazgos corregidos:

- Un cambio de rol no revocaba las sesiones abiertas → ahora se revocan.
- Con texto sospechoso de inyección, las señales de la IA se descartaban solo parcialmente → ahora se usan las señales locales para el IPR y se conservan las de la IA para auditoría.
- La detección ahora normaliza Unicode (NFKC, caracteres de ancho cero y letras espaciadas).

## 6. Deriva del modelo y falsos positivos

- Se mide el PSI por señal y para pᵢ frente a la distribución de entrenamiento: < 0,10 es estable, 0,10–0,25 es moderada y ≥ 0,25 es significativa. También se controla el cambio en la tasa de faltantes.
- Los falsos positivos se miden de dos formas:
  - Revisión humana: casos alertados declarados «legítimos», agrupados por nivel, señal dominante, modelo, fuente, negocio y semana.
  - Referencia controlada: 2/89 negativos con IPR ≥ 60.
- El planificador guarda una instantánea diaria (`model_monitoring`). Panel: **Analítica → Deriva y falsos positivos** (`/modelo/monitoreo`).

Resultados de las pruebas tras los cambios: unitarias 28/28 · seguridad 21/21 · funcionalidad 38/38 · moderación 25/25 · adversariales 29/29.
