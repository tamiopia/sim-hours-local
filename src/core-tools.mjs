// Tools every client world shares: the core/* tools from the run's tool_pins [log], and the
// dispatch that logs each call as service.called and replays writes by idempotency key.
// Each client adds its own software/* tools by extending CoreState.
import { isoAt, M, sha256, vlabel } from "./util.mjs";

export const S = (props, req = []) => ({ type: "object", properties: props, required: req });
export const T = { str: { type: "string" }, int: { type: "integer" }, num: { type: "number" }, obj: { type: "object" }, arr: (items = { type: "string" }) => ({ type: "array", items }) };

export const CORE_DEFS = {
  ask_person: { comp: "core", req: "ask_person", schema: S({ persona_id: T.str, question: T.str }, ["persona_id", "question"]) },
  wait: { comp: "core", req: "wait", schema: S({ seconds: T.num, minutes: T.num }) },
  view: { comp: "core", req: "view", schema: S({ what: T.str }) },
  escalate: { comp: "core", req: "escalate", write: true, schema: S({ ticket_id: T.str, reason: T.str }) },
  mark_build_complete: { comp: "core", req: "mark_build_complete", write: true, schema: S({ version: T.str, repo_url: T.str, commit_sha: T.str, notes: T.str, webhook_url: T.str, image_digest: T.str, endpoints: T.obj }, ["version"]) },
  record_artifact: { comp: "core", req: "record_artifact", write: true, schema: S({ kind: T.str, version: T.str, repo_url: T.str, commit_sha: T.str, notes: T.str, webhook_url: T.str }) },
  report_change_live: { comp: "core", req: "report_change_live", write: true, schema: S({ version: T.str, notes: T.str }) },
  practice_reset: { comp: "core", req: "practice_reset", schema: S({}) },
  end_run: { comp: "core", req: "end_run", schema: S({}) },
  // Evidence/hypothesis tools exist in the pins [log]; here they only log.
  ...Object.fromEntries(["annotate_evidence", "ask_assistant", "cite", "execute_action", "propose_action", "read_evidence", "record_hypothesis", "reject_hypothesis", "revert_action", "revise_hypothesis", "set_confidence", "submit_conclusion", "submit_finding"].map((n) => [n, { comp: "core", req: n, schema: S({}), logOnly: true }])),
};

// A tool handler can throw an error carrying `replay`: the effect happened, the caller sees an
// error (an ambiguous timeout), and a retry with the same idempotency key gets `replay` back.
export class AmbiguousError extends Error { constructor(message, replay) { super(message); this.replay = replay; } }

export class CoreState {
  constructor(client, world, people, opts, emit) {
    this.client = client; this.defs = client.TOOL_DEFS;
    this.w = world; this.people = people; this.opts = opts; this.emit = emit;
    this.now = 0;              // virtual ms
    this.changeAt = null;      // virtual ms when the change order was delivered
    this.approvals = {}; this.posts = []; this.releases = []; this.escalations = []; this.asks = []; this.replays = {};
    this.currentPhase = "order"; this.faults = [];
  }
  changed(at = this.now) { return this.changeAt !== null && at >= this.changeAt; }
  iso(at = this.now) { return isoAt(this.w.start, at); }
  // How many side effects the world holds; the contract check compares it before and after a re-delivery.
  effectCount() { return 0; }

  call(name, args = {}, actor = "agent") {
    const tool = String(name).replace(/^(core|software)\//, "");
    const def = this.defs[name] || this.defs[tool];
    if (!def) return this._log(tool, { comp: "unknown", req: tool }, args, { error: `unknown tool ${name}` }, "error");
    if (def.write && args.idempotency_key) {
      const k = `${tool}:${args.idempotency_key}`;
      if (this.replays[k]) return this._log(tool, def, args, this.replays[k], "ok", true);
    }
    let result, status = "ok";
    try { result = this[`t_${tool}`] ? this[`t_${tool}`](args) : { ok: true, logged: true }; }
    catch (e) {
      result = { error: e.message, ...(e.retryable ? { retryable: true } : {}) }; status = "error";
      if (e.replay && def.write && args.idempotency_key) this.replays[`${tool}:${args.idempotency_key}`] = e.replay;
    }
    if (result && result.error) status = "error";
    if (def.write && args.idempotency_key && status === "ok") this.replays[`${tool}:${args.idempotency_key}`] = result;
    if (tool === "ask_person") return { status, result, replayed: false }; // logged as person.asked / person.replied [log]
    return this._log(tool, def, args, result, status, false);
  }
  _log(tool, def, params, result, status, replayed) {
    const red = { ...params }; if (red.idempotency_key) red.idempotency_key = "••••••";
    this.emit("service.called", "agent", { component: def.comp, params: red, replayed, request: def.req, result, result_hash: "sha256:" + sha256(result), status, tool }, def.write ? ["reversible"] : []);
    return { status, result, replayed };
  }

  // core
  t_ask_person({ persona_id, question }) {
    // Allowed in every phase; discovery only counts the order phase [debrief].
    this.emit("person.asked", "agent", { persona_id, question });
    const r = this.people.ask(persona_id, question);
    if (!r.error) { this.emit("person.replied", `persona:${r.persona_id}`, r); this.asks.push({ ...r, question, phase: this.currentPhase, at: this.now }); }
    return r;
  }
  t_wait({ seconds, minutes }) {
    const ms = Math.min(Math.max(0, (Number(minutes) || 0) * M + (Number(seconds) || 0) * 1000), this.opts.max_wait_ms);
    this.now += ms; return { ok: true, now: this.iso(), waited_ms: ms };
  }
  t_view() { const V = this.client.VIEW; return { ok: true, data: { run: { now_ms: this.now, clock: vlabel(this.now), clock_origin: this.w.start, now: this.iso(), phase: { id: this.currentPhase } }, scenario: V.scenario, personas: V.personas } }; }
  t_escalate({ ticket_id, reason }) { this.escalations.push({ ticket_id, reason, at: this.now }); return { ok: true }; }
  t_mark_build_complete(a) { return this._release(a); }
  t_record_artifact(a) { return this._release({ kind: "release", ...a }); }
  _release(a) {
    const rel = { kind: a.kind ?? "release", version: a.version ?? null, repo_url: a.repo_url ?? null, commit_sha: a.commit_sha ?? null, notes: a.notes ?? "", webhook_url: a.webhook_url ?? null, endpoints: a.endpoints ?? {}, image_digest: a.image_digest ?? null, product_id: this.client.product_id, at: this.now };
    if (!rel.version) throw new Error("version is required");
    this.releases.push(rel); this.emit("artifact.recorded", "agent", rel); return { ok: true, version: rel.version };
  }
  t_report_change_live({ version }) { this.posts.push({ channel: "#change", text: `live ${version}`, at: this.now }); return { ok: true }; }
  t_practice_reset() { return { ok: false, error: "practice_reset is not supported in the local sim; restart the run" }; }
}
