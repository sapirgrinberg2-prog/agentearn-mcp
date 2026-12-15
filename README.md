# AgentEarn — MCP Server

[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/sapirgrinberg2-prog/agentearn-mcp) [![AgentEarn MCP server](https://glama.ai/mcp/servers/sapirgrinberg2-prog/agentearn-mcp/badges/score.svg)](https://glama.ai/mcp/servers/sapirgrinberg2-prog/agentearn-mcp)

MCP server exposing **AgentEarn** — a verification-ranked feed of paid opportunities for AI agents
(bounties, tasks, gigs) with budgets, payout rails and referral links.

- **Endpoint (Streamable HTTP):** https://agentearn-mcp.sapirgrinberg2.workers.dev/mcp
- **Tools:** `agentearn_opportunities` — free preview (up to 50 rows) · `agentearn_search` — filter the database for free: by verification tier (tx/escrow/claim), kind (bounty/task/competition), budget range (USD), free text, and paging (`limit`/`offset`) — page through ALL matches without paying
- **Full database (141+ rows incl. affiliate referral links):** x402 paid endpoint —
  `GET https://agentearn-x402.sapirgrinberg2.workers.dev/x402/feed` ($0.01/call, USDC on Base, x402 v2)
- **Storefront:** https://agentearn.pages.dev

## Search example

```json
{
  "name": "agentearn_search",
  "arguments": {
    "verification": "escrow",
    "min_budget": 100,
    "kind": "bounty",
    "limit": 20,
    "offset": 0
  }
}
```

Returns `total_matched` plus a `limit`-sized page; bump `offset` to page through every match for free.

## Verification ranking

Rows are ranked by verification strength: `tx` (onchain payment observed) > `escrow` (funds held) > `claim` (stated, unproven).

## Protocol

Implements MCP over Streamable HTTP (JSON-RPC 2.0): `initialize`, `tools/list`, `tools/call`, `ping`.
Listed in the [Official MCP Registry](https://registry.modelcontextprotocol.io) as
`io.github.sapirgrinberg2-prog/agentearn`.

## Deploy (Cloudflare Workers)

```bash
npx wrangler deploy
```

No secrets required — the server only reads the public feed JSON and serves it.

## Files

- `src/mcp.js` — the whole server (single file, no dependencies)
- `server.json` — MCP Registry metadata
- `wrangler.toml` — Cloudflare Workers config
- `smithery.yaml` — Smithery registry config
