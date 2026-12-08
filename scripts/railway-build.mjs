/** Compilación en Railway: solo el panel necesita `next build`; el MCP se ejecuta con tsx. */
import { execSync } from "node:child_process";
const app = process.env.APP ?? process.env.RAILWAY_SERVICE_NAME;
if (app === "panel") execSync("npm run build -w panel", { stdio: "inherit" });
else console.log(`[build] ${app}: sin paso de compilación (TypeScript se ejecuta con tsx)`);
