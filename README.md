# Huequitas Trust

**Repositorio:** https://github.com/0xJ3an/huequitas-trust

Implementación de la tesis **"Implementación de una metodología de ciberseguridad asistida por inteligencia artificial para la detección de reseñas fraudulentas y la trazabilidad forense de interacciones de usuarios en plataformas web: caso de estudio en Huequitas.com"** (UDLA, Ingeniería de Ciberseguridad).

El proyecto incluye un **servidor MCP** de solo lectura, un **servicio analítico** (IA vía API + modelo logístico interpretable), un **rastreador** de eventos, un **registro forense encadenado con SHA‑256** y un **panel de monitorización** en Next.js + Tailwind.

```
 Huequitas.com (demo)            Repositorio de eventos                     Servicio analítico
 ┌──────────────────┐  /api/collect  ┌─────────────────────────┐   MCP (HTTP,  ┌────────────────────────────┐
 │ tracker.js       │──────────────▶│ validación · HMAC        │◀── Bearer + ──│ cliente MCP (read:basic)   │
 │ login, búsqueda, │                │ seudónimos · cadena      │   alcances)   │ señales x₁…x₉ (NLP / IA)   │
 │ perfiles, reseñas│                │ SHA-256 append-only      │               │ Claude API (PII redactada) │
 └──────────────────┘                │ bóveda AES-256-GCM       │               │ regresión logística → pᵢ,  │
                                     └───────────┬─────────────┘               │ IPR, nivel, evidencia      │
                                                 │                              └─────────────┬──────────────┘
                                     ┌───────────▼──────────────────────────────────────────▼──────────────┐
                                     │ Servidor MCP: 7 recursos (Tabla 15) + 12 herramientas solo lectura,  │
                                     │ auditoría de cada consulta (Tabla 17), rate limit, validación zod     │
                                     └───────────┬──────────────────────────────────────────────────────────┘
                                                 │
                                     ┌───────────▼─────────────┐
                                     │ Panel (Next.js 16)      │  alertas · perfil conductual e IRU · eventos en vivo
                                     │ revisión humana         │  auditoría MCP · modelo · custodia · informes
                                     └─────────────────────────┘
```

## Capacidades forenses

- **Replay forense** (`/replay`): reconstrucción determinista, paso a paso y con tiempos reales, de cada sesión: pantalla vista, texto tecleado o pegado y anomalías por paso.
- **Replicación del patrón**: huella conductual (secuencia, ritmo, composición y texto) y búsqueda de cuentas que la replican, un indicio de guion o de coordinación.
- **Grafo de vínculos** (`/grafo`): cuentas, dispositivos y redes compartidos, negocios y textos casi idénticos.
- **Agente de IA investigador vía MCP**: usa las herramientas del servidor y envía un dictamen con evidencia citada por `seq`. El servidor lo valida con las reglas **R1–R10** y, si las cumple, lo pone en la **cola de revisión manual** (`/investigaciones`). Es la única operación con efectos y no modifica la plataforma.

```bash
npm run investigate -- --n=5
```

## Stack

| Capa | Tecnología | Motivo |
|---|---|---|
| Servidor MCP | `@modelcontextprotocol/sdk` (TypeScript), Streamable HTTP + stdio | Estándar abierto, SDK oficial, sin estado |
| Servicio analítico | TypeScript, `@anthropic-ai/sdk` (salida estructurada) | Un solo lenguaje en todo el monorepo |
| Modelo | Regresión logística propia (descenso de gradiente, L2, semilla fija) | Interpretable, reproducible, sin dependencias |
| Datos | SQLite (`node:sqlite`, WAL) + bóveda separada | Cero infraestructura, apto para entorno controlado |
| Panel | Next.js 16 (App Router), Tailwind CSS 4, Recharts, lucide | Responsive, tema claro/oscuro |
| Pruebas | `node:test`, pruebas de seguridad del MCP | Reproducibles con un comando |

## Requisitos

- Node.js ≥ 24 (usa `node:sqlite`).
- Opcional: `ANTHROPIC_API_KEY` para activar Claude. Sin clave se usa la heurística NLP local, y el proveedor usado queda registrado en cada análisis.

## Puesta en marcha

```bash
npm install
```

Copiar `.env.example` a `.env` y generar los secretos (o usar el `.env` incluido para el entorno local):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Generar el entorno controlado (escenarios de la Tabla 20, análisis vía MCP, entrenamiento de lr‑v1, re‑evaluación y acciones posteriores a la alerta):

```bash
npm run pipeline
```

Levantar el servidor MCP y el panel:

```bash
npm run dev
```

- Panel: http://localhost:3000 (credenciales en `PANEL_USERS` del `.env`)
- Plataforma demo con rastreador: http://localhost:3000/demo
- Servidor MCP: http://127.0.0.1:3333/mcp · salud: http://127.0.0.1:3333/health

Pruebas:

```bash
npm test
```

```bash
npm run test:security
```

## Conectar un asistente de IA por MCP (Claude Desktop / Claude Code)

```json
{
  "mcpServers": {
    "huequitas-trust": {
      "command": "npx",
      "args": ["tsx", "--env-file=.env", "apps/mcp-server/src/stdio.ts"],
      "cwd": "C:/ruta/al/proyecto",
      "env": { "MCP_STDIO_COMPONENT": "asistente-ia", "MCP_STDIO_SCOPES": "read:basic,read:profile" }
    }
  }
}
```

El prompt `investigar_caso` guía al asistente para revisar un caso sin emitir sanciones.

## Estructura

```
packages/core       núcleo: eventos, cripto, recursos MCP, señales, modelo, perfiles/IRU, informes, simulador
packages/analyzer   servicio analítico: cliente MCP + IA (Claude) + persistencia del resultado
apps/mcp-server     servidor MCP (HTTP y stdio)
apps/panel          panel Next.js + plataforma demo + tracker.js
scripts/            pipeline, entrenamiento, pruebas de seguridad, render de evidencias
docs/               guía de capturas para la tesis, capturas y resultados
```

## Principios (de la tesis)

- La IA **no** decide ni sanciona: extrae señales; el **IPR** prioriza y la decisión es **humana y documentada**.
- Acceso de la IA **solo por MCP**, de **solo lectura** y con **mínimo privilegio**.
- **Seudonimización** HMAC‑SHA256, **minimización** de PII (LOPDP) y bóveda cifrada separada.
- **Trazabilidad**: eventos encadenados, raíz de Merkle por caso, cadena de custodia e informes sellados con hash.
- **Reproducibilidad**: `preprocessing_version`, `model_version` y `threshold_version` en cada resultado.

Ver [docs/GUIA-CAPTURAS-TESIS.md](docs/GUIA-CAPTURAS-TESIS.md).
