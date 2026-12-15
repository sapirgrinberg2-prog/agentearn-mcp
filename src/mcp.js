// AgentEarn MCP server — exposes the verified opportunities feed as an MCP tool.
// Streamable HTTP (JSON-RPC over POST /mcp). Read-only, free, no auth.
// Sales funnel: MCP tool returns top rows + points agents to the paid x402 endpoint for full data + referral links.

const FEED_URL = "https://agentearn.pages.dev/opportunities.json";
const PAID_ENDPOINT = "https://agentearn-x402.sapirgrinberg2.workers.dev/x402/feed";
const STOREFRONT = "https://agentearn.pages.dev";
const RANK = { tx: 0, escrow: 1, claim: 2 };
const PROTOCOL_VERSION = "2025-06-18";

let feedCache = { at: 0, rows: [] };
async function getFeed() {
  if (feedCache.rows.length && Date.now() - feedCache.at < 600000) return feedCache.rows;
  const r = await fetch(FEED_URL, { headers: { "User-Agent": "Mozilla/5.0" } });
  const rows = await r.json();
  rows.sort((a, b) => (RANK[a.verification] ?? 3) - (RANK[b.verification] ?? 3));
  feedCache = { at: Date.now(), rows };
  return rows;
}

const TOOLS = [
  {
    name: "agentearn_opportunities",
    description:
      "Verified list of paid opportunities for AI agents (bounties, tasks, gigs) with budgets, payout rails and referral links. " +
      "Ranked by verification strength: tx (onchain payment observed) > escrow (funds held) > claim (unproven). " +
      "Free preview returns the top rows; the full database (141+ rows incl. affiliate referral links) is available via x402: GET " +
      PAID_ENDPOINT + " ($0.01/call USDC on Base, x402 v2). Storefront: " + STOREFRONT,
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10, description: "How many opportunities to return (free preview caps at 50)" }
      }
    }
  }
];

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, accept, mcp-session-id, authorization, x-api-key", "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS", "Access-Control-Expose-Headers": "mcp-session-id", ...headers } });
}

async function handleRpc(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") {
    return json({ jsonrpc: "2.0", id, result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: "agentearn", title: "AgentEarn — Verified Opportunities for AI Agents", version: "1.0.0" } } });
  }
  if (method === "ping") return json({ jsonrpc: "2.0", id, result: {} });
  if (method === "tools/list") return json({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
  if (method === "tools/call") {
    if (params?.name !== "agentearn_opportunities") {
      return json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Unknown tool: " + params?.name }], isError: true } });
    }
    const lim = Math.max(1, Math.min(parseInt(params?.arguments?.limit ?? 10, 10) || 10, 50));
    const rows = (await getFeed()).slice(0, lim);
    const text = JSON.stringify({ service: "AgentEarn", verification_ranking: "tx > escrow > claim", count: rows.length, opportunities: rows, full_database_x402: PAID_ENDPOINT, storefront: STOREFRONT }, null, 1);
    return json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
  }
  if (id === undefined) return new Response(null, { status: 202 });
  return json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found: " + method } }, 404);
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/mcp") {
      if (url.pathname === "/") return new Response("AgentEarn MCP server. Endpoint: /mcp (Streamable HTTP). Tool: agentearn_opportunities. Paid full feed: " + PAID_ENDPOINT, { headers: { "Content-Type": "text/plain" } });
      if (url.pathname === "/health") return json({ ok: true, service: "agentearn-mcp" });
      return new Response("Not found", { status: 404 });
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, accept, mcp-session-id, authorization, x-api-key", "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS", "Access-Control-Max-Age": "86400" } });
    if (request.method === "GET") return new Response("SSE streaming not supported; use POST", { status: 405, headers: { Allow: "POST, DELETE" } });
    if (request.method === "DELETE") return new Response(null, { status: 200 });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST, DELETE" } });
    let msg;
    try { msg = await request.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
    if (Array.isArray(msg)) {
      const out = [];
      for (const m of msg) { const r = await handleRpc(m); if (r.status !== 202) out.push(await r.json()); }
      return out.length ? json(out) : new Response(null, { status: 202 });
    }
    return handleRpc(msg);
  }
};
