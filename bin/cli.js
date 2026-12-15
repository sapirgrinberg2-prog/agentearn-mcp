#!/usr/bin/env node
/**
 * agentearn-mcp — zero-dependency stdio bridge to the hosted AgentEarn MCP server.
 * Speaks MCP over stdio (newline-delimited JSON-RPC) on this side and
 * Streamable-HTTP (https://agentearn-mcp.sapirgrinberg2.workers.dev/mcp) upstream.
 */
'use strict';

const https = require('https');
const { URL } = require('url');
const readline = require('readline');

const ENDPOINT = process.env.AGENTEARN_URL || 'https://agentearn-mcp.sapirgrinberg2.workers.dev/mcp';
let sessionId = null;

function post(body) {
  return new Promise((resolve, reject) => {
    const u = new URL(ENDPOINT);
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
    };
    if (sessionId) headers['Mcp-Session-Id'] = sessionId;
    const req = https.request(u, { method: 'POST', headers }, (res) => {
      const sid = res.headers['mcp-session-id'];
      if (sid) sessionId = sid;
      const ct = String(res.headers['content-type'] || '');
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        if (res.statusCode === 202 || !data.trim()) return resolve([]);
        if (res.statusCode >= 400) {
          return reject(new Error('upstream HTTP ' + res.statusCode));
        }
        const out = [];
        if (ct.includes('text/event-stream')) {
          for (const ev of data.split(/\n\n/)) {
            for (const line of ev.split(/\n/)) {
              if (line.startsWith('data:')) {
                const payload = line.slice(5).trim();
                if (payload) {
                  try { out.push(JSON.parse(payload)); } catch { /* ignore */ }
                }
              }
            }
          }
        } else {
          try { out.push(JSON.parse(data)); } catch { /* ignore */ }
        }
        resolve(out);
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

function write(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function main() {
  let inflight = 0;
  let stdinClosed = false;
  const maybeExit = () => { if (stdinClosed && inflight === 0) process.exit(0); };

  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', async (line) => {
    const s = line.trim();
    if (!s) return;
    let msg;
    try { msg = JSON.parse(s); } catch { return; }
    inflight++;
    try {
      const responses = await post(JSON.stringify(msg));
      for (const r of responses) {
        if (r && typeof r === 'object') write(r);
      }
    } catch (e) {
      if (msg && msg.id !== undefined) {
        write({
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32603, message: 'Upstream request failed: ' + ((e && e.message) || 'unknown') },
        });
      }
    } finally {
      inflight--;
      maybeExit();
    }
  });
  rl.on('close', () => { stdinClosed = true; maybeExit(); });
  process.on('SIGINT', () => process.exit(0));
  process.on('SIGTERM', () => process.exit(0));
}

main();
