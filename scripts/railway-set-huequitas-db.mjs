/**
 * Carga HUEQUITAS_DB_URL en el servicio "panel" de Railway a partir del .env de la aplicación Laravel
 * (DB_HOST, DB_PORT, DB_DATABASE, DB_USERNAME, DB_PASSWORD). La contraseña nunca se imprime.
 *
 *   node scripts/railway-set-huequitas-db.mjs "C:\Users\...\HuequiFull\.env" [--service=panel] [--ssl=no-verify]
 *
 * Requiere la CLI de Railway con sesión iniciada y el directorio vinculado al proyecto.
 * Tras el redepliegue, el panel registra el conector con el mapeo Laravel y sincroniza solo (cada 15 min).
 */
import { readFileSync, existsSync } from "node:fs";
import { execSync, spawnSync } from "node:child_process";
import { join } from "node:path";

const envPath = process.argv[2];
const opt = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=") ?? d;
if (!envPath || !existsSync(envPath)) {
  console.error("Uso: node scripts/railway-set-huequitas-db.mjs <ruta al .env de Laravel> [--service=panel] [--ssl=no-verify]");
  process.exit(1);
}
const env = Object.fromEntries(readFileSync(envPath, "utf8").split(/\r?\n/)
  .filter((l) => /^DB_[A-Z_]+=/.test(l))
  .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1")]; }));
for (const k of ["DB_CONNECTION", "DB_HOST", "DB_DATABASE", "DB_USERNAME", "DB_PASSWORD"]) {
  if (!env[k]) { console.error(`Falta ${k} en ${envPath}`); process.exit(1); }
}
if (!/^(mysql|mariadb|pgsql)$/.test(env.DB_CONNECTION)) { console.error(`Motor no soportado: ${env.DB_CONNECTION}`); process.exit(1); }
if (/^(127\.|localhost)/.test(env.DB_HOST)) { console.error("DB_HOST es local: Railway no podrá alcanzarlo. Use el host público o privado de la BD."); process.exit(1); }
const scheme = env.DB_CONNECTION === "pgsql" ? "postgresql" : "mysql";
const port = env.DB_PORT || (scheme === "mysql" ? "3306" : "5432");
const url = `${scheme}://${encodeURIComponent(env.DB_USERNAME)}:${encodeURIComponent(env.DB_PASSWORD)}@${env.DB_HOST}:${port}/${env.DB_DATABASE}`;

// Se invoca el binario nativo (sin shell) para que la contraseña no pase por cmd.exe ni quede en el historial.
let bin = "railway";
try {
  const root = execSync("npm root -g", { encoding: "utf8" }).trim();
  const exe = join(root, "@railway", "cli", "bin", process.platform === "win32" ? "railway.exe" : "railway");
  if (existsSync(exe)) bin = exe;
} catch { /* se usa el PATH */ }

const service = opt("service", "panel");
const vars = [`HUEQUITAS_DB_URL=${url}`, `HUEQUITAS_DB_SSL=${opt("ssl", "no-verify")}`, "HUEQUITAS_DB_AUTOSYNC=1"];
const r = spawnSync(bin, ["variables", "--service", service, ...vars.flatMap((v) => ["--set", v])], { stdio: ["ignore", "ignore", "pipe"], encoding: "utf8" });
if (r.status !== 0) {
  console.error("Railway rechazó la operación:", String(r.stderr ?? r.error ?? "").replace(/:\/\/[^@\s]+@/g, "://***@").slice(0, 400));
  process.exit(1);
}
console.log(`✓ HUEQUITAS_DB_URL configurada en "${service}" → ${scheme}://${env.DB_USERNAME}:****@${env.DB_HOST}:${port}/${env.DB_DATABASE}`);
console.log("  Railway redepliega el servicio; el conector se registrará con el mapeo Huequitas.com y sincronizará automáticamente.");
