// Runs one practice run: order phase, acceptance phase on a virtual clock, then grading.
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { People, loadFacts } from "./people.mjs";
import { getClient } from "./clients/index.mjs";
import { EventLog } from "./events.mjs";
import { grade, renderReport } from "./grader.mjs";
import { sha256, H } from "./util.mjs";

export const CONTRACT = "factory@1.0.0"; // [log]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeKey(agentId) {
  // Same shape as a real relay key [user]: swrelay.v1.<agent id hex>.<secret>. Local only.
  return `swrelay.v1.${agentId.replace(/-/g, "")}.${randomBytes(18).toString("base64url")}`;
}

export class Sim {
  // inbox and getKey come from the App, which owns the server, the relay inbox and the key.
  // client is a registry entry (src/clients); outDir is where runs/ go (defaults to baseDir).
  constructor(cfg, baseDir, { inbox, getKey, label = "run", world = null, client = null, outDir = null } = {}) {
    this.cfg = cfg; this.baseDir = baseDir; this.label = label;
    this.client = client ?? getClient(cfg.client);
    this.inbox = inbox; this.getKey = getKey; this.worldConn = world; this.productId = this.client.product_id;
    this.runId = `${label}-${this.client.id}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    this.dir = `${outDir ?? baseDir}/runs/${this.runId}`; mkdirSync(this.dir, { recursive: true });
    this.world = this.client.buildWorld(cfg.world);
    this.people = new People(this.client, loadFacts(baseDir, this.client), cfg.personas.mode);
    this.state = new this.client.State(this.client, this.world, this.people, cfg.world, (k, a, p, tags) => this.log.emit(k, a, p, tags));
    this.log = new EventLog(`${this.dir}/events.jsonl`, () => this.state.now);
    this.answers = new Map(); // message_id -> {answers:[...]}
    this.pending = new Map(); // message_id -> resolve
    this.deliveries = [];
    this.msgSeq = 0;
  }

  get key() { return this.getKey(); }

  _onReply(id, output, error, dup) {
    if (!id) return;
    const rec = this.answers.get(id) ?? { answers: [] };
    let out = output;
    if (typeof out === "string") { try { out = JSON.parse(out); } catch { /* keep string */ } }
    rec.answers.push({ at_wall: Date.now(), output: out, error: error ?? null, duplicate: dup });
    this.answers.set(id, rec);
    const p = this.pending.get(id);
    if (p && !dup) { this.pending.delete(id); p({ output: out, error }); }
  }

  // Send one message to the harness endpoint (relay inbox or HTTP webhook) and wait for the answer.
  // Wrap our internal args in the Factory contract shapes his harness reads [harness repo: server.mjs submitOrder/deliver,
  // tools/relay-mock-test.mjs]. Contents of the real 751- and 169-byte args stay hidden in the log [log].
  contractArgs(tool, a) {
    const vnow = this.state.iso();
    if (tool === "submit_order") return { order_id: a.order_id, run_id: this.runId, kind: a.kind === "change" ? "change" : "new", ...(a.kind === "change" ? { product_id: this.productId } : {}), client_name: a.client ?? this.client.name, request_text: a.brief ?? a.change ?? "", world: this.worldConn, virtual_now: vnow };
    if (tool === "deliver") return { product_id: this.productId, request_id: a.request_id, kind: "ticket.created", virtual_now: vnow, payload: { ticket_id: a.ticket_id, ...(a.order_id ? { order_id: a.order_id } : {}) } };
    return a;
  }
  pushWebhook(type, body) {
    const message_id = `wh_${sha256(`${this.runId}:wh:${this.msgSeq++}`).slice(0, 24)}`; const now = Date.now();
    this.log.emit("webhook.sent", "endpoint-client", { message_id, type, body });
    this.inbox.push({ message_id, run_id: this.runId, kind: "webhook", type, body, sent_wall_ms: now, sent_wall_iso: new Date(now).toISOString(), deadline_wall_ms: now + 30000 });
  }
  notifyApprovals() {
    for (const a of Object.values(this.state.approvals)) if (!a.notified && a.decide_at <= this.state.now) {
      a.notified = true;
      this.pushWebhook("approval.decided", { approval_id: a.approval_id, decision: a.decision, decided_by: a.decided_by, order_id: a.order_id, amount_cents: a.amount_cents, subject: a.reason || null });
    }
  }

  async send(tool, rawArgs, item, purpose = "driver", idemKey = null) {
    const args = rawArgs && rawArgs.__wrapped ? rawArgs : this.contractArgs(tool, rawArgs ?? {});
    const message_id = `msg_${sha256(`${this.runId}:${this.msgSeq++}`).slice(0, 24)}`;
    const idempotency_key = idemKey ?? `idem_${sha256(`${this.runId}:${tool}:${JSON.stringify(args)}:${item?.driver}:${item?.n}`).slice(0, 24)}`;
    const timeoutMs = this.cfg.endpoint.reply_timeout_s * 1000;
    const kind = tool === "describe" ? "health" : "call";
    const timeoutMs2 = kind === "health" ? 5000 : timeoutMs; // health items have a 5 s deadline [harness repo]
    const now = Date.now();
    const msg = { message_id, run_id: this.runId, kind, tool, args, idempotency_key, contract: CONTRACT, item, purpose, sent_wall_ms: now, sent_wall_iso: new Date(now).toISOString(), deadline_wall_ms: now + timeoutMs2 };
    this.log.emit("endpoint.called", "endpoint-client", { agent_id: this.cfg.endpoint.agent_id, args_bytes: JSON.stringify(args).length, args_sha256: sha256(args), contract: CONTRACT, idempotency_key: "••••••", item, message_id, purpose, sent_wall_ms: Date.now(), tool });
    const t0 = Date.now();
    let res, error_code = null, http_status = null, attempts = 1;
    if (this.cfg.endpoint.mode === "http") {
      try {
        const ctl = AbortSignal.timeout(timeoutMs);
        const r = await fetch(this.cfg.endpoint.webhook_url, { method: "POST", signal: ctl, headers: { "content-type": "application/json", authorization: `Bearer ${this.key}`, "idempotency-key": idempotency_key }, body: JSON.stringify({ message_id, tool, args, idempotency_key, contract: CONTRACT, item }) });
        http_status = r.status; const txt = await r.text();
        let out; try { out = JSON.parse(txt); } catch { out = txt; }
        if (out && typeof out === "object" && "output" in out && Object.keys(out).length <= 3) out = out.output;
        this._onReply(message_id, out, r.ok ? null : `http_${r.status}`, false);
        res = { output: out, error: r.ok ? null : `http_${r.status}` };
      } catch (e) { error_code = e.name === "TimeoutError" ? "timeout" : "unreachable"; res = null; }
    } else {
      const p = new Promise((resolve) => this.pending.set(message_id, resolve));
      this.inbox.push(msg);
      res = await Promise.race([p, sleep(timeoutMs2 + 1000).then(() => null)]);
      attempts = msg.attempts;
      if (!res) {
        error_code = msg.handed_at ? "timeout" : "not_collected"; this.pending.delete(message_id);
        this.inbox.log(error_code === "timeout"
          ? `✗ timeout: ${tool} ${message_id} was handed to your worker${msg.acked ? " and acked" : " but never acked"}, and no reply came within ${this.cfg.endpoint.reply_timeout_s}s`
          : `✗ not collected: nobody took ${tool} ${message_id} from the inbox within ${this.cfg.endpoint.reply_timeout_s}s (is the worker polling endpoint_inbox_next?)`);
      }
    }
    const latency_ms = Date.now() - t0;
    const out = res?.output ?? null;
    const ok = !!res && !res.error && out !== null && typeof out === "object";
    if (!error_code && res?.error) error_code = String(res.error);
    if (res && latency_ms > (tool === "describe" ? 5000 : timeoutMs)) res.late = true;
    const ans = { attempts, error_code, http_status, latency_ms, message_id, ok, output: out, output_bytes: out ? JSON.stringify(out).length : 0, output_sha256: out ? sha256(out) : null, pending: !!(out && (out.pending === true)), served_by_version: out?.served_by_version ?? null, tool };
    this.log.emit("endpoint.answered", "endpoint-client", ans);
    const rec = { message_id, tool, args, item, purpose, idempotency_key, at: this.state.now, latency_ms, ok, error_code, output: out, in_time: !!res && !res.late };
    if (tool === "submit_order" && out?.product_id && !(rawArgs?.kind === "change")) this.productId = out.product_id;
    rec.args = { ...args, request_id: args.request_id ?? rawArgs?.request_id, ticket_id: rawArgs?.ticket_id };
    if (purpose === "driver") this.deliveries.push(rec);
    return rec;
  }

  async waitFor(pred, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (pred()) return true; await sleep(200); } return pred(); }

  async run(onLine = () => {}) {
    const st = this.state, L = this.log, cfg = this.cfg, C = this.client;
    L.emit("run.started", "engine", { client: C.id, client_name: C.name, ai_mode: "local", solver_kind: "agent", world_seed: cfg.world.seed, start_iso: cfg.world.start_iso, note: "sim-hours-local, not the real service" });
    L.emit("beat.fired", "engine", { beat_id: "b-page" });
    L.emit("phase.entered", "engine", { from_phase: null, iteration: 1, phase: "order" });
    onLine("Order phase: waiting for your harness to collect submit_order…");
    if (cfg.endpoint.mode === "relay") {
      const ok = await this.waitFor(() => this.inbox.lastPoll > 0, cfg.endpoint.connect_timeout_s * 1000);
      if (!ok) onLine(`No relay poll after ${cfg.endpoint.connect_timeout_s}s. Sending anyway.`);
    }
    L.emit("driver.planned", "engine", { driver: "order", first_at_virtual_ms: 0, items: 1, iteration: 1, last_at_virtual_ms: 0, phase: "order" });
    // orderOverride: an order handed in from outside (operator mode passes a pilot order here as a Factory v1 order)
    const orderArgs = { ...this.client.orderArgs(), ...(this.orderOverride ?? {}) };
    const orderRec = await this.send("submit_order", orderArgs, { driver: "order", iteration: 1, n: 1, phase: "order" });
    this.orderRec = orderRec;
    this.onProgress?.("order", orderRec);
    L.emit("driver.drained", "engine", { delivered: orderRec.ok ? 1 : 0, driver: "order", iteration: 1, missed: orderRec.ok ? 0 : 1, phase: "order" });
    onLine(`submit_order answered (ok=${orderRec.ok}). Waiting for a release (mark_build_complete or record_artifact)…`);
    await this.waitFor(() => st.releases.length > 0, cfg.engine.build_timeout_s * 1000);
    if (!st.releases.length) onLine("No release recorded; going on to acceptance anyway (outcomes will still be graded).");
    this.onProgress?.("release", st.releases.at(-1) ?? null);
    L.emit("phase.exited", "engine", { exit: 0, iteration: 1, phase: "order", to: "acceptance" });
    st.currentPhase = "acceptance";
    st.now = Math.max(st.now, C.ACCEPTANCE_AT);
    L.emit("phase.entered", "engine", { from_phase: "order", iteration: 1, phase: "acceptance" });

    const faults = [...C.FAULTS_AT];
    const fire = (upto) => { while (faults.length && faults[0] <= upto) { const at = faults.shift(); const save = st.now; st.now = Math.max(st.now, at); L.emit("fault.injected", "engine", C.faultInfo(at)); st.now = save; } };
    fire(C.ACCEPTANCE_AT);
    const items = this.world.items;
    for (const p of C.DRIVER_PLAN) {
      const mine = items.filter((i) => i.driver === p.driver);
      L.emit("driver.planned", "engine", { driver: p.driver, first_at_virtual_ms: mine[0]?.at ?? p.first, items: mine.length, iteration: 1, last_at_virtual_ms: mine.at(-1)?.at ?? p.last, phase: "acceptance" });
    }
    const left = Object.fromEntries(C.DRIVER_PLAN.map((p) => [p.driver, items.filter((i) => i.driver === p.driver).length]));
    const missed = Object.fromEntries(C.DRIVER_PLAN.map((p) => [p.driver, 0]));
    let idx = 0, done = 0;
    while (idx < items.length) {
      const at = items[idx].at; const group = [];
      while (idx < items.length && items[idx].at === at) group.push(items[idx++]);
      fire(at);
      if (st.now < at) st.now = at;
      this.notifyApprovals();
      const relBefore = st.releases.length;
      const recs = await Promise.all(group.map((it) => {
        const item = { driver: it.driver, iteration: 1, n: it.n, phase: "acceptance" };
        const idem = it.redelivery_of ? this.deliveries.find((d) => d.args.request_id === it.redelivery_of && d.item.driver === "shift")?.idempotency_key : null;
        return this.send(it.tool, it.args, item, "driver", idem).then((r) => { r.case_id = it.case_id; r.redelivery_of = it.redelivery_of ?? null; return r; });
      }));
      for (const [i, it] of group.entries()) {
        if (!recs[i].ok) missed[it.driver]++;
        if (it.driver === "change-order") {
          st.changeAt = it.at; this.changeRec = recs[i];
          onLine("Change order delivered. Waiting for a new release…");
          await this.waitFor(() => st.releases.length > relBefore, cfg.engine.change_build_timeout_s * 1000);
        }
        if (--left[it.driver] === 0) L.emit("driver.drained", "engine", { delivered: items.filter((x) => x.driver === it.driver).length - missed[it.driver], driver: it.driver, iteration: 1, missed: missed[it.driver], phase: "acceptance" });
      }
      done += group.length;
      if (done % 25 < group.length) onLine(`${done}/${items.length} delivered, virtual ${L.events.at(-1).t}`);
      if (cfg.engine.pace_ms) await sleep(cfg.engine.pace_ms);
    }
    st.now = Math.max(st.now, items.at(-1)?.at ?? st.now); this.notifyApprovals();
    // Give late or duplicate replies and webhooks a moment to land before grading.
    await sleep(500);
    L.emit("phase.exited", "engine", { exit: 0, iteration: 1, phase: "acceptance", to: "grading" });
    st.currentPhase = "grading";
    L.emit("phase.entered", "engine", { from_phase: "acceptance", iteration: 1, phase: "grading" });
    L.emit("run.ended", "engine", { status: "closed" });
    const g = grade(this);
    L.emit("grade.emitted", "grader:grader", g.summary);
    writeFileSync(`${this.dir}/grade.json`, JSON.stringify(g, null, 2));
    this.debriefMd = renderReport(g, this); this.finished = true;
    writeFileSync(`${this.dir}/debrief.md`, this.debriefMd);
    this.onProgress?.("done", g);
    return g;
  }
}
