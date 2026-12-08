import { bearer, forwardMcp, methodNotAllowed } from "@/lib/mcp-gateway";

export const dynamic = "force-dynamic";

/** Endpoint MCP público (Streamable HTTP) con token Bearer: Claude Code, Claude Desktop, SDKs. */
export async function POST(req: Request) { return forwardMcp(req, bearer(req)); }
export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
