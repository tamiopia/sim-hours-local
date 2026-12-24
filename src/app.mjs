// The App owns the server, the endpoint registration, the local relay key, the relay inbox and
// which client (world) the next run uses. Runs and checks are Sim instances it starts one at a
// time, from the page, the HTTP API or the command line.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID, randomBytes } from "node:crypto";
import { Sim, makeKey, CONTRACT } from "./engine.mjs";
import { Inbox, startServer } from "./server.mjs";
import { contractCheck } from "./contract.mjs";
import { snapshot, PAGE } from "./ui.mjs";
import { getClient, listClients, describeClient, DEFAULT_CLIENT } from "./clients/index.mjs";
import { analyzePackage, loadPackagePath } from "./world-viewer/analyze.mjs";

export class App {
  // base: the repo folder (config, facts files). stateDir: where .env.local, endpoint.local.json and
  // runs/ are written (defaults to base; tests and the bench use a temporary folder).
  constructor(cfg, base, overrides = {}) {
    this.cfg = cfg; this.base = base; this.port = cfg.server.port;
    this.stateDir = overrides.stateDir ?? base; mkdirSync(this.stateDir, { recursive: true });
    this.regFile = `${this.stateDir}/endpoint.local.json`;
    this.reg = existsSync(this.regFile) ? JSON.parse(readFileSync(this.regFile, "utf8")) : {
      name: "larkspur-desk", contract: CONTRACT, product_id: null,
      mode: cfg.endpoint.mode, webhook_url: cfg.endpoint.webhook_url, agent_id: randomUUID(), key: null,
    };
    // Which client the next run uses: --client, then SIMHOURS_CLIENT, then the saved choice, then config.json.
    this.client = getClient(overrides.client ?? process.env.SIMHOURS_CLIENT ?? this.reg.client ?? cfg.client ?? DEFAULT_CLIENT);
    this.reg.client = this.client.id; this.reg.product_id = this.client.product_id;
    if (overrides.mode) this.reg.mode = overrides.mode;
    if (overrides.webhook_url) { this.reg.webhook_url = overrides.webhook_url; this.reg.mode = "http"; }
    if (overrides.key) this.reg.key = overrides.key;
    this.startOverride = overrides.start ?? null; // --start applies to every run from the page too
    this.keyReveal = false;
    if (!this.reg.key) this.rotate(); else this.save();
    this.inbox = new Inbox({ ack_timeout_ms: cfg.endpoint.ack_timeout_s * 1000 }, (...a) => this.current?._onReply(...a), (x) => this.say(x));
    this.current = null; this.lastRun = null; this.busy = null; this.history = [];
    // World tokens for submit_order's world block; your harness uses them to call the tools [harness repo].
    this.world = { app_token: `app_${randomBytes(12).toString("hex")}`, factory_token: `fac_${randomBytes(12).toString("hex")}` };
    this.worldTokens = [this.world.app_token, this.world.factory_token];
    this.checks = { health: null, contract: null }; this.activity = [];
  }
  get key() { return this.reg.key; }
  get host() { return `http://127.0.0.1:${this.port}`; }
  // The client whose tools the MCP endpoints list right now: the active run's, else the selected one.
  get activeClient() { return this.current?.client ?? this.client; }
  say(s) { const line = `${new Date().toLocaleTimeString()}  ${s}`; this.activity.push(line); if (this.activity.length > 60) this.activity.shift(); if (!this.quiet) console.log(`[sim] ${s}`); }
  save() {
    writeFileSync(this.regFile, JSON.stringify(this.reg, null, 2));
    const h = this.host;
    writeFileSync(`${this.stateDir}/.env.local`, `SIMHOURS_RELAY_KEY=${this.reg.key}\nSIMHOURS_RELAY_MCP_URL=${h}/relay/mcp\nSIMHOURS_TOOLS_MCP_URL=${h}/solve/mcp\nSIMHOURS_MCP_URL=${h}/mcp\nSIMHOURS_CLIENT=${this.client.id}\n`);
  }
  rotate() {
    // Replaces the key at once: the old one stops working on the next request [user].
    this.reg.key = makeKey(this.reg.agent_id); this.reg.key_created_at = new Date().toISOString();
    this.keyReveal = true; this.save(); return { ok: true };
  }
  selectClient(id) {
    if (this.busy) return { ok: false, error: "finish the current check or run first" };
    let c; try { c = getClient(id); } catch (e) { return { ok: false, error: e.message }; }
    this.client = c; this.reg.client = c.id; this.reg.product_id = c.product_id; this.save();
    this.say(`Client selected: ${c.name}. The next check or run uses its world.`);
    return { ok: true, client: c.id };
  }
  simCfg(over = {}) {
    const c = structuredClone(this.cfg), C = this.client;
    c.client = C.id;
    c.endpoint.mode = this.reg.mode; c.endpoint.webhook_url = this.reg.webhook_url; c.endpoint.agent_id = this.reg.agent_id;
    // config.json's world.seed and world.start_iso are Larkspur's (as before); other clients bring their own.
    if (C.id !== "larkspur") { c.world.seed = C.defaults.seed; c.world.start_iso = C.defaults.start_iso; }
    if (over.seed !== undefined && over.seed !== "" && over.seed !== null) c.world.seed = Number(over.seed);
    const start = over.start ?? this.startOverride;
    if (start) c.world.start_iso = new Date(start).toISOString();
    if (over.scale) c.world.scale = Number(over.scale);
    if (over.pace_ms !== undefined && over.pace_ms !== "" && over.pace_ms !== null) c.engine.pace_ms = Number(over.pace_ms);
    return c;
  }
  newSim(label, over) {
    this.inbox.reset();
    const s = new Sim(this.simCfg(over), this.base, { inbox: this.inbox, getKey: () => this.key, label, client: this.client, outDir: this.stateDir, world: { mcp_url: `${this.host}/solve/mcp`, ...this.world, webhook_secret: null } });
    if (over.order) s.orderOverride = over.order;        // operator mode: a pilot order from the operator agent
    if (over.onProgress) s.onProgress = over.onProgress;
    this.current = s; return s;
  }

  async start() {
    this.server = await startServer({ port: this.port, app: this });
    this.port = this.server.address().port; this.save(); // port 0 picks a free port
    return this;
  }
  stop() { this.server?.closeAllConnections?.(); this.server?.close(); }

  async health() {
    const s = this.newSim("health");
    this.say("Check health: sending describe…");
    const r = await s.send("describe", {}, { driver: "health", iteration: 1, n: 1, phase: "check" }, "check");
    this.checks.health = { at: new Date().toISOString(), ok: r.ok, output: r.output, error: r.error_code, latency_ms: r.latency_ms };
    this.say(r.ok ? "Check health passed." : `Check health failed (${r.error_code ?? "answer was not a JSON object"}).`);
    return this.checks.health;
  }
  async contract() {
    const s = this.newSim("contract");
    this.say(`Check contract on ${this.client.name}: 11 rules (inferred)…`);
    const results = await contractCheck(s, (x) => this.say(`  ${x}`));
    this.checks.contract = { at: new Date().toISOString(), client: this.client.id, passed: results.filter((x) => x.ok).length, total: results.length, results };
    this.say(`Check contract: ${this.checks.contract.passed} of ${results.length} rules pass.`);
    return this.checks.contract;
  }
  async run(over = {}) {
    if (over.client) { const r = this.selectClient(over.client); if (!r.ok) throw new Error(r.error); }
    if (over.with_check) await this.contract();
    const s = this.newSim("run", over); this.lastRun = s;
    this.say(`Practice run ${s.runId} started on ${s.client.name} (seed ${s.cfg.world.seed}, scale ${s.cfg.world.scale}).`);
    const g = await s.run((x) => this.say(x));
    this.history.unshift({ run_id: s.runId, client: s.client.id, client_name: s.client.name, score: g.summary.score, axes: g.summary.axes, finished_at: new Date().toISOString() });
    this.history = this.history.slice(0, 12);
    this.say(`Run finished on ${s.client.name}. Score ${g.summary.score}. Files in runs/${s.runId}/`);
    return g;
  }
  async guard(name, fn) {
    if (this.busy) return { ok: false, error: `busy: ${this.busy}` };
    this.busy = name;
    fn().catch((e) => this.say(`${name} failed: ${e.message}`)).finally(() => { this.busy = null; });
    return { ok: true, started: name };
  }
  async uiAction(name, body) {
    switch (name) {
      case "endpoint": {
        if (this.busy) return { ok: false, error: "finish the current check or run first" };
        const mode = body.mode === "http" ? "http" : "relay";
        if (mode === "http" && !/^https?:\/\//.test(body.webhook_url || "")) return { ok: false, error: "an HTTP endpoint needs a webhook URL starting with http:// or https://" };
        Object.assign(this.reg, { name: String(body.name || this.reg.name).slice(0, 60), product_id: this.reg.product_id, contract: CONTRACT, mode, webhook_url: mode === "http" ? body.webhook_url : this.reg.webhook_url });
        this.save(); this.say(`Endpoint saved: ${this.reg.name}, ${mode}${mode === "http" ? ` → ${this.reg.webhook_url}` : ""}.`); return { ok: true };
      }
      case "select-client": return this.selectClient(body.client);
      case "world-sample": await this.loadWorldPackagePath(`${this.base}/samples/world-package`); this.worldPackage.name = "sample package"; return { ok: true };
      case "world-clear": this.worldPackage = null; return { ok: true };
      case "rotate": this.rotate(); this.say("Relay key rotated. The old key stopped working."); return { ok: true };
      case "hide-key": this.keyReveal = false; return { ok: true };
      case "check-health": return this.guard("check health", () => this.health());
      case "check-contract": return this.guard("check contract", () => this.contract());
      case "start-run": {
        if (body.client && body.client !== this.client.id) { const r = this.selectClient(body.client); if (!r.ok) return r; }
        return this.guard("practice run", () => this.run({ with_check: body.with_check !== false, seed: body.seed, scale: body.scale, pace_ms: body.pace_ms }));
      }
    }
    return { ok: false, error: `unknown action ${name}` };
  }
  uiState() {
    const h = this.host, k = this.reg.key;
    const sinceMs = this.inbox.lastPoll ? Date.now() - this.inbox.lastPoll : null;
    return {
      client: describeClient(this.client), clients: listClients(),
      endpoint: { name: this.reg.name, contract: this.reg.contract, product_id: this.reg.product_id, mode: this.reg.mode, webhook_url: this.reg.webhook_url, agent_id: this.reg.agent_id,
        key: this.keyReveal ? k : `${k.split(".").slice(0, 3).join(".")}.••••••••${k.slice(-4)}`, key_revealed: this.keyReveal, key_created_at: this.reg.key_created_at,
        relay_mcp_url: `${h}/relay/mcp`, tools_mcp_url: `${h}/solve/mcp`, mcp_url: `${h}/mcp`, rest_url: `${h}/tools/<name>` },
      connection: { mode: this.reg.mode, last_poll_ms_ago: sinceMs, polling_now: this.inbox.waiting, connected: this.reg.mode === "http" ? null : sinceMs !== null && sinceMs < 25000 },
      busy: this.busy, checks: this.checks, activity: this.activity.slice(-30), history: this.history,
      run: this.lastRun ? snapshot(this.lastRun) : null,
    };
  }
  // World viewer: the last package looked at (kept in memory only).
  loadWorldPackage(input, name = "upload") {
    try { this.worldPackage = { name, loaded_at: new Date().toISOString(), ...analyzePackage(input) }; }
    catch (e) { return { ok: false, error: e.message }; }
    const s = this.worldPackage.summary; this.say(`World package ${name}: ${s.pass} checks pass, ${s.fail} fail, ${s.warn} warnings.`);
    return { ok: true, ...this.worldPackage };
  }
  async loadWorldPackagePath(p) { this.worldPackage = { name: p, loaded_at: new Date().toISOString(), ...(await loadPackagePath(p)) }; return this.worldPackage; }
  page() { return PAGE(); }
}
