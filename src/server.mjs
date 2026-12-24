// HTTP server: MCP (JSON-RPC over HTTP), a plain REST mirror of the tools, and the relay inbox.
// Relay tool names and the bearer-key scheme come from the Sim Hours endpoint page [user];
// their exact argument and result shapes are [inferred].
import http from "node:http";
import { randomUUID } from "node:crypto";
import { listClients, describeClient } from "./clients/index.mjs";

export const RELAY_DEFS = {
  endpoint_inbox_next: { description: "Long-poll for the next message for your endpoint (submit_order, deliver, describe). Returns {message:null} if none arrived within wait_s.", inputSchema: { type: "object", properties: { wait_s: { type: "number" } } } },
  endpoint_inbox_ack: { description: "Acknowledge a message you took from the inbox, so it is not handed out again.", inputSchema: { type: "object", properties: { message_id: { type: "string" } }, required: ["message_id"] } },
  endpoint_reply: { description: "Send the JSON result for a message. Pass it as output (an object or a JSON string).", inputSchema: { type: "object", properties: { message_id: { type: "string" }, output: {}, result: {}, error: { type: "string" } }, required: ["message_id"] } },
};

export const ID_KEYS = ["message_id", "messageId", "id", "msg_id", "call_id", "callId", "delivery_id", "inbox_id"];
export const OUT_KEYS = ["output", "result", "json", "response", "body", "data", "payload", "reply", "answer", "content"];
export const pickId = (a = {}) => { for (const k of ID_KEYS) if (a[k] !== undefined && a[k] !== null && a[k] !== "") return [k, String(a[k])]; const m = a.message; if (m && typeof m === "object") return pickId(m); return [null, null]; };

export class Inbox {
  constructor(opts, onReply, log = () => {}) { this.opts = opts; this.queue = []; this.inflight = new Map(); this.waiters = []; this.onReply = onReply; this.lastPoll = 0; this.log = log; this.known = new Map(); }
  push(msg) {
    msg.attempts = (msg.attempts ?? 0) + 1;
    this.known.set(msg.message_id, msg);
    const w = this.waiters.shift();
    if (w) w.give(msg); else this.queue.push(msg);
  }
  _hand(msg) {
    msg.handed_at = Date.now();
    this.inflight.set(msg.message_id, msg);
    this.log(`→ handed to worker: ${msg.kind === "webhook" ? `webhook ${msg.type}` : `${msg.kind} ${msg.tool}`} ${msg.message_id}${msg.attempts > 1 ? ` (attempt ${msg.attempts})` : ""}`);
    clearTimeout(msg._ackTimer);
    msg._ackTimer = setTimeout(() => {
      if (this.inflight.get(msg.message_id) === msg && !msg.acked && !msg.answered) {
        this.inflight.delete(msg.message_id);
        this.log(`! no ack or reply for ${msg.tool} ${msg.message_id} within ${this.opts.ack_timeout_ms / 1000}s; handing it out again`);
        this.push(msg);
      }
    }, this.opts.ack_timeout_ms);
  }
  // A message handed to a poll whose HTTP connection had already closed goes back on the queue.
  requeue(msg) { this.inflight.delete(msg.message_id); clearTimeout(msg._ackTimer); msg.attempts--; this.log(`! poll connection closed before ${msg.message_id} could be sent; queued again`); this.queue.unshift(msg); }
  async next(wait_s = 20, signal) {
    this.lastPoll = Date.now();
    const m = this.queue.shift();
    if (m) { this._hand(m); return m; }
    return await new Promise((resolve) => {
      const w = { give: (msg) => { clearTimeout(t); signal?.removeEventListener?.("abort", ab); this._hand(msg); resolve(msg); } };
      const drop = () => { const i = this.waiters.indexOf(w); if (i >= 0) this.waiters.splice(i, 1); };
      const t = setTimeout(() => { drop(); resolve(null); }, Math.min(Math.max(0, Number(wait_s) || 0), 20) * 1000);
      const ab = () => { clearTimeout(t); drop(); resolve(null); };
      signal?.addEventListener?.("abort", ab, { once: true });
      this.waiters.push(w);
    });
  }
  reset() { for (const m of this.inflight.values()) clearTimeout(m._ackTimer); this.queue = []; this.inflight.clear(); }
  get waiting() { return this.waiters.length; }
  ack(args) {
    const [key, id] = pickId(args);
    const m = id && (this.inflight.get(id) ?? this.known.get(id));
    if (!m) { this.log(`✗ ack rejected: ${key ? `${key}=${id} is not a message I handed out` : `no message id (got keys: ${Object.keys(args).join(", ") || "none"})`}`); return { ok: false, error: `unknown message id${id ? ` ${id}` : ""}; send message_id` }; }
    m.acked = true; this.log(`✓ acked ${m.message_id}${key !== "message_id" ? ` (via ${key})` : ""}`); return { ok: true, message_id: m.message_id };
  }
  reply(args) {
    const [key, id] = pickId(args);
    let outKey = OUT_KEYS.find((k) => args[k] !== undefined);
    let output = outKey ? args[outKey] : undefined;
    if (output === undefined) { // no wrapper: treat the remaining fields as the answer
      const rest = Object.fromEntries(Object.entries(args).filter(([k]) => !ID_KEYS.includes(k) && k !== "error" && k !== "message"));
      if (Object.keys(rest).length) { output = rest; outKey = "(top-level fields)"; }
    }
    if (outKey === "content" && Array.isArray(output) && output[0]?.text) output = output[0].text; // MCP-style content
    if (typeof output === "string") { try { output = JSON.parse(output); } catch { /* keep as text */ } }
    if (!id) { this.log(`✗ reply rejected: no message id (got keys: ${Object.keys(args).join(", ") || "none"})`); return { status: "unknown", error: "send message_id with your reply" }; }
    const m = this.inflight.get(id) ?? this.known.get(id);
    if (!m) { this.log(`✗ reply rejected: ${key}=${id} is not a message I handed out`); return { status: "unknown" }; }
    const preview = JSON.stringify(output ?? args.error ?? null).slice(0, 160);
    const dup = !!m.answered; m.answered = true; clearTimeout(m._ackTimer);
    const late = !dup && m.deadline_wall_ms && Date.now() > m.deadline_wall_ms;
    this.log(`${dup ? "! duplicate reply" : late ? "! late reply (after the deadline)" : "✓ reply received"} for ${m.kind === "webhook" ? `webhook ${m.type}` : m.tool} ${m.message_id} after ${Date.now() - m.sent_wall_ms} ms${key !== "message_id" ? ` (id via ${key})` : ""}${outKey && outKey !== "output" ? ` (answer via ${outKey})` : ""}: ${preview}`);
    if (output === undefined && !args.error) this.log(`! that reply had no answer in it (send it as output)`);
    this.onReply(m.message_id, output, args.error, dup);
    return { status: dup ? "duplicate" : late ? "expired" : "accepted" };
  }
  // The item shape his relay worker reads: {item:{message_id, run_id, kind, delivery, tool, args, sent_at, deadline_ms}}
  // [harness repo trp2-delivery-harness: relay.mjs, tools/relay-mock-test.mjs]. sent_at and deadline_ms are wall clock.
  public(msg) {
    const item = { message_id: msg.message_id, run_id: msg.run_id ?? null, kind: msg.kind, delivery: msg.attempts, tool: msg.tool ?? null, args: msg.args ?? {}, sent_at: msg.sent_wall_iso, deadline_ms: msg.deadline_wall_ms, idempotency_key: msg.idempotency_key ?? null };
    if (msg.kind === "webhook") Object.assign(item, { type: msg.type, body: msg.body, webhook_id: msg.message_id });
    return { item };
  }
}

// The server lives as long as the App; runs and checks come and go behind it.
export function startServer({ port, app }) {
  const toolList = (path) => {
    const world = Object.entries(app.activeClient.TOOL_DEFS).map(([name, d]) => ({ name, description: d.description ?? `${d.comp}.${d.req}`, inputSchema: d.schema }));
    const relay = Object.entries(RELAY_DEFS).map(([name, d]) => ({ name, ...d }));
    return path.startsWith("/relay") ? relay : path.startsWith("/solve") ? world : [...world, ...relay];
  };
  const callTool = async (name, args, conn) => {
    const inbox = app.inbox;
    if (name === "endpoint_inbox_next") {
      const ctl = new AbortController(); conn?.req.on("close", () => { if (!conn.res.writableEnded) ctl.abort(); });
      const m = await inbox.next(Number(args.wait_s ?? args.wait ?? args.timeout_s ?? 20), ctl.signal);
      if (m && conn && (conn.res.destroyed || conn.res.writableEnded || ctl.signal.aborted)) { inbox.requeue(m); return { item: null }; }
      return m ? inbox.public(m) : { item: null };
    }
    if (name === "endpoint_inbox_ack") return inbox.ack(args);
    if (name === "endpoint_reply") return inbox.reply(args);
    const sim = app.current;
    if (!sim) { app.say(`! tool ${name} called but no run or check is active`); return { error: "no run or check is active; start one from the page or the command line" }; }
    const r = sim.state.call(name, args);
    if (r.status === "error") app.say(`! ${name} error: ${r.result?.error ?? "?"} (args: ${JSON.stringify(args).slice(0, 160)})`);
    return r.result;
  };
  // The relay key, or the world tokens handed out in submit_order (app_token, factory_token).
  const authOk = (req) => { const a = req.headers.authorization || ""; return a === `Bearer ${app.key}` || (app.worldTokens ?? []).some((t) => a === `Bearer ${t}`); };
  const send = (res, code, body, headers = {}) => {
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...headers });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  const readBody = (req) => new Promise((ok, bad) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => ok(d)); req.on("error", bad); });
  const readRaw = (req, max = 30 * 1024 * 1024) => new Promise((ok, bad) => { const parts = []; let n = 0; req.on("data", (c) => { n += c.length; if (n > max) { bad(new Error("package is too large (30 MB at most)")); req.destroy(); } else parts.push(c); }); req.on("end", () => ok(Buffer.concat(parts))); req.on("error", bad); });
  // A world package arrives as a zip (any body) or as JSON {files: [{name, text}]}.
  const packageBody = async (req) => { const raw = await readRaw(req); return /json/.test(req.headers["content-type"] || "") ? JSON.parse(raw.toString("utf8") || "{}").files : raw; };
  // The page is for this computer only: refuse other hosts (DNS rebinding) and cross-site posts.
  const localHost = (req) => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || "");
  const uiPostOk = (req) => localHost(req) && req.headers["x-sim-ui"] === "1" && (!req.headers.origin || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin));

  const rpc = async (msg, path, conn) => {
    const { id, method, params = {} } = msg;
    const R = (result) => ({ jsonrpc: "2.0", id, result });
    const E = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
    if (id === undefined) return null; // notification
    switch (method) {
      case "initialize": app.say(`MCP client connected on ${path}: ${params.clientInfo?.name ?? "unknown client"} ${params.clientInfo?.version ?? ""}`); return R({ protocolVersion: params.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "sim-hours-local", version: "0.2.0" }, instructions: `Local stand-in for Sim Hours (${app.activeClient.name}). Not the real service.` });
      case "ping": return R({});
      case "tools/list": return R({ tools: toolList(path) });
      case "tools/call": {
        const name = String(params.name || "").replace(/^(core|software|relay|endpoint)[/.]/, (m) => (m.startsWith("endpoint") ? "endpoint_" : "")).replace(/^endpoint_endpoint_/, "endpoint_");
        if (!toolList(path).some((t) => t.name === name)) { app.say(`! unknown tool called: "${params.name}" on ${path} (args: ${Object.keys(params.arguments || {}).join(", ")})`); return R({ content: [{ type: "text", text: JSON.stringify({ error: `unknown tool ${params.name}` }) }], isError: true }); }
        try {
          const result = await callTool(name, params.arguments || {}, conn);
          return R({ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: !!(result && result.error) });
        } catch (e) { return R({ content: [{ type: "text", text: JSON.stringify({ error: e.message }) }], isError: true }); }
      }
      default: return E(-32601, `method not found: ${method}`);
    }
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://x");
      let path = url.pathname;
      if (path === "/health") return send(res, 200, { ok: true, phase: app.current?.state.currentPhase ?? "idle" });
      if (path === "/" || path === "/index.html" || path.startsWith("/ui/")) {
        if (!localHost(req)) return send(res, 403, { error: "open the page as http://127.0.0.1:<port>/" });
        if (req.method === "GET" && (path === "/" || path === "/index.html")) { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); return res.end(app.page()); }
        if (req.method === "GET" && path === "/ui/state") return send(res, 200, app.uiState());
        if (req.method === "GET" && path === "/ui/world-package") return send(res, 200, app.worldPackage ?? null);
        if (req.method === "POST" && path === "/ui/world-package") { if (!uiPostOk(req)) return send(res, 403, { error: "page actions only from the local page" }); return send(res, 200, app.loadWorldPackage(await packageBody(req), decodeURIComponent(req.headers["x-file-name"] || "upload"))); }
        if (req.method === "POST") {
          if (!uiPostOk(req)) return send(res, 403, { error: "page actions only from the local page" });
          const body = JSON.parse((await readBody(req)) || "{}");
          return send(res, 200, await app.uiAction(path.slice(4), body));
        }
        return send(res, 404, { error: "not found" });
      }
      // the real service's relay path (/api/mcp/relay, the default of many harnesses) answers here too
      if (path === "/api/mcp/relay") path = "/relay/mcp";
      if (path === "/api/mcp/solve" || path === "/api/mcp/tools") path = "/solve/mcp";
      if (!authOk(req)) { app.say(`✗ request to ${path} refused: ${req.headers.authorization ? "wrong key" : "no Authorization header"}`); return send(res, 401, { error: "missing or wrong bearer key (Authorization: Bearer $SIMHOURS_RELAY_KEY)" }); }
      if (/^\/(relay\/|solve\/)?mcp$/.test(path)) {
        if (req.method === "GET") return send(res, 405, { error: "this server answers with JSON, not SSE" });
        if (req.method === "DELETE") return send(res, 200, {});
        const body = JSON.parse((await readBody(req)) || "null");
        let sid = req.headers["mcp-session-id"];
        if ((Array.isArray(body) ? body : [body]).some((m) => m && m.method === "initialize")) sid = randomUUID();
        const hdr = sid ? { "mcp-session-id": sid } : {};
        if (Array.isArray(body)) { const out = (await Promise.all(body.map((m) => rpc(m, path, { req, res })))).filter(Boolean); return out.length ? send(res, 200, out, hdr) : send(res, 202, undefined, hdr); }
        const out = await rpc(body, path, { req, res });
        return out ? send(res, 200, out, hdr) : send(res, 202, undefined, hdr);
      }
      // Plain HTTP API for scripts and CI: list clients, pick one, start a run, read its state.
      if (path === "/api/clients" && req.method === "GET") return send(res, 200, { selected: app.client.id, clients: listClients() });
      if (path === "/api/client" && req.method === "POST") { const b = JSON.parse((await readBody(req)) || "{}"); return send(res, 200, app.selectClient(b.client ?? b.id)); }
      if (path === "/api/runs" && req.method === "POST") {
        const b = JSON.parse((await readBody(req)) || "{}");
        if (b.client && b.client !== app.client.id) { const r = app.selectClient(b.client); if (!r.ok) return send(res, 400, r); }
        const r = await app.guard("practice run", () => app.run({ with_check: !!b.with_check, seed: b.seed, scale: b.scale, pace_ms: b.pace_ms }));
        return send(res, r.ok ? 202 : 409, { ...r, client: app.client.id });
      }
      if (path === "/api/world-package" && req.method === "POST") return send(res, 200, app.loadWorldPackage(await packageBody(req), decodeURIComponent(req.headers["x-file-name"] || "upload")));
      if (path === "/api/state" && req.method === "GET") { const st = app.uiState(); return send(res, 200, { client: describeClient(app.client), busy: st.busy, run: st.run && { run_id: st.run.run_id, client: st.run.client, phase: st.run.phase, done: st.run.done, score: st.run.score, debrief_md: st.run.debrief_md }, history: st.history }); }
      const m = path.match(/^\/tools\/([\w/]+)$/);
      if (m && req.method === "POST") {
        const args = JSON.parse((await readBody(req)) || "{}");
        const name = m[1].replace(/^(core|software)\//, "");
        if (!app.activeClient.TOOL_DEFS[name] && !RELAY_DEFS[name]) return send(res, 404, { error: `unknown tool ${name}` });
        return send(res, 200, await callTool(name, args, { req, res }));
      }
      send(res, 404, { error: "not found" });
    } catch (e) { send(res, 500, { error: e.message }); }
  });
  return new Promise((ok, bad) => { server.on("error", bad); server.listen(port, "127.0.0.1", () => ok(server)); });
}
