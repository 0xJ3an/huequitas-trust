/**
 * Servicio analítico (Fases 4–6). Se conecta al servidor MCP como cliente autenticado:
 * NO tiene acceso directo a la base transaccional para leer — toda la información de
 * entrada llega por los recursos MCP auditados. Solo persiste su propio resultado versionado.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  activeModel, activeThresholds, buildFeatures, persistAnalysis, predict, PREPROCESSING_VERSION,
  type AnalysisRecord, type BusinessReviewWindow, type RelationshipSignal, type ReviewContext, type SessionTimeline, type SimilaritySummary, type UserActivitySummary,
} from "@huequitas/core";
import { assessText, AI_MODEL } from "./ai.ts";

export { AI_MODEL };

export interface AnalyzerOptions { url?: string; token?: string; component?: string }

export class McpGateway {
  private client = new Client({ name: "huequitas-analyzer", version: "1.0.0" });
  readonly requestIds: string[] = [];
  private constructor() {}

  static async connect(opts: AnalyzerOptions = {}) {
    const g = new McpGateway();
    const url = new URL(opts.url ?? process.env.MCP_URL ?? "http://127.0.0.1:3333/mcp");
    const token = opts.token ?? process.env.MCP_TOKEN_ANALYZER;
    if (!token) throw new Error("MCP_TOKEN_ANALYZER no configurado");
    const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
    await g.client.connect(transport);
    return g;
  }

  async call<T>(name: string, args: Record<string, unknown>, attempt = 0): Promise<T | null> {
    const r = await this.client.callTool({ name, arguments: args });
    const id = (r._meta as { mcp_request_id?: string } | undefined)?.mcp_request_id;
    if (id) this.requestIds.push(id);
    const text = (r.content as { type: string; text?: string }[])[0]?.text ?? "";
    if (r.isError) {
      if (/no encontrado/i.test(text)) return null;
      // Respeta el límite de tasa del servidor MCP con espera exponencial (no lo evade)
      if (/Límite de consultas/i.test(text) && attempt < 6) {
        await new Promise((res) => setTimeout(res, 500 * 2 ** attempt));
        return this.call<T>(name, args, attempt + 1);
      }
      throw new Error(`${name}: ${text}`);
    }
    return JSON.parse(text) as T;
  }

  drainIds(): string[] {
    return this.requestIds.splice(0, this.requestIds.length);
  }

  close() { return this.client.close(); }
}

export interface AnalyzeOutcome { review_id: string; ok: boolean; record?: AnalysisRecord; error?: string }

export async function analyzeReview(gw: McpGateway, reviewId: string): Promise<AnalyzeOutcome> {
  try {
    gw.drainIds();
    const review = await gw.call<ReviewContext>("get_review_context", { review_id: reviewId });
    if (!review) return { review_id: reviewId, ok: false, error: "reseña no encontrada" };
    const [user, session, business, similarity, relationship] = await Promise.all([
      gw.call<UserActivitySummary>("get_user_activity_summary", { user_hash: review.user_hash, reference_time: review.created_at }),
      review.session_id ? gw.call<SessionTimeline>("get_session_timeline", { session_id: review.session_id, limit: 300 }) : Promise.resolve(null),
      gw.call<BusinessReviewWindow>("get_business_review_window", { business_hash: review.business_id_hash, center: review.created_at, hours: 48, focus_user: review.user_hash }),
      gw.call<SimilaritySummary>("get_similarity_summary", { review_id: reviewId }),
      gw.call<RelationshipSignal>("get_account_relationship_signal", { user_hash: review.user_hash, cutoff: review.created_at }),
    ]);
    if (!user || !business || !similarity) return { review_id: reviewId, ok: false, error: "recursos incompletos" };

    const { signals, ai } = await assessText(review);
    const features = buildFeatures({ review, user, session, business, similarity, relationship }, signals);
    const model = await activeModel();
    const thr = await activeThresholds();
    const prediction = predict(model, features.vector, thr);

    const record = await persistAnalysis({
      review_id: reviewId, review_version: review.version, user_hash: review.user_hash, business_hash: review.business_id_hash,
      session_id: review.session_id, review_created_at: review.created_at, features, text: signals, ai, prediction,
      model_version: model.model_version, preprocessing_version: PREPROCESSING_VERSION, threshold_version: thr.threshold_version,
      mcp_requests: gw.drainIds(), requesting_component: "servicio-analitico",
    });
    return { review_id: reviewId, ok: true, record };
  } catch (e) {
    return { review_id: reviewId, ok: false, error: (e as Error).message };
  }
}

/** Analiza todas las reseñas pendientes (nuevas o editadas) obtenidas vía MCP. */
export async function analyzePending(opts: AnalyzerOptions & { limit?: number; mode?: "pending" | "all"; onProgress?: (o: AnalyzeOutcome, i: number, n: number) => void } = {}) {
  const gw = await McpGateway.connect(opts);
  try {
    const pending = (await gw.call<{ review_id: string }[]>("list_pending_reviews", { limit: opts.limit ?? 500, mode: opts.mode ?? "pending" })) ?? [];
    gw.drainIds();
    const results: AnalyzeOutcome[] = [];
    for (let i = 0; i < pending.length; i++) {
      const o = await analyzeReview(gw, pending[i].review_id);
      results.push(o);
      opts.onProgress?.(o, i + 1, pending.length);
    }
    return results;
  } finally {
    await gw.close();
  }
}
export { investigateCase, type InvestigationOutcome, type TraceStep } from "./investigator.ts";
