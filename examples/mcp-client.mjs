// Tiny MCP client over HTTP (JSON-RPC), no dependencies. Works with sim-hours-local.
import { readFileSync, existsSync } from "node:fs";

// Connection settings: the environment first (scripts/bench.mjs sets them), then ../.env.local.
export function loadEnv() {
  const file = new URL("../.env.local", import.meta.url);
  const fromFile = existsSync(file) ? Object.fromEntries(readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) : {};
  const keys = ["SIMHOURS_RELAY_KEY", "SIMHOURS_RELAY_MCP_URL", "SIMHOURS_TOOLS_MCP_URL", "SIMHOURS_MCP_URL", "SIMHOURS_CLIENT"];
  return Object.fromEntries(keys.map((k) => [k, process.env[k] ?? fromFile[k]]));
}

export class McpClient {
  constructor(url, key) { this.url = url; this.key = key; this.id = 0; this.sid = null; }
  async rpc(method, params) {
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${this.key}` };
    if (this.sid) headers["mcp-session-id"] = this.sid;
    const res = await fetch(this.url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params }) });
    if (res.headers.get("mcp-session-id")) this.sid = res.headers.get("mcp-session-id");
    if (res.status === 401) throw new Error("401: wrong relay key");
    const body = await res.json();
    if (body.error) throw new Error(body.error.message);
    return body.result;
  }
  async init() { await this.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "example-harness", version: "0.1" } }); return this; }
  async call(name, args = {}) {
    const r = await this.rpc("tools/call", { name, arguments: args });
    const v = r.structuredContent ?? JSON.parse(r.content?.[0]?.text ?? "null");
    if (r.isError) throw Object.assign(new Error(v?.error ?? "tool error"), { result: v });
    return v;
  }
}

// The relay loop from the Sim Hours endpoint page: next -> ack -> handle -> reply.
export async function relayLoop(relay, handle, { log = () => {} } = {}) {
  for (;;) {
    let r;
    try { r = await relay.call("endpoint_inbox_next", { wait_s: 20 }); }
    catch (e) { log(`inbox error: ${e.message}`); await new Promise((s) => setTimeout(s, 1000)); continue; }
    const m = r?.item; if (!m) continue; // {item:{message_id, kind, tool, args, sent_at, deadline_ms}}
    await relay.call("endpoint_inbox_ack", { message_id: m.message_id });
    let output;
    try { output = m.kind === "webhook" ? {} : await handle(m); } catch (e) { output = { error: e.message }; }
    await relay.call("endpoint_reply", { message_id: m.message_id, output });
  }
}
