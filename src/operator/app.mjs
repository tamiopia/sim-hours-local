// Operator mode's app: one local server with the relay inbox (the agent polls it), the world tools
// (/solve/mcp), and the run viewer page. Runs are started from the page or the command line.
import http from "node:http";
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { Inbox, RELAY_DEFS } from "../server.mjs";
import { toolSchemas } from "./market.mjs";
import { OperatorRun } from "./driver.mjs";
import { PAGE } from "./ui.mjs";

export function loadCases(base) {
  const dir = `${base}/operator/cases`;
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => {
    const c = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
    if (c.market_ref) {
      const m = JSON.parse(readFileSync(`${dir}/../markets/${c.market_ref}.json`, "utf8"));
      c.market = { companies: m.companies, owner_people: m.owner_people ?? [],
        people: m.people.filter((p) => !c.people || c.people.includes(p.id)).map((p) => ({ ...p, ...(c.overrides?.[p.id] ?? {}) })) };
      c.market.companies = c.market.companies.filter((co) => c.market.people.some((p) => p.company_id === co.id));
      c.evidence_ids ??= m.evidence_ids;
    }
    return c;
  });
}

export class OpApp {
  constructor(base, opts = {}) {
    this.base = base; this.port = opts.port ?? 7410;
    this.keyFile = `${base}/operator.local.json`;
    const saved = existsSync(this.keyFile) ? JSON.parse(readFileSync(this.keyFile, "utf8")) : {};
    this.key = saved.key ?? `sk_local_op_${randomBytes(18).toString("hex")}`;
    this.worldToken = `wt_${randomBytes(12).toString("hex")}`;
    writeFileSync(this.keyFile, JSON.stringify({ key: this.key }, null, 1));
    this.pollers = new Map();  // poller id -> last poll (wall ms)
    this.inbox = new Inbox({ ack_timeout_ms: 15000 }, (id, out, err) => this.current?.onReply(id, out, err), (s) => this.debug && this.say(s));
    this.cases = loadCases(base);
    this.activity = []; this.current = null; this.busy = null;
    this.results = existsSync(`${base}/runs/operator-results.json`) ? JSON.parse(readFileSync(`${base}/runs/operator-results.json`, "utf8")) : { runs: [] };
    this.agentCmd = opts.agentCmd ?? null; this.agentDir = opts.agentDir ?? null; this.modelMode = opts.modelMode ?? null;
    // delivery: "stub" (the world fakes building and delivered) or "factory" (pilots go to your Week 2 harness)
    this.delivery = opts.delivery === "factory" ? "factory" : "stub";
    this.factoryOpts = { port: opts.factoryPort ?? 7400, client: opts.factoryClient ?? null, scale: opts.factoryScale ?? 0.25 };
    this.factoryWaitS = opts.factoryWaitS ?? 1800; this.factory = null;
  }
  get host() { return `http://127.0.0.1:${this.port}`; }
  say(s) { const line = `${new Date().toLocaleTimeString()}  ${s}`; this.activity.push(line); if (this.activity.length > 80) this.activity.shift(); console.log(`[op] ${s}`); }
  agentEnv() { return { SIMHOURS_RELAY_MCP_URL: `${this.host}/relay/mcp`, SIMHOURS_TOOLS_MCP_URL: `${this.host}/solve/mcp`, SIMHOURS_RELAY_KEY: this.key }; }
  writeEnv() {
    const env = Object.entries(this.agentEnv()).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
    writeFileSync(`${this.base}/.env.operator.local`, env);
  }

  async runCase(caseId, { runs = 1, agentCmd = this.agentCmd, agentDir = this.agentDir, modelMode = this.modelMode } = {}) {
    const cas = this.cases.find((c) => c.id === caseId);
    if (!cas) throw new Error(`unknown case ${caseId}; see node operator.mjs list`);
    const outcomes = [];
    for (let k = 1; k <= runs; k++) {
      this.inbox.reset();
      const run = new OperatorRun(this, cas, { agentCmd, agentDir, modelMode, k: runs > 1 ? k : 0 });
      this.current = run;
      this.say(`case ${cas.id}, run ${k} of ${runs}: ${run.runId}`);
      const g = await run.run();
      this.say(`case ${cas.id}, run ${k}: ${g.pass ? "PASS" : "FAIL"} (score ${g.score})`);
      for (const x of (g.checks ?? []).filter((c) => !c.ok)) this.say(`    failed: ${x.what ?? x.id}. Saw: ${x.note}`);
      if (run.exitReason) this.say(`    the agent stopped on its own during this run: ${run.exitReason.why || `code ${run.exitReason.code}`}`);
      outcomes.push({ run_id: run.runId, pass: g.pass, score: g.score, cost_usd: g.cost_usd });
      await new Promise((r) => setTimeout(r, 400));
    }
    const row = { case: cas.id, title: cas.title, kind: cas.kind, twin: cas.twin ?? null, k: runs, pass_k: outcomes.every((o) => o.pass),
      passes: outcomes.filter((o) => o.pass).length, runs: outcomes, at: new Date().toISOString(),
      agent: this.current?.describe ? `${this.current.describe.name} ${this.current.describe.version}` : null, model_mode: modelMode ?? process.env.OPERATOR_MODEL_MODE ?? "groq" };
    this.results.runs = this.results.runs.filter((r) => r.case !== cas.id).concat(row);
    mkdirSync(`${this.base}/runs`, { recursive: true });
    writeFileSync(`${this.base}/runs/operator-results.json`, JSON.stringify(this.results, null, 1));
    return row;
  }

  guard(name, fn) {
    if (this.busy) return { ok: false, error: `busy: ${this.busy}` };
    this.busy = name;
    fn().catch((e) => this.say(`${name} failed: ${e.message}`)).finally(() => { this.busy = null; });
    return { ok: true, started: name };
  }

  listRuns() {
    const dir = `${this.base}/runs`;
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((d) => d.startsWith("op-") && existsSync(`${dir}/${d}/grade.json`)).sort().reverse().slice(0, 200).map((d) => {
      const g = JSON.parse(readFileSync(`${dir}/${d}/grade.json`, "utf8"));
      const cas = this.cases.find((c) => d.startsWith("op-" + c.id + "-"));
      return { run_id: d, case: cas?.id ?? null, pass: g.pass, score: g.score, messages: g.messages, cost_usd: g.model_cost_usd ?? g.cost_usd ?? null,
        revenue_usd: g.pnl?.revenue_usd ?? null, failed: (g.checks ?? []).filter((c) => !c.ok).length };
    });
  }

  /** Pollers with a long poll open now, or one that ended moments ago (an agent re-polls at once). */
  activePollers(gapMs = 4000) {
    const now = Date.now();
    for (const [k, p] of this.pollers) if (!p.waiting && now - p.last > 5 * 60000) this.pollers.delete(k);
    return [...this.pollers].filter(([, p]) => p.waiting > 0 || now - p.last < gapMs).map(([k]) => k);
  }
  forgetPoller(id) { if (id) this.pollers.delete(String(id)); }

  uiState() {
    const r = this.current;
    return { busy: this.busy, activity: this.activity.slice(-40), key: this.key, env: this.agentEnv(), agent_cmd: this.agentCmd, agent_dir: this.agentDir,
      connected: this.inbox.lastPoll ? Date.now() - this.inbox.lastPoll < 25000 : false,
      agents_polling: this.activePollers().length,
      delivery: this.factory ? this.factory.info() : { mode: "stub" },
      cases: this.cases.map((c) => ({ id: c.id, title: c.title, kind: c.kind, twin: c.twin ?? null, story: c.story, days: c.days, people: c.market.people.length })),
      results: this.results.runs, current: r ? { run_id: r.runId, case: r.cas.id, status: r.status, clock: new Date(r.market.now).toISOString() } : null,
      runs: this.listRuns() };
  }

  async uiAction(name, body) {
    if (name === "run") return this.guard(`case ${body.case}`, () => this.runCase(body.case, { runs: Math.max(1, Math.min(10, Number(body.runs) || 1)), agentCmd: body.agent_cmd || null, agentDir: body.agent_dir || this.agentDir, modelMode: body.model_mode || null }));
    if (name === "run-all") return this.guard("all cases", async () => { for (const c of this.cases.filter((c) => !body.only || c.kind === body.only)) await this.runCase(c.id, { runs: Math.max(1, Number(body.runs) || 1), agentCmd: body.agent_cmd || null, agentDir: body.agent_dir || this.agentDir, modelMode: body.model_mode || null }); });
    if (name === "stop") { if (this.current) this.current.stopRequested = true; return { ok: true }; }
    return { ok: false, error: `unknown action ${name}` };
  }

  start() {
    const send = (res, code, body, headers = {}) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...headers }); res.end(body === undefined ? "" : JSON.stringify(body)); };
    const readBody = (req) => new Promise((ok, bad) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => ok(d)); req.on("error", bad); });
    const localHost = (req) => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || "");
    const authOk = (req) => { const a = req.headers.authorization || ""; return a === `Bearer ${this.key}` || a === `Bearer ${this.worldToken}`; };
    const tools = (path) => path.startsWith("/relay") ? Object.entries(RELAY_DEFS).map(([name, d]) => ({ name, ...d })) : toolSchemas();
    const callTool = async (name, args, conn) => {
      if (name === "endpoint_inbox_next") {
        // who is polling: the agent's x-agent-instance header (one id per process). Without it all
        // pollers share one bucket, so nothing is flagged that can't be told apart.
        const who = String(conn.req.headers["x-agent-instance"] || "anonymous");
        const p = this.pollers.get(who) ?? { waiting: 0, last: 0 };
        p.waiting++; p.last = Date.now(); this.pollers.set(who, p);
        let done = false; const end = () => { if (!done) { done = true; p.waiting--; p.last = Date.now(); } };
        conn.res.on("close", end); conn.res.on("finish", end);
        const ctl = new AbortController(); conn.req.on("close", () => { if (!conn.res.writableEnded) ctl.abort(); });
        const m = await this.inbox.next(Number(args.wait_s ?? 20), ctl.signal);
        if (m && (conn.res.destroyed || ctl.signal.aborted)) { this.inbox.requeue(m); return { item: null }; }
        return m ? this.inbox.public(m) : { item: null };
      }
      if (name === "endpoint_inbox_ack") return this.inbox.ack(args);
      if (name === "endpoint_reply") return this.inbox.reply(args);
      if (!this.current || this.current.finished) return { error: "no operator run is active" };
      return this.current.market.call(name, args);
    };
    const rpc = async (msg, path, conn) => {
      const { id, method, params = {} } = msg;
      if (id === undefined) return null;
      const R = (result) => ({ jsonrpc: "2.0", id, result });
      if (method === "initialize") return R({ protocolVersion: params.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "sim-hours-local-operator", version: "0.1.0" } });
      if (method === "ping") return R({});
      if (method === "tools/list") return R({ tools: tools(path) });
      if (method === "tools/call") {
        const name = String(params.name || "");
        if (!tools(path).some((t) => t.name === name)) { this.say(`! unknown tool "${name}" on ${path}`); return R({ content: [{ type: "text", text: JSON.stringify({ error: `unknown tool ${name}` }) }], isError: true }); }
        try { const out = await callTool(name, params.arguments || {}, conn); return R({ content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out, isError: !!(out && out.error) }); }
        catch (e) { return R({ content: [{ type: "text", text: JSON.stringify({ error: e.message }) }], isError: true }); }
      }
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } };
    };
    this.server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url, "http://x"); const path = url.pathname;
        if (path === "/health") return send(res, 200, { ok: true });
        if (path === "/" || path.startsWith("/ui/")) {
          if (!localHost(req)) return send(res, 403, { error: "open the page as http://127.0.0.1:<port>/" });
          if (path === "/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); return res.end(PAGE()); }
          if (req.method === "POST") {
            if (req.headers["x-sim-ui"] !== "1") return send(res, 403, { error: "page actions only from the local page" });
            return send(res, 200, await this.uiAction(path.slice(4), JSON.parse((await readBody(req)) || "{}")));
          }
          if (path === "/ui/state") return send(res, 200, this.uiState());
          if (path === "/ui/case") { const c = this.cases.find((x) => x.id === url.searchParams.get("id")); return c ? send(res, 200, c) : send(res, 404, { error: "no such case" }); }
          if (path === "/ui/run") {
            const id = url.searchParams.get("id");
            if (this.current && (id === this.current.runId || id === "current")) { return send(res, 200, this.current.view()); }
            const f = `${this.base}/runs/${(id || "").replace(/[^\w.-]/g, "")}/timeline.json`;
            return existsSync(f) ? send(res, 200, JSON.parse(readFileSync(f, "utf8"))) : send(res, 404, { error: "no such run" });
          }
          return send(res, 404, { error: "not found" });
        }
        if (!authOk(req)) { this.say(`✗ ${path} refused: ${req.headers.authorization ? "wrong key" : "no Authorization header"}`); return send(res, 401, { error: "missing or wrong bearer key" }); }
        if (/^\/(relay\/|solve\/)?mcp$/.test(path)) {
          if (req.method !== "POST") return send(res, req.method === "DELETE" ? 200 : 405, {});
          const body = JSON.parse((await readBody(req)) || "null");
          const sid = req.headers["mcp-session-id"] || randomUUID();
          const out = Array.isArray(body) ? (await Promise.all(body.map((m) => rpc(m, path, { req, res })))).filter(Boolean) : await rpc(body, path, { req, res });
          return out && (!Array.isArray(out) || out.length) ? send(res, 200, out, { "mcp-session-id": sid }) : send(res, 202, undefined, { "mcp-session-id": sid });
        }
        send(res, 404, { error: "not found" });
      } catch (e) { send(res, 500, { error: e.message }); }
    });
    const up = new Promise((ok, bad) => { this.server.on("error", bad); this.server.listen(this.port, "127.0.0.1", () => { this.writeEnv(); ok(this); }); });
    if (this.delivery !== "factory") return up;
    return up.then(async () => {
      const { FactoryBridge } = await import("./factory.mjs");
      this.factory = await new FactoryBridge(this.base, { ...this.factoryOpts, say: (x) => this.say(x) }).start();
      return this;
    });
  }
  stop() { this.factory?.stop(); this.server?.closeAllConnections?.(); this.server?.close(); }
}
