import type { NextConfig } from "next";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

// Raíz del monorepo: se busca hacia arriba (funciona tanto con `npm run dev -w panel` desde apps/panel
// como con `next start apps/panel` desde la raíz, que es como arranca en Railway).
function findRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (existsSync(resolve(dir, "packages", "core")) && existsSync(resolve(dir, "models"))) return dir;
    dir = resolve(dir, "..");
  }
  return resolve(process.cwd(), "../..");
}
const root = findRoot();
// Variables compartidas del monorepo (.env en la raíz; en producción no existe y se usan las de Railway)
const rootEnv = resolve(root, ".env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
process.env.HUEQUITAS_ROOT ??= root;

const isDev = process.env.NODE_ENV !== "production";

// Cabeceras de seguridad (OWASP Secure Headers)
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  transpilePackages: ["@huequitas/core", "@huequitas/analyzer"],
  serverExternalPackages: ["@modelcontextprotocol/sdk", "@anthropic-ai/sdk", "pg", "mysql2"],
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
  turbopack: {
    root: resolve(process.cwd(), "../.."),
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};

export default nextConfig;
