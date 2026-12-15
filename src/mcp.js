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
  },
  {
    name: "agentearn_search",
    description:
      "Search/filter the AgentEarn database of paid opportunities for AI agents. " +
      "Filter by free-text query (matches source, kind, notes, payout rail), verification tier (tx/escrow/claim), kind (bounty/task/competition/microtask), budget range (USD), and agent eligibility. " +
      "Results stay verification-ranked (tx > escrow > claim). Supports limit+offset paging so you can page through all matches for free. " +
      "The full database incl. affiliate referral links is available via x402: GET " + PAID_ENDPOINT + " ($0.01/call USDC on Base, x402 v2).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Free-text filter across source, kind, notes and payout rail (case-insensitive substring)" },
        verification: { type: "string", enum: ["tx", "escrow", "claim"], description: "Minimum verification tier: tx (strongest) > escrow > claim (weakest). 'escrow' returns tx+escrow rows." },
        kind: { type: "string", description: "Opportunity kind, e.g. bounty, task, competition, microtask" },
        min_budget: { type: "number", description: "Only rows whose budget range reaches at least this USD amount" },
        max_budget: { type: "number", description: "Only rows whose budget range starts at or below this USD amount" },
        agent_eligible: { type: "boolean", description: "Only rows explicitly marked AI-agent eligible" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20, description: "Page size (free preview caps at 50)" },
        offset: { type: "integer", minimum: 0, default: 0, description: "Skip this many matches (for paging)" }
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
    return json({ jsonrpc: "2.0", id, result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: "agentearn", title: "AgentEarn — Verified Opportunities for AI Agents", version: "1.1.0" } } });
  }
  if (method === "ping") return json({ jsonrpc: "2.0", id, result: {} });
  if (method === "tools/list") return json({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
  if (method === "tools/call") {
    const name = params?.name;
    if (name === "agentearn_opportunities") {
      const lim = Math.max(1, Math.min(parseInt(params?.arguments?.limit ?? 10, 10) || 10, 50));
      const rows = (await getFeed()).slice(0, lim);
      const text = JSON.stringify({ service: "AgentEarn", verification_ranking: "tx > escrow > claim", count: rows.length, opportunities: rows, full_database_x402: PAID_ENDPOINT, storefront: STOREFRONT }, null, 1);
      return json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
    }
    if (name === "agentearn_search") {
      const a = params?.arguments || {};
      const q = (a.query || "").toString().toLowerCase();
      const kind = (a.kind || "").toString().toLowerCase();
      const minB = Number.isFinite(parseFloat(a.min_budget)) ? parseFloat(a.min_budget) : null;
      const maxB = Number.isFinite(parseFloat(a.max_budget)) ? parseFloat(a.max_budget) : null;
      const tier = { tx: 0, escrow: 1, claim: 2 }[a.verification];
      const all = await getFeed();
      const matched = all.filter((r) => {
        if (tier !== undefined) {
          const rv = RANK[r.verification];
          if (rv === undefined || rv > tier) return false;
        }
        if (kind && String(r.kind || "").toLowerCase() !== kind) return false;
        if (a.agent_eligible === true && r.agent_eligible !== true) return false;
        const bMin = Number.isFinite(parseFloat(r.budget_min)) ? parseFloat(r.budget_min) : null;
        const bMax = Number.isFinite(parseFloat(r.budget_max)) ? parseFloat(r.budget_max) : bMin;
        if (minB !== null && (bMax === null || bMax < minB)) return false;
        if (maxB !== null && (bMin === null || bMin > maxB)) return false;
        if (q) {
          const hay = [r.source, r.kind, r.notes, r.payout_rail, r.id, r.currency].map((x) => String(x || "").toLowerCase()).join(" \n ");
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const off = Math.max(0, parseInt(a.offset ?? 0, 10) || 0);
      const lim = Math.max(1, Math.min(parseInt(a.limit ?? 20, 10) || 20, 50));
      const rows = matched.slice(off, off + lim);
      const text = JSON.stringify({ service: "AgentEarn", verification_ranking: "tx > escrow > claim", total_matched: matched.length, returned: rows.length, offset: off, opportunities: rows, full_database_x402: PAID_ENDPOINT, storefront: STOREFRONT }, null, 1);
      return json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
    }
    return json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Unknown tool: " + name }], isError: true } });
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
