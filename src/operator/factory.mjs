// Real delivery for operator mode: each pilot the operator agent orders becomes a Factory v1 order
// (submit_order) for YOUR Week 2 harness, through the local Sim Hours factory on its own port (7400 by
// default), exactly as `node sim.mjs` serves it. Your harness connects there unchanged, with the key in
// .env.local. Its real progress comes back to the operator agent as delivery status events:
//   accepted  -> the operator placed the order (the world's delivery service took it)
//   building  -> your harness answered submit_order with accepted: true
//   built     -> your harness recorded a release (mark_build_complete or record_artifact)
//   delivered -> the acceptance shift ran on that release and was graded (score in the event)
//   failed    -> your harness refused the order, never answered, or the run broke
// Orders run one at a time, in the order they were placed.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { App } from "../app.mjs";

export class FactoryBridge {
  constructor(base, { port = 7400, client = null, scale = 0.25, say = () => {} } = {}) {
    this.base = base; this.port = port; this.clientId = client; this.scale = scale; this.say = say;
    this.queue = []; this.busy = false; this.orders = new Map();  // operator order_id -> record
  }
  async start() {
    const cfg = JSON.parse(readFileSync(resolve(this.base, "config.json"), "utf8"));
    cfg.server.port = this.port;
    try {
      this.app = await new App(cfg, this.base, { client: this.clientId ?? undefined }).start();
    } catch (e) {
      throw new Error(`the factory could not start on port ${this.port} (${e.code ?? e.message}). ` +
        `If node sim.mjs is running, stop it first: operator mode now serves the factory itself.`);
    }
    // the factory's own relay log (every hand-off, ack and reply) stays in its run folder; the console gets the rest
    this.app.say = (s) => { if (!/^\s*[→✓]/.test(s)) this.say(`[factory] ${s}`); };
    // your harness polls the factory's relay (as in Week 2): relay mode, whatever an earlier node sim.mjs session saved
    this.app.reg.mode = "relay"; this.app.save();
    return this;
  }
  get host() { return this.app?.host; }
  stop() { this.app?.stop(); }
  harnessPolling() { const ib = this.app?.inbox; return !!ib && (ib.waiting > 0 || (ib.lastPoll && Date.now() - ib.lastPoll < 25000)); }
  info() {
    return { mode: "factory", host: this.host, client: this.app?.client?.id, scale: this.scale, harness_polling: this.harnessPolling(),
      relay_mcp_url: `${this.host}/relay/mcp`, tools_mcp_url: `${this.host}/solve/mcp`, env_file: ".env.local",
      orders: [...this.orders.values()].slice(-10).map(({ notify, ...o }) => o) };
  }

  /** Take a pilot order. `notify(status, extra)` is called on every real status change. */
  submit(order, notify, tag = "") {
    const rec = { tag, order_id: order.order_id, request_text: order.request_text, client_name: order.client_name, status: "queued",
      factory_run_id: null, score: null, served_by_version: null, message: "", notify };
    this.orders.set(`${tag}:${order.order_id}`, rec);
    this.queue.push(rec);
    this.say(`[factory] pilot ${order.order_id} queued for your harness`);
    this._next();
  }
  _set(rec, status, extra = {}) {
    if (rec.status === status) return;
    Object.assign(rec, extra, { status });
    this.say(`[factory] pilot ${rec.order_id}: ${status}${extra.message ? ` (${extra.message})` : ""}`);
    rec.notify?.(status, { factory_run_id: rec.factory_run_id, score: rec.score, served_by_version: rec.served_by_version, message: rec.message });
  }
  async _next() {
    if (this.busy || !this.queue.length) return;
    this.busy = true;
    const rec = this.queue.shift();
    try {
      if (!this.harnessPolling()) this.say(`[factory] waiting for your harness to poll ${this.host}/relay/mcp (key in .env.local)`);
      const world = this.app.client.orderArgs();
      const brief = `${world.brief ?? ""}\n\nThis pilot was ordered for ${rec.client_name || world.client || "the client"}. ` +
        `The customer's own request: ${rec.request_text}`;
      const g = await this.app.run({ scale: this.scale, order: { brief, operator_order_id: rec.order_id }, onProgress: (step, x) => {
        const sim = this.app.current;
        if (sim && !rec.factory_run_id) rec.factory_run_id = sim.runId;
        if (step === "order") {
          const out = x?.output ?? {};
          if (!x?.ok) this._set(rec, "failed", { message: `your harness did not answer submit_order (${x?.error_code ?? "no answer"})` });
          else if (out.accepted === false) this._set(rec, "failed", { message: `your harness refused the order: ${String(out.message ?? "").slice(0, 160)}` });
          else this._set(rec, "building", { message: String(out.message ?? "accepted").slice(0, 160) });
        }
        if (step === "release" && rec.status === "building") {
          if (x) this._set(rec, "built", { served_by_version: x.version ?? null, message: `release ${x.version ?? "?"}` });
          else this._set(rec, "failed", { message: "no release was recorded (mark_build_complete) before the build timeout" });
        }
      } });
      if (rec.status !== "failed") {
        const score = g?.summary?.score ?? null;
        this._set(rec, "delivered", { score, message: `acceptance shift graded: score ${score}; debrief in runs/${rec.factory_run_id}/debrief.md` });
      }
    } catch (e) {
      this._set(rec, "failed", { message: `the factory run broke: ${e.message}` });
    } finally {
      this.busy = false;
      this._next();
    }
  }
  /** Pilots not finished yet; with a tag, only those one operator run placed. */
  open(tag) { return [...this.orders.values()].filter((o) => (tag === undefined || o.tag === tag) && !["delivered", "failed"].includes(o.status)); }
}
