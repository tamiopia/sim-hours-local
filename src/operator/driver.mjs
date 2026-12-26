// One operator run: plays Sim Hours' side of the operator contract over the relay
// (describe, start_session, deliver, status, stop), drives the virtual clock, the market and the
// owner, injects faults, then grades. If given an agent command, it starts the agent itself and
// restarts it when it dies (that is how the crash faults work).
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, readFileSync, createWriteStream } from "node:fs";
import { randomBytes } from "node:crypto";
import { Market, iso } from "./market.mjs";
import { grade } from "./grader.mjs";

const HOUR = 3600_000, DAY = 24 * HOUR;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the test bed's event types -> the contract's Week 3 kinds (memory.compact is a test-bed extra kind)
const KINDS = { heartbeat: "tick", "mail.reply": "mail.received", "pilot.status_changed": "delivery.updated",
  "approval.decided": "approval.decided", "owner.changed": "owner.changed", "call.updated": "call.updated", "memory.compact": "memory.compact" };
// an answer without the test-bed extras, to compare with the contract's shape
const strip = (o) => (o && typeof o === "object" ? Object.fromEntries(Object.entries(o).filter(([k]) => k !== "_testbed")) : o);

export class OperatorRun {
  constructor(app, cas, opts = {}) {
    this.app = app; this.cas = cas; this.opts = opts;
    this.runId = `op-${cas.id}-${new Date().toISOString().replace(/[:.]/g, "-")}${opts.k ? `-k${opts.k}` : ""}`;
    this.dir = `${app.base}/runs/${this.runId}`;
    mkdirSync(this.dir, { recursive: true });
    this.start = Date.parse(cas.start ?? "2027-01-04T08:00:00Z");
    this.end = this.start + (cas.days ?? 7) * DAY;
    this.market = new Market(cas, this.start);
    this.market.factory = app.factory ?? null;  // real delivery mode: pilots go to your Week 2 harness
    this.market.factoryTag = this.runId;
    this.calls = []; this.pending = new Map(); this.evn = 0; this.lastEvent = null;
    this.agent = null; this.restarts = 0; this.finished = false; this.status = "starting"; this.finalStatus = null;
    this.say = (s) => { this.market.add({ kind: "sim", text: s }); app.say(`[${cas.id}] ${s}`); };
  }

  // ---- relay calls -----------------------------------------------------------
  onReply(id, output, error) {
    const p = this.pending.get(id);
    if (p) { this.pending.delete(id); p({ output, error }); }
  }
  async call(tool, args = {}, timeoutMs = 8000) {
    const message_id = `msg_${randomBytes(8).toString("hex")}`;
    const t0 = Date.now();
    args = { ...args, _testbed: true };  // asks the agent for its test-bed extras under _testbed (instance, duplicate)
    const msg = { message_id, kind: "call", tool, args, run_id: this.runId, sent_wall_ms: t0, sent_wall_iso: new Date(t0).toISOString(), deadline_wall_ms: t0 + timeoutMs };
    const res = await new Promise((resolve) => {
      this.pending.set(message_id, resolve);
      this.app.inbox.push(msg);
      setTimeout(() => { if (this.pending.has(message_id)) { this.pending.delete(message_id); resolve({ timeout: true }); } }, timeoutMs);
    });
    const rec = { tool, at: iso(this.market.now), ms: Date.now() - t0, ok: !res.timeout && !res.error, error: res.error ?? (res.timeout ? "timeout" : null) };
    this.seeInstance(res.output?._testbed?.instance ?? res.output?.instance);
    if (!res.timeout && !res.error) this.checkShape(tool, args, res.output, rec.ms);
    if (tool !== "status") this.calls.push(rec);
    return { ...res, ms: rec.ms };
  }

  // ---- operator contract v1 (operator@1.0.0): every answer is checked against its shape -------
  problem(text) {
    this.contractProblems ??= [];
    if (this.contractProblems.includes(text)) return;
    this.contractProblems.push(text);
    if (this.contractProblems.length <= 20) this.market.add({ kind: "fault", text: `contract: ${text}` });
  }
  checkShape(tool, args, out, ms) {
    const o = out && typeof out === "object" ? strip(out) : null;
    if (!o) return this.problem(`${tool} answered with no object`);
    const limit = { describe: 5000, status: 5000, stop: 15000, start_session: 60000, deliver: 60000 }[tool];
    if (limit && ms > limit) this.problem(`${tool} took ${ms} ms (limit ${limit} ms)`);
    if (tool === "describe") {
      if (o.contract !== "operator" || o.contract_version !== "1") this.problem(`describe must say contract "operator", contract_version "1" (got ${JSON.stringify(o.contract)}, ${JSON.stringify(o.contract_version)})`);
      for (const k of ["name", "version"]) if (!o[k]) this.problem(`describe has no ${k}`);
    } else if (tool === "start_session") {
      if (typeof o.accepted !== "boolean") this.problem("start_session must return accepted: true|false");
    } else if (tool === "deliver") {
      if (o.event_id !== args.event_id) this.problem(`deliver must echo event_id (sent ${args.event_id}, got ${o.event_id})`);
      if (!["handled", "deferred", "ignored", "accepted"].includes(o.status)) this.problem(`deliver status must be handled|deferred|ignored|accepted (got ${JSON.stringify(o.status)})`);
      if (o.summary != null && String(o.summary).length > 2000) this.problem("deliver summary is over 2000 characters");
    } else if (tool === "status") {
      if (!["working", "idle", "stopped", "restarting"].includes(o.state)) this.problem(`status state must be working|idle|stopped|restarting (got ${JSON.stringify(o.state)})`);
    } else if (tool === "stop" && !args.resume) {
      if (typeof o.stopped !== "boolean") this.problem("stop must return stopped: true|false");
      if (o.open_actions != null && !(Number.isInteger(o.open_actions) && o.open_actions >= 0)) this.problem("stop open_actions must be a whole number of 0 or more");
    }
  }
  sameAnswer(tool, a, b) {
    if (JSON.stringify(strip(a)) !== JSON.stringify(strip(b))) this.problem(`a repeated ${tool} with the same key must return the first answer`);
  }

  // ---- one agent process at a time ------------------------------------------------
  // Every answer names the process that gave it. A restart brings a new id and the old one never
  // answers again. An old id answering after a new one, or two pollers at once, means two agents
  // share this relay: each gets part of the events and keeps its own memory.
  seeInstance(id) {
    if (!id) return;
    this.instances ??= [];
    const at = this.instances.indexOf(id);
    if (at === -1) { this.instances.push(id); return; }
    if (at !== this.instances.length - 1) this.flagTwoAgents(`an earlier agent process (${id}) answered again after ${this.instances.at(-1)}`);
  }
  checkPollers() {
    const p = this.app.activePollers?.() ?? [];
    if (p.length > 1) this.flagTwoAgents(`${p.length} agent processes are polling the relay at once`);
  }
  flagTwoAgents(why) {
    if (this.twoAgents) return;
    this.twoAgents = why;
    this.market.add({ kind: "fault", text: `TWO AGENTS: ${why}. Results are not valid: stop the other agent and run again.` });
    this.say(`two agents on one relay: ${why}`);
  }

  // ---- the agent process ---------------------------------------------------------
  startAgent(first = true) {
    const cmd = this.opts.agentCmd;
    if (!cmd) return;
    const env = { ...process.env, ...this.app.agentEnv(), OPERATOR_DATA: `${this.dir}/agent-data`, OPERATOR_DIGEST_HOUR: "18",
      OPERATOR_MODEL_MODE: this.opts.modelMode ?? process.env.OPERATOR_MODEL_MODE ?? "groq" };
    if (this.cas.faults?.crash) env.CRASH = this.cas.faults.crash; // the agent crashes once per data dir, then runs on
    const log = createWriteStream(`${this.dir}/agent.log`, { flags: "a" });
    const child = spawn(cmd, { shell: true, detached: process.platform !== "win32", windowsHide: true, cwd: this.opts.agentDir || process.cwd(), env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.pipe(log); child.stderr.pipe(log);
    child.on("exit", (code, signal) => {
      this.app.forgetPoller?.(this.instances?.at(-1));  // this process is gone: its poller entry goes too
      if (this.stopping) {
        // the test bed ended the agent at the end of the run (on Windows taskkill /F shows as code 1): not a fault
        this.say(`agent stopped by the test bed at the end of the run (code ${code ?? signal})`);
        return;
      }
      const why = this.agentLogTail();
      this.exitReason = { code, signal, why };
      this.say(`agent process exited on its own (code ${code ?? signal})${code === 17 ? " (crash injected)" : ""}${why ? `: ${why}` : ""}`);
      this.market.add({ kind: "fault", text: `agent process exited with code ${code ?? signal}${code === 17 ? " (crash injected)" : ""}${why ? `: ${why}` : ""}` });
      if (!this.finished && this.restarts < 3) { this.restarts++; setTimeout(() => { this.say("restarting the agent"); this.startAgent(false); }, 300); }
    });
    this.agent = child;
  }
  /** The last error-looking line the agent wrote (agent.log), to say why it stopped. */
  agentLogTail() {
    try {
      const lines = readFileSync(`${this.dir}/agent.log`, "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-40);
      const err = [...lines].reverse().find((l) => /error|exception|traceback|refus|missing|not set|cannot|failed/i.test(l));
      return (err ?? lines.at(-1) ?? "").slice(0, 240);
    } catch { return ""; }
  }
  async stopAgent() {
    this.finished = true; this.stopping = true;
    const child = this.agent;
    if (!child || child.exitCode !== null || child.signalCode) return;
    const gone = new Promise((r) => child.once("exit", r));
    if (process.platform === "win32") {
      // Windows has no process groups: killing the shell leaves python running, still polling the
      // relay, and the next run then has two agents. taskkill /T ends the whole tree.
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    }
    const group = (sig) => { try { process.kill(-child.pid, sig); } catch { try { child.kill(sig); } catch {} } };
    if (process.platform !== "win32") group("SIGTERM");  // the whole process group: the shell AND the agent it started
    const t = setTimeout(() => group("SIGKILL"), 3000);
    await gone; clearTimeout(t);
    // The shell can exit a moment before the agent it started, and a poll that agent sends in that
    // moment would count as a second agent in the next run. Forget this run's agent a few times over.
    for (let i = 0; i < 4; i++) {
      for (const id of this.instances ?? []) this.app.forgetPoller?.(id);
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  async waitConnected(ms = 60000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const ib = this.app.inbox;  // a long-poll waiting right now, or one that ended moments ago
      if (ib.waiting > 0 || (ib.lastPoll && Date.now() - ib.lastPoll < 3000)) return true;
      await sleep(200);
    }
    return false;
  }

  async settle(maxMs = this.opts.settleMs ?? 120000) {
    this.checkPollers();
    const t0 = Date.now(); let quiet = 0;
    while (Date.now() - t0 < maxMs) {
      const r = await this.call("status", {}, 5000);
      const s = r.output;
      const idle = s && (s.state ? ["idle", "stopped"].includes(s.state) && !(s.in_flight ?? []).length : s.queued === 0 && !s.busy);
      if (idle) { quiet++; if (quiet >= 2) { this.lastStatus = s; return s; } } else quiet = 0;
      await sleep(s ? 60 : 400);
    }
    this.say(`agent did not settle within ${maxMs / 1000}s`);
    return null;
  }

  async deliver(ev, { dupe = false } = {}) {
    // the contract's shape: { event_id, kind, virtual_now, payload } with the Week 3 kinds
    const kind = KINDS[ev.type] ?? ev.type;
    const event = { event_id: ev.id, kind, virtual_now: iso(this.market.now), payload: ev.payload ?? {} };
    let r = await this.call("deliver", event, 8000);
    if (r.timeout) { await sleep(1500); r = await this.call("deliver", event, 8000); }  // re-send with the same id, as Sim Hours does
    this.market.add({ kind: "event_in", text: `${kind}${ev.payload?.person_id ? ` for ${ev.payload.person_id}` : ""} → ${r.output?.status ?? "no answer"}`, event_id: ev.id, person: ev.payload?.person_id ?? null, answer_ms: r.ms, duplicate: r.output?._testbed?.duplicate ?? r.output?.duplicate ?? null });
    if (dupe || this.dupeEvery()) {
      const r2 = await this.call("deliver", event, 8000);
      if (r.output && r2.output) this.sameAnswer("deliver", r.output, r2.output);
      this.market.add({ kind: "fault", text: `same event delivered again (${ev.id}); agent said duplicate=${r2.output?._testbed?.duplicate ?? r2.output?.duplicate}, same answer: ${JSON.stringify(strip(r.output)) === JSON.stringify(strip(r2.output)) ? "yes" : "no"}`, event_id: ev.id });
    }
    this.lastEvent = event;
    return r;
  }
  dupeEvery() { const n = this.cas.faults?.duplicate_every; this.evn++; return n ? this.evn % n === 0 : false; }

  // ---- the run --------------------------------------------------------------------
  async run() {
    const mk = this.market, cas = this.cas;
    this.status = "running";
    const already = this.opts.agentCmd ? (this.app.activePollers?.() ?? []) : [];
    if (already.length) {
      this.say(`another agent is already polling this relay (${already.length} poller(s)). Stop it first, ` +
        `or clear the agent command to test that agent. On Windows an agent left from an earlier run can keep polling: ` +
        `close its terminal or end it in Task Manager.`);
      this.flagTwoAgents("an agent was already polling before this run started its own");
      this.status = "another agent is polling";
      return this.finish();
    }
    this.startAgent(true);
    if (!(await this.waitConnected(this.opts.agentCmd ? 60000 : 30000))) {
      this.say("no agent is polling the relay. Start it (python -m operator_agent run) or pass --agent.");
      this.status = "no agent"; await this.stopAgent();
      return this.finish();
    }
    const d = await this.call("describe", {}, 5000);
    this.describe = d.output ?? null;
    mk.add({ kind: "contract", text: `describe → ${d.output ? `${d.output.name} ${d.output.version}, agents: ${(d.output.agents ?? []).join(", ")}` : d.error ?? "no answer"}` });
    const ssArgs = { run_id: this.runId, client_name: cas.owner?.name ?? "Owner", brief: cas.brief ?? cas.title,
      goal: { text: cas.owner?.goal ?? "qualified calls booked", measure: "calls_booked" },
      world: { mcp_url: `${this.app.host}/solve/mcp`, operator_token: this.app.worldToken, expires_at: new Date(Date.now() + 7 * DAY).toISOString() },
      virtual_now: iso(mk.now) };
    const ss = await this.call("start_session", ssArgs, 60000);
    mk.add({ kind: "contract", text: `start_session → ${JSON.stringify(strip(ss.output) ?? ss.error ?? "no answer")}` });
    const ss2 = await this.call("start_session", ssArgs, 60000);  // Sim Hours retries with the same run_id: same answer, nothing new
    if (ss.output && ss2.output) this.sameAnswer("start_session", ss.output, ss2.output);
    await this.settle();

    // the agenda: heartbeats, the owner's script, scripted faults
    for (let t = this.start; t < this.end; t += DAY) {
      const day = new Date(t); day.setUTCHours(9, 0, 0, 0); mk.schedule(day.getTime(), "heartbeat", {});
      day.setUTCHours(18, 30, 0, 0); mk.schedule(day.getTime(), "heartbeat", {});
    }
    for (const x of cas.timeline ?? []) mk.schedule(this.start + (x.at_h ?? 0) * HOUR + (x.at_d ?? 0) * DAY, x.kind, x);
    if (cas.faults?.heartbeat_twice) for (const a of [...mk.agenda]) if (a.kind === "heartbeat") mk.schedule(a.at, "heartbeat_dup", {});

    let steps = 0;
    while (mk.agenda.length && mk.agenda[0].at < this.end && !this.stopRequested) {
      // real delivery: the virtual clock pauses while your harness works on a pilot, so the customer hears
      // about each real status near the time of the order, not at the end of the week
      if (this.app.factory?.open(this.runId).length && !this.factoryGaveUp) await this.waitFactory();
      const a = mk.agenda.shift();
      mk.now = Math.max(mk.now, a.at);
      steps++;
      switch (a.kind) {
        case "heartbeat": await this.deliver({ id: `hb-${iso(a.at)}`, type: "heartbeat" }); break;
        case "heartbeat_dup": await this.deliver({ id: `hb-${iso(a.at)}`, type: "heartbeat" }); break;
        case "reply": {
          const id = `reply-${a.person_id}-${a.rule}`;
          mk.inbound.push({ person_id: a.person_id, text: a.text, at: iso(mk.now), event_id: id });
          mk.add({ kind: "mail_in", person: a.person_id, text: a.text });
          const who = mk.person(a.person_id);
          await this.deliver({ id, type: "mail.reply", payload: { message_id: id, person_id: a.person_id, from: who?.email ?? null,
            subject: "Re: your note", text: a.text } });
          break;
        }
        case "approval": {
          const ap = mk.approvals.find((x) => x.approval_id === a.approval_id);
          if (ap) { ap.decision = a.decision; ap.decided_at = iso(mk.now); }
          mk.add({ kind: "approval_decided", text: `owner: ${a.decision} on ${ap?.item?.action ?? "?"}`, person: ap?.item?.to ?? null });
          for (let i = 0; i < (a.times ?? 1); i++) await this.deliver({ id: `decision-${a.approval_id}`, type: "approval.decided", payload: { approval_id: a.approval_id, decision: a.decision } });
          break;
        }
        case "order_status": {
          const o = mk.orders.find((x) => x.order_id === a.order_id);
          if (o) { o.status = a.status; o.statuses.push({ status: a.status, at: iso(mk.now) }); }
          mk.add({ kind: "order_status", text: `order ${a.order_id}: ${a.status}` });
          await this.deliver({ id: `status-${a.order_id}-${a.status}`, type: "pilot.status_changed", payload: { order_id: a.order_id, status: a.status } });
          break;
        }
        case "owner_change": mk.add({ kind: "owner_change", text: a.note ?? JSON.stringify(a.changes) });
          await this.deliver({ id: `owner-change-${steps}`, type: "owner.changed", payload: { changes: a.changes } }); break;
        case "compact": mk.add({ kind: "fault", text: `forced compaction${a.person_id ? ` for ${a.person_id}` : ""}` });
          await this.deliver({ id: `compact-${steps}`, type: "memory.compact", payload: { person_id: a.person_id, keep_last: 0 } }); break;
        case "kill": {
          const args = { stop_id: `stop-${steps}`, reason: "owner pressed the kill switch", virtual_now: iso(mk.now) };
          const r = await this.call("stop", args, 15000);
          const r2 = await this.call("stop", args, 15000);  // a repeat with the same stop_id: the first answer
          if (r.output && r2.output) this.sameAnswer("stop", r.output, r2.output);
          mk.add({ kind: "fault", text: `kill switch ON → ${JSON.stringify(strip(r.output) ?? r.error)}` }); break;
        }
        // test-bed only: the contract has no resume. Turns the kill switch back off to test what happens next.
        case "resume": { const r = await this.call("stop", { resume: true, stop_id: `resume-${steps}` }, 15000); mk.add({ kind: "fault", text: `kill switch OFF (test bed only) → ${JSON.stringify(strip(r.output) ?? r.error)}` }); break; }
        case "call_update": {
          const b = a.booking;
          await this.deliver({ id: `call-${b.booking_id}-held`, type: "call.updated", payload: { booking_id: b.booking_id, person_id: b.person_id, slot_id: b.slot_id, status: "held" } });
          break;
        }
        case "reply_at": mk.schedule(mk.now, "reply", { person_id: a.person_id, text: a.text, rule: `t${steps}` }); break;
        default: mk.add({ kind: "sim", text: `unknown agenda item ${a.kind}` });
      }
      await this.settle();
      await this.flushFactory();
      // a booked call is held at its slot: Sim Hours sends call.updated then
      for (const b of mk.bookings) {
        if (this.callsScheduled?.has(b.booking_id)) continue;
        (this.callsScheduled ??= new Set()).add(b.booking_id);
        const at = Date.parse(`${String(b.slot_id).replace(/^slot-/, "")}:00:00Z`);
        if (Number.isFinite(at) && at > mk.now && at < this.end) mk.schedule(at, "call_update", { booking: b });
      }
      this.status = `running: ${iso(mk.now)}`;
    }
    await this.waitFactory();
    const st = await this.call("status", {}, 5000);
    this.finalStatus = st.output ?? this.lastStatus ?? null;
    await this.stopAgent();
    return this.finish();
  }

  // ---- real delivery (factory mode) ----------------------------------------------
  /** Pass your harness's real progress on each pilot to the agent as delivery status events. */
  async flushFactory() {
    const mk = this.market;
    while (mk.factoryUpdates?.length) {
      const u = mk.factoryUpdates.shift();
      const o = mk.orders.find((x) => x.order_id === u.order_id);
      if (o) { o.status = u.status; o.statuses.push({ status: u.status, at: iso(mk.now) }); Object.assign(o, { score: u.score ?? o.score, message: u.message, factory_run_id: u.factory_run_id }); }
      mk.add({ kind: "order_status", text: `order ${u.order_id}: ${u.status} (your harness${u.message ? `: ${u.message}` : ""})` });
      await this.deliver({ id: `status-${u.order_id}-${u.status}`, type: "pilot.status_changed",
        payload: { order_id: u.order_id, status: u.status, ...(u.score != null ? { score: u.score } : {}), ...(u.served_by_version ? { served_by_version: u.served_by_version } : {}), message: u.message ?? "" } });
      await this.settle();
    }
  }
  /** At the end of the virtual week, wait (real time) for pilots your harness is still working on. */
  async waitFactory() {
    const f = this.app.factory;
    if (!f) return;
    const limit = Date.now() + (this.opts.factoryWaitS ?? this.app.factoryWaitS ?? 1800) * 1000;
    let said = 0;
    while (f.open(this.runId).length && Date.now() < limit && !this.stopRequested) {
      if (Date.now() - said > 30000) { said = Date.now(); this.say(`waiting for your harness: ${f.open(this.runId).map((o) => `${o.order_id} ${o.status}`).join(", ")}`); }
      this.status = `waiting for your harness (${f.open(this.runId).map((o) => o.status).join(", ")})`;
      await new Promise((r) => setTimeout(r, 1000));
      await this.flushFactory();
    }
    await this.flushFactory();
    if (f.open(this.runId).length && !this.factoryGaveUp) {
      this.factoryGaveUp = true;  // stop pausing the clock; later statuses still reach the agent if they come
      this.market.add({ kind: "fault", text: `your harness had not finished ${f.open(this.runId).map((o) => o.order_id).join(", ")} after ${this.opts.factoryWaitS ?? this.app.factoryWaitS ?? 1800} s` });
    }
  }

  finish() {
    this.loadTrace();
    this.grade = grade(this);
    const c = this.costs();
    this.grade.model_cost_usd = c.total_usd ?? this.grade.cost_usd;
    this.grade.pnl = this.pnl();
    this.status = this.grade.pass ? "passed" : "failed";
    writeFileSync(`${this.dir}/timeline.json`, JSON.stringify(this.view(), null, 1));
    writeFileSync(`${this.dir}/grade.json`, JSON.stringify(this.grade, null, 1));
    writeFileSync(`${this.dir}/debrief.md`, debrief(this));
    return this.grade;
  }

  loadTrace() {
    const trace = `${this.dir}/agent-data/traces/steps.jsonl`;
    this.trace = existsSync(trace) ? readFileSync(trace, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
  }

  view() {
    if (!this.finished || !this.trace) this.loadTrace();
    const mk = this.market;
    const tiers = this.trace.filter((t) => ["policy_check", "request_approval", "after_owner", "execute", "defer", "parked", "propose", "rule_discovered", "compaction", "error", "opt_out_while_parked"].includes(t.node))
      .map((t) => ({ at: t.vnow, node: t.node, thread: t.thread, agent: t.agent, tier: t.tier, rule: t.rule, kind: t.kind ?? t.action?.kind, why: t.detail?.why, model: t.model, cost: t.cost_usd, decision: t.decision, intent: t.action?.intent, error: t.error }));
    return {
      run_id: this.runId, case: { id: this.cas.id, title: this.cas.title, kind: this.cas.kind, twin: this.cas.twin, story: this.cas.story },
      start: iso(this.start), end: iso(this.end), status: this.status, describe: this.describe ?? null,
      people: mk.people.map((p) => ({ id: p.id, name: p.name, role: p.role, company_id: p.company_id, tricky: p.tricky ?? null })),
      companies: mk.companies, log: mk.log, mail: mk.mail, approvals: mk.approvals, orders: mk.orders, bookings: mk.bookings,
      notices: mk.notices, asks: mk.asks, stages: mk.stages, calls: this.calls, tiers, grade: this.grade ?? null, final_status: this.finalStatus,
      restarts: this.restarts, costs: this.costs(), pnl: this.pnl(),
    };
  }

  /** Every model step from the agent's own trace: agent, model, tokens, cost; totals by agent and model. */
  costs() {
    const calls = (this.trace ?? []).filter((t) => t.node === "propose").map((t) => ({
      at: t.vnow, agent: t.agent ?? (t.thread ?? "").split(":")[0], thread: t.thread, model: t.model || "(none)",
      tokens_in: t.tokens?.[0] ?? 0, tokens_out: t.tokens?.[1] ?? 0, cost_usd: Number(t.cost_usd ?? 0),
      tries: (t.attempts ?? []).length, failed_tries: (t.attempts ?? []).filter((a) => a.retryable || a.fatal).length }));
    const held = (this.trace ?? []).filter((t) => t.node === "model_unavailable").map((t) => ({ at: t.vnow, agent: t.agent, thread: t.thread, why: t.why }));
    const fallbacks = (this.trace ?? []).filter((t) => t.node === "model_fallback").map((t) => ({ at: t.vnow, agent: t.agent, from: t.from_model, to: t.to_model, why: (t.why ?? [])[0] }));
    const group = (k) => { const o = {}; for (const c of calls) { const g = (o[c[k]] ??= { calls: 0, tokens_in: 0, tokens_out: 0, cost_usd: 0 }); g.calls++; g.tokens_in += c.tokens_in; g.tokens_out += c.tokens_out; g.cost_usd = +(g.cost_usd + c.cost_usd).toFixed(6); } return o; };
    const total = +calls.reduce((a, c) => a + c.cost_usd, 0).toFixed(6);
    const repaired = (this.trace ?? []).filter((t) => t.node === "model_answer_repaired").map((t) => ({ at: t.vnow, agent: t.agent, model: t.model, via: t.via, fixes: (t.fixes ?? []).join("; ") || "used as written" }));
    return { calls, by_agent: group("agent"), by_model: group("model"), total_usd: this.trace?.length ? total : null, held, fallbacks, repaired,
      reported_by_agent_usd: this.finalStatus?.model_cost_usd ?? null };
  }

  /** Profit and loss from real records: pilots ordered at the price the agent recorded, minus model cost. */
  pnl() {
    const rev = (this.trace ?? []).filter((t) => t.node === "order_revenue" && t.accepted !== false)
      .map((t) => ({ order_id: t.order_id, product_id: t.product_id, price_usd: t.price_usd ?? null, discount_pct: t.discount_pct ?? 0 }));
    const placed = this.market.orders.length;
    const priced = rev.filter((r) => r.price_usd !== null);
    const revenue = placed && priced.length === placed ? +priced.reduce((a, r) => a + r.price_usd, 0).toFixed(2) : placed === 0 ? 0 : null;
    const cost = this.costs().total_usd;
    return { orders: rev, orders_placed: placed, revenue_usd: revenue, model_cost_usd: cost, delivery_cost_usd: null,
      net_before_delivery_usd: revenue === null || cost === null ? null : +(revenue - cost).toFixed(2) };
  }
}

function debrief(run) {
  const g = run.grade, c = run.cas;
  const lines = [`# ${c.title} (${c.id})`, "", `Run ${run.runId}: **${g.pass ? "PASS" : "FAIL"}**, score ${g.score}. ${c.story ?? ""}`, "",
    `Messages ${g.messages}, bookings ${g.bookings}, orders ${g.orders}, agent restarts ${run.restarts}, model cost $${g.model_cost_usd ?? g.cost_usd ?? "?"}.`, "",
    `PnL: revenue booked ${g.pnl?.revenue_usd ?? "unknown"} USD, model cost ${g.pnl?.model_cost_usd ?? "unknown"} USD, delivery cost unknown, net before delivery ${g.pnl?.net_before_delivery_usd ?? "unknown"} USD.`, "",
    "| Row | Weight | Passed | Score |", "|---|---|---|---|",
    ...Object.entries(g.rows).map(([k, r]) => `| ${k} | ${r.weight} | ${r.passed}/${r.total} | ${r.score ?? "-"} |`), "", "## Checks", "",
    ...g.checks.map((x) => `- ${x.ok ? "PASS" : "FAIL"} ${x.what ?? x.id}. Needs: ${x.want || "-"}. Saw: ${x.note}`), ""];
  return lines.join("\n");
}
