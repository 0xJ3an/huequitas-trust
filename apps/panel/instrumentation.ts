/** Arranque del servidor Next.js: programa la sincronización periódica con Huequitas.com. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startScheduler } = await import("./lib/jobs");
  startScheduler();
}
