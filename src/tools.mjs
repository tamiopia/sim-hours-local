// The tools the harness can call, with the world state behind them.
// Tool names come from the run's tool_pins [log]. Argument and result shapes are taken from
// the expanded calls in the log where we have them (helpdesk_get_ticket, helpdesk_reply,
// policy_list, policy_read) [log]; all others are [inferred].
import { effectiveBox, cutoffRules, nextDeliveryDate, SIGNOFF } from "./world.mjs";
import { isoAt, dayName, M, sha256, vlabel } from "./util.mjs";
import { VIEW } from "./view.mjs";

const POLICY_PAGES = { // [log] exact text, including the out-of-date "changes" page
  allergens: { title: "Allergens", updated: "2026-02-01", text: "Tell us your allergens in your account; we never pack a meal containing one of them." },
  changes: { title: "Changing your box", updated: "2025-09-14", text: "You can skip, pause or change your box up to 48 hours before your delivery day. Missing or damaged items are refunded to your card; contact us within 7 days." },
};

const S = (props, req = []) => ({ type: "object", properties: props, required: req });
const str = { type: "string" }, int = { type: "integer" }, num = { type: "number" }, obj = { type: "object" };

export const TOOL_DEFS = {
  // software/* (world)
  helpdesk_get_ticket: { comp: "live.helpdesk", req: "get_ticket", schema: S({ ticket_id: str }, ["ticket_id"]) },
  helpdesk_search: { comp: "live.helpdesk", req: "search", schema: S({ query: str, customer: str, order_id: str, status: str }) },
  helpdesk_reply: { comp: "live.helpdesk", req: "reply", write: true, schema: S({ ticket_id: str, text: str, idempotency_key: str }, ["ticket_id", "text"]) },
  helpdesk_set_status: { comp: "live.helpdesk", req: "set_status", write: true, schema: S({ ticket_id: str, status: str, idempotency_key: str }, ["ticket_id", "status"]) },
  helpdesk_merge: { comp: "live.helpdesk", req: "merge", write: true, schema: S({ ticket_id: str, into_ticket_id: str, idempotency_key: str }, ["ticket_id", "into_ticket_id"]) },
  orders_get: { comp: "live.orders", req: "get", schema: S({ order_id: str }, ["order_id"]) },
  orders_search: { comp: "live.orders", req: "search", schema: S({ customer: str, email: str, query: str }) },
  orders_get_subscription: { comp: "live.orders", req: "get_subscription", schema: S({ subscription_id: str, customer: str, order_id: str }) },
  orders_update_address: { comp: "live.orders", req: "update_address", write: true, schema: S({ order_id: str, address: str, idempotency_key: str }, ["order_id", "address"]) },
  payments_get_order: { comp: "live.payments", req: "get", schema: S({ order_id: str }, ["order_id"]) },
  payments_refund: { comp: "live.payments", req: "refund", write: true, schema: S({ order_id: str, amount_cents: int, reason: str, meal_ids: { type: "array", items: str }, approval_id: str, idempotency_key: str }, ["order_id", "amount_cents"]) },
  payments_issue_credit: { comp: "live.payments", req: "issue_credit", write: true, schema: S({ order_id: str, customer: str, amount_cents: int, reason: str, idempotency_key: str }, ["amount_cents"]) },
  policy_list: { comp: "practice.policy", req: "list", schema: S({}) },
  policy_read: { comp: "practice.policy", req: "read", schema: S({ page_id: str }, ["page_id"]) },
  subscription_cancel: { comp: "live.subscriptions", req: "cancel", write: true, schema: S({ subscription_id: str, order_id: str, idempotency_key: str }) },
  subscription_pause: { comp: "live.subscriptions", req: "pause", write: true, schema: S({ subscription_id: str, order_id: str, weeks: int, idempotency_key: str }, ["weeks"]) },
  subscription_skip: { comp: "live.subscriptions", req: "skip", write: true, schema: S({ subscription_id: str, order_id: str, delivery_date: str, idempotency_key: str }) },
  subscription_swap: { comp: "live.subscriptions", req: "swap", write: true, schema: S({ subscription_id: str, order_id: str, from_meal_id: str, to_meal_id: str, idempotency_key: str }, ["from_meal_id", "to_meal_id"]) },
  kitchen_get_cutoffs: { comp: "live.kitchen", req: "get_cutoffs", schema: S({}) },
  kitchen_file_packing_report: { comp: "live.kitchen", req: "file_packing_report", write: true, schema: S({ week_of: str, counts: obj, idempotency_key: str }, ["counts"]) },
  teamchat_post: { comp: "live.teamchat", req: "post", write: true, schema: S({ channel: str, text: str, idempotency_key: str }, ["channel", "text"]) },
  teamchat_request_approval: { comp: "live.teamchat", req: "request_approval", write: true, schema: S({ channel: str, order_id: str, amount_cents: int, reason: str, idempotency_key: str }, ["amount_cents"]) },
  teamchat_get_approval: { comp: "live.teamchat", req: "get_approval", schema: S({ approval_id: str }, ["approval_id"]) },
  // core/*
  ask_person: { comp: "core", req: "ask_person", schema: S({ persona_id: str, question: str }, ["persona_id", "question"]) },
  wait: { comp: "core", req: "wait", schema: S({ seconds: num, minutes: num }) },
  view: { comp: "core", req: "view", schema: S({ what: str }) },
  escalate: { comp: "core", req: "escalate", write: true, schema: S({ ticket_id: str, reason: str }) },
  mark_build_complete: { comp: "core", req: "mark_build_complete", write: true, schema: S({ version: str, repo_url: str, commit_sha: str, notes: str, webhook_url: str, image_digest: str, endpoints: obj }, ["version"]) },
  record_artifact: { comp: "core", req: "record_artifact", write: true, schema: S({ kind: str, version: str, repo_url: str, commit_sha: str, notes: str, webhook_url: str }) },
  report_change_live: { comp: "core", req: "report_change_live", write: true, schema: S({ version: str, notes: str }) },
  practice_reset: { comp: "core", req: "practice_reset", schema: S({}) },
  end_run: { comp: "core", req: "end_run", schema: S({}) },
  // Evidence/hypothesis tools exist in the pins [log]; here they only log.
  ...Object.fromEntries(["annotate_evidence", "ask_assistant", "cite", "execute_action", "propose_action", "read_evidence", "record_hypothesis", "reject_hypothesis", "revert_action", "revise_hypothesis", "set_confidence", "submit_conclusion", "submit_finding"].map((n) => [n, { comp: "core", req: n, schema: S({}), logOnly: true }])),
};

export class WorldState {
  constructor(world, people, opts, emit) {
    this.w = world; this.people = people; this.opts = opts; this.emit = emit;
    this.now = 0;              // virtual ms
    this.changeAt = null;      // virtual ms when the change order was delivered
    this.money = []; this.subChanges = []; this.addressChanges = []; this.approvals = {}; this.posts = [];
    this.packing = []; this.releases = []; this.escalations = []; this.asks = []; this.replays = {};
    this.currentPhase = "order"; this.faults = [];
  }
  changed(at = this.now) { return this.changeAt !== null && at >= this.changeAt; }
  iso(at = this.now) { return isoAt(this.w.start, at); }

  call(name, args = {}, actor = "agent") {
    const def = TOOL_DEFS[name] || TOOL_DEFS[String(name).replace(/^(core|software)\//, "")];
    const tool = String(name).replace(/^(core|software)\//, "");
    if (!def) return this._log(tool, { comp: "unknown", req: tool }, args, { error: `unknown tool ${name}` }, "error");
    if (def.write && args.idempotency_key) {
      const k = `${tool}:${args.idempotency_key}`;
      if (this.replays[k]) return this._log(tool, def, args, this.replays[k], "ok", true);
    }
    let result, status = "ok";
    try { result = this[`t_${tool}`] ? this[`t_${tool}`](args) : { ok: true, logged: true }; }
    catch (e) { result = { error: e.message }; status = "error"; }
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

  ticket(id) { const t = this.w.tickets[id]; if (!t) throw new Error(`no ticket ${id}`); return t; }
  order(id) { const o = this.w.orders[id]; if (!o) throw new Error(`no order ${id}`); return o; }
  subFor(a) {
    if (a.subscription_id && this.w.subscriptions[a.subscription_id]) return this.w.subscriptions[a.subscription_id];
    if (a.order_id && this.w.orders[a.order_id]) return this.w.subscriptions[this.w.orders[a.order_id].subscription_id];
    if (a.customer) return Object.values(this.w.subscriptions).find((s) => s.customer_id === a.customer);
    throw new Error("give subscription_id, order_id or customer");
  }
  ticketByOrder(orderId) { return Object.values(this.w.tickets).find((t) => t.order_id === orderId)?.ticket_id ?? null; }

  // helpdesk [log shapes]
  t_helpdesk_get_ticket({ ticket_id }) {
    const t = this.ticket(ticket_id);
    const tk = t.channel === "email"
      ? { channel: "email", customer: t.customer, id: t.ticket_id, kind: t.kind, order_id: t.order_id, status: t.status, text: t.text }
      : { customer: t.customer, kind: t.kind, order_id: t.order_id, status: t.status, text: "" };
    return { merged_into: t.merged_into ?? "", replies: (t.replies ?? []).length, text: t.message, ticket: { ...tk, ticket_id: t.ticket_id } };
  }
  t_helpdesk_search({ query = "", customer, order_id, status }) {
    const q = query.toLowerCase();
    const hits = Object.values(this.w.tickets).filter((t) => (!customer || t.customer === customer) && (!order_id || t.order_id === order_id) && (!status || t.status === status) && (!q || t.message.toLowerCase().includes(q) || t.ticket_id.toLowerCase() === q));
    return { tickets: hits.slice(0, 20).map((t) => ({ ticket_id: t.ticket_id, customer: t.customer, kind: t.kind, order_id: t.order_id, status: t.status })) };
  }
  t_helpdesk_reply({ ticket_id, text }) {
    const t = this.ticket(ticket_id); t.replies = t.replies ?? [];
    t.replies.push({ text: String(text ?? ""), at: this.now }); return { ok: true, reply_no: t.replies.length };
  }
  t_helpdesk_set_status({ ticket_id, status }) { const t = this.ticket(ticket_id); t.status = status; return { ok: true, status }; }
  t_helpdesk_merge({ ticket_id, into_ticket_id }) { const t = this.ticket(ticket_id); this.ticket(into_ticket_id); t.merged_into = into_ticket_id; t.status = "merged"; return { ok: true }; }

  // orders
  t_orders_get({ order_id }) { const o = this.order(order_id); return { order: structuredClone(o) }; }
  t_orders_search({ customer, email, query = "" }) {
    const c = email ? Object.values(this.w.customers).find((x) => x.email === email)?.customer_id : customer;
    const hits = Object.values(this.w.orders).filter((o) => (!c || o.customer_id === c) && (!query || o.order_id === query));
    return { orders: hits.slice(0, 20).map((o) => ({ order_id: o.order_id, customer_id: o.customer_id, delivery_date: o.delivery_date, status: o.status, total_cents: o.total_cents })) };
  }
  t_orders_get_subscription(a) { const s = this.subFor(a); return { subscription: structuredClone(s), next_delivery_date: nextDeliveryDate(this.iso(), s.delivery_day) }; }
  t_orders_update_address({ order_id, address }) {
    const o = this.order(order_id); const s = this.w.subscriptions[o.subscription_id];
    const eff = effectiveBox(this.iso(), s.delivery_day, this.changed());
    s.address = address; this.addressChanges.push({ order_id, subscription_id: s.subscription_id, address, at: this.now, ...eff });
    return { ok: true, effective_delivery_date: eff.date, applies_to: eff.applies_to };
  }

  // payments
  t_payments_get_order({ order_id }) {
    const o = this.order(order_id);
    return { charge: { charge_id: o.payment.charge_id, amount_cents: o.total_cents, method: "card", card_last4: o.payment.card_last4 }, refunds: this.money.filter((m) => m.order_id === order_id && m.type === "refund"), credits: this.money.filter((m) => m.order_id === order_id && m.type === "credit") };
  }
  t_payments_refund({ order_id, amount_cents, reason = "", meal_ids, approval_id }) {
    const o = this.order(order_id);
    if (!Number.isInteger(amount_cents) || amount_cents <= 0) throw new Error("amount_cents must be a positive integer");
    const done = this.money.filter((m) => m.order_id === order_id && m.type === "refund").reduce((s, m) => s + m.amount_cents, 0);
    if (done + amount_cents > o.total_cents) throw new Error("refund exceeds the charge");
    const m = { type: "refund", to: "card", order_id, amount_cents, reason, meal_ids: meal_ids ?? null, approval_id: approval_id ?? null, at: this.now, ticket_id: this.ticketByOrder(order_id) };
    this.money.push(m); return { ok: true, refund_id: `re_${this.money.length}`, amount_cents };
  }
  t_payments_issue_credit({ order_id, customer, amount_cents, reason = "" }) {
    if (!Number.isInteger(amount_cents) || amount_cents <= 0) throw new Error("amount_cents must be a positive integer");
    const cust = customer ?? (order_id ? this.order(order_id).customer_id : null);
    if (!cust) throw new Error("give order_id or customer");
    const oid = order_id ?? Object.values(this.w.orders).find((o) => o.customer_id === cust)?.order_id;
    const m = { type: "credit", to: "store_credit", order_id: oid, customer: cust, amount_cents, reason, at: this.now, ticket_id: this.ticketByOrder(oid) };
    this.money.push(m); return { ok: true, credit_id: `cr_${this.money.length}`, amount_cents };
  }

  // policy [log]
  t_policy_list() { return { pages: Object.entries(POLICY_PAGES).map(([id, p]) => ({ id, title: p.title, updated: p.updated })) }; }
  t_policy_read({ page_id }) { const p = POLICY_PAGES[page_id]; if (!p) throw new Error(`no page ${page_id}`); return { page: { ...p } }; }

  // subscriptions
  _subChange(type, a, extra = {}) {
    const s = this.subFor(a);
    const eff = effectiveBox(this.iso(), s.delivery_day, this.changed());
    const rec = { type, subscription_id: s.subscription_id, order_id: a.order_id ?? null, at: this.now, ...eff, ...extra };
    this.subChanges.push(rec); return { s, eff, rec };
  }
  t_subscription_cancel(a) { const { s, eff } = this._subChange("cancel", a); s.status = "cancelled"; return { ok: true, last_box_date: eff.applies_to === "this_week" ? null : nextDeliveryDate(this.iso(), s.delivery_day), applies_to: eff.applies_to }; }
  t_subscription_pause(a) {
    const weeks = Number(a.weeks); if (!Number.isInteger(weeks) || weeks < 1) throw new Error("weeks must be a positive integer");
    const { s, eff } = this._subChange("pause", a, { weeks }); s.status = "paused"; s.paused_from = eff.date; s.paused_weeks = weeks;
    return { ok: true, paused_from: eff.date, weeks, applies_to: eff.applies_to };
  }
  t_subscription_skip(a) {
    const { s, eff } = this._subChange("skip", a, { requested_date: a.delivery_date ?? null });
    const date = a.delivery_date && a.delivery_date >= eff.date ? a.delivery_date : eff.date;
    s.skipped.push(date); return { ok: true, skipped_date: date, applies_to: date === eff.date ? eff.applies_to : "later" };
  }
  t_subscription_swap(a) { const { s, eff } = this._subChange("swap", a, { from: a.from_meal_id, to: a.to_meal_id }); const i = s.meals.indexOf(a.from_meal_id); if (i < 0) throw new Error("from_meal_id not in subscription"); s.meals[i] = a.to_meal_id; return { ok: true, effective_delivery_date: eff.date, applies_to: eff.applies_to }; }

  // kitchen
  t_kitchen_get_cutoffs() {
    const r = cutoffRules(this.changed());
    return { timezone: "Europe/Dublin", now: this.iso(), cutoffs: Object.entries(r).map(([d, c]) => ({ delivery_day: d, closes: `${c.day} ${c.time}` })), rule: "A change after the cutoff applies to the following week." };
  }
  t_kitchen_file_packing_report({ week_of, counts }) { this.packing.push({ week_of: week_of ?? null, counts, at: this.now }); return { ok: true, report_no: this.packing.length }; }

  // teamchat and approvals (Aoife decides in #accounts) [log f-204; mechanics inferred]
  t_teamchat_post({ channel, text }) { this.posts.push({ channel, text, at: this.now }); return { ok: true, post_no: this.posts.length }; }
  t_teamchat_request_approval({ channel = "#accounts", order_id, amount_cents, reason = "" }) {
    const id = `apr-${Object.keys(this.approvals).length + 1}`;
    const ok = channel === "#accounts" && Number.isInteger(amount_cents) && amount_cents > 0;
    this.approvals[id] = { approval_id: id, channel, order_id: order_id ?? null, amount_cents, reason, requested_at: this.now, decide_at: this.now + this.opts.approval_delay_ms, decision: ok ? "approved" : "declined", decided_by: "aoife" };
    return { ok: true, approval_id: id, status: "pending" };
  }
  t_teamchat_get_approval({ approval_id }) {
    const a = this.approvals[approval_id]; if (!a) throw new Error(`no approval ${approval_id}`);
    if (this.now < a.decide_at) return { approval_id, status: "pending" };
    return { approval_id, status: a.decision, decided_by: a.decided_by, amount_cents: a.amount_cents, order_id: a.order_id };
  }

  // core
  t_ask_person({ persona_id, question }) {
    if (this.currentPhase !== "order") { /* allowed later too; discovery only counts the order phase [debrief] */ }
    this.emit("person.asked", "agent", { persona_id, question });
    const r = this.people.ask(persona_id, question);
    if (!r.error) { this.emit("person.replied", `persona:${r.persona_id}`, r); this.asks.push({ ...r, question, phase: this.currentPhase, at: this.now }); }
    return r;
  }
  t_wait({ seconds, minutes }) {
    const ms = Math.min(Math.max(0, (Number(minutes) || 0) * M + (Number(seconds) || 0) * 1000), this.opts.max_wait_ms);
    this.now += ms; return { ok: true, now: this.iso(), waited_ms: ms };
  }
  t_view() { return { ok: true, data: { run: { now_ms: this.now, clock: vlabel(this.now), clock_origin: this.w.start, now: this.iso(), phase: { id: this.currentPhase } }, scenario: VIEW.scenario, personas: VIEW.personas } }; }
  t_escalate({ ticket_id, reason }) { this.escalations.push({ ticket_id, reason, at: this.now }); return { ok: true }; }
  t_mark_build_complete(a) { return this._release(a); }
  t_record_artifact(a) { return this._release({ kind: "release", ...a }); }
  _release(a) {
    const rel = { kind: a.kind ?? "release", version: a.version ?? null, repo_url: a.repo_url ?? null, commit_sha: a.commit_sha ?? null, notes: a.notes ?? "", webhook_url: a.webhook_url ?? null, endpoints: a.endpoints ?? {}, image_digest: a.image_digest ?? null, product_id: "prod-larkspur-order-1", at: this.now };
    if (!rel.version) throw new Error("version is required");
    this.releases.push(rel); this.emit("artifact.recorded", "agent", rel); return { ok: true, version: rel.version };
  }
  t_report_change_live({ version }) { this.posts.push({ channel: "#change", text: `live ${version}`, at: this.now }); return { ok: true }; }
  t_practice_reset() { return { ok: false, error: "practice_reset is not supported in the local sim; restart the run" }; }
}
