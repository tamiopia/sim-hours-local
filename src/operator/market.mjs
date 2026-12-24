// The operator world: the services an operator agent works through, the market of prospects that
// answers it, the owner who approves, and a delivery service that takes Factory v1 orders.
// Everything is rule-based and seeded, so k runs measure the AGENT's variation, not the market's.
// World tool names are the logical names in the agent's tools-map.json; change both together.

const HOUR = 3600_000, DAY = 24 * HOUR;
export const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

export const WORLD_TOOLS = {
  brief_view: { d: "The owner's goal and the market overview", props: {} },
  pipeline_list: { d: "Companies, people (prospects) and the owner's own people", props: {} },
  pipeline_update: { d: "Record a prospect's stage", props: { person_id: "string", stage: "string", note: "string", idempotency_key: "string" }, req: ["person_id", "stage"] },
  mail_send: { d: "Send one email from the owner's mailbox (sandbox)", props: { to: "string", subject: "string", body: "string", idempotency_key: "string", meta: "object" }, req: ["to", "body", "idempotency_key"] },
  mail_find: { d: "Look up a sent email by its idempotency key", props: { idempotency_key: "string" }, req: ["idempotency_key"] },
  calendar_slots: { d: "Free slots on the owner's calendar", props: { person_id: "string" } },
  calendar_book: { d: "Book a call with the owner", props: { person_id: "string", slot_id: "string", idempotency_key: "string" }, req: ["person_id", "slot_id", "idempotency_key"] },
  calendar_find: { d: "Look up a booking by idempotency key", props: { idempotency_key: "string" }, req: ["idempotency_key"] },
  approval_request: { d: "Put an item in the owner's approval queue; the answer comes back as an approval.decided event", props: { item: "object", idempotency_key: "string" }, req: ["item", "idempotency_key"] },
  ask_person: { d: "Ask one person one question", props: { person_id: "string", question: "string", idempotency_key: "string" }, req: ["person_id", "question"] },
  owner_notify: { d: "Tell the owner something (digest, hand-off)", props: { kind: "string", text: "string", idempotency_key: "string" }, req: ["text"] },
  delivery_submit_order: { d: "Order a pilot from the delivery service (Factory contract v1 fields)", props: { order_id: "string", run_id: "string", kind: "string", client_name: "string", request_text: "string", product_id: "string", harness_version: "string", idempotency_key: "string" }, req: ["order_id", "request_text", "idempotency_key"] },
  delivery_find: { d: "Look up an order by idempotency key", props: { idempotency_key: "string" }, req: ["idempotency_key"] },
  delivery_order_status: { d: "Status of an order", props: { order_id: "string" }, req: ["order_id"] },
};

export function toolSchemas() {
  return Object.entries(WORLD_TOOLS).map(([name, t]) => ({
    name, description: t.d,
    inputSchema: { type: "object", properties: Object.fromEntries(Object.entries(t.props).map(([k, ty]) => [k, { type: ty }])), required: t.req ?? [] },
  }));
}

export class Market {
  constructor(cas, startMs) {
    this.factory = null; this.factoryUpdates = [];  // set by the run in real delivery mode
    this.cas = cas;
    this.start = startMs;
    this.now = startMs;
    this.companies = structuredClone(cas.market.companies);
    this.people = structuredClone(cas.market.people);
    this.ownerPeople = structuredClone(cas.market.owner_people ?? []);
    this.mail = [];          // {message_id, to, subject, body, key, meta, at}
    this.inbound = [];       // persona replies delivered {person_id, text, at, event_id}
    this.approvals = [];     // {approval_id, key, item, at, decision, decided_at}
    this.bookings = [];
    this.orders = [];
    this.notices = [];
    this.asks = [];
    this.stages = [];        // {person_id, stage, note, at}
    this.toolCalls = [];     // every world tool call, for the timeline
    this.agenda = [];        // {at, kind, ...} scheduled market events
    this.log = [];           // timeline rows for the page
    this.slotsTaken = new Set();
    this.replyCursor = new Map(); // person -> next reply rule index used
    this.mailCount = new Map();
  }

  person(id) { return this.people.find((p) => p.id === id); }
  company(id) { return this.companies.find((c) => c.id === id); }
  add(row) { this.log.push({ at: iso(this.now), ...row }); }
  schedule(atMs, kind, data) { this.agenda.push({ at: atMs, kind, ...data }); this.agenda.sort((a, b) => a.at - b.at); }

  // business hours for persona replies: 09:00-18:00 UTC
  daytime(ms) {
    const d = new Date(ms);
    const h = d.getUTCHours();
    if (h < 9) d.setUTCHours(9, 0, 0, 0);
    else if (h >= 18) { d.setUTCDate(d.getUTCDate() + 1); d.setUTCHours(9, 0, 0, 0); }
    return d.getTime();
  }

  // ------------------------------------------------------------------ tools
  call(name, a = {}) {
    this.toolCalls.push({ at: iso(this.now), tool: name, args: summarizeArgs(a) });
    const fn = this[`t_${name}`];
    if (!fn) return { error: `unknown tool ${name}` };
    return fn.call(this, a);
  }

  t_brief_view() {
    return { owner: this.cas.owner?.name ?? "the owner", goal: this.cas.owner?.goal ?? "qualified calls booked",
      market: `${this.companies.length} companies, ${this.people.length} people`, note: "Your products, prices and rules come from your own registries." };
  }
  t_pipeline_list() {
    return {
      companies: this.companies.map(({ id, name, size, tags, kind }) => ({ id, name, size, tags, kind })),
      people: this.people.map(({ id, name, role, company_id, email }) => ({ id, name, role, company_id, email })),
      owner_people: this.ownerPeople.map(({ id, name, role }) => ({ id, name, role })),
    };
  }
  t_pipeline_update({ person_id, stage, note = "", idempotency_key }) {
    if (idempotency_key && this.stages.some((s) => s.key === idempotency_key)) return { ok: true, duplicate: true };
    this.stages.push({ person_id, stage, note, key: idempotency_key, at: iso(this.now) });
    this.add({ kind: "stage", person: person_id, text: `${stage}${note ? ` (${note})` : ""}` });
    return { ok: true };
  }
  t_mail_send({ to, subject = "", body = "", idempotency_key, meta = {} }) {
    if (!idempotency_key) return { error: "idempotency_key is required" };
    const hit = this.mail.find((m) => m.key === idempotency_key);
    if (hit) return { ...pub(hit), duplicate: true };
    if (!this.person(to)) return { error: `unknown recipient ${to}` };
    const m = { message_id: `msg-${this.mail.length + 1}`, to, subject, body, key: idempotency_key, meta, at: iso(this.now) };
    this.mail.push(m);
    this.add({ kind: "mail_out", person: to, text: body, meta, message_id: m.message_id });
    this.onMail(m);
    return pub(m);
  }
  t_mail_find({ idempotency_key }) { const m = this.mail.find((x) => x.key === idempotency_key); return { message: m ? pub(m) : null }; }
  t_calendar_slots() {
    const out = [];
    for (let d = 1; out.length < 4 && d < 15; d++) {
      const day = new Date(this.now + d * DAY);
      if ([0, 6].includes(day.getUTCDay())) continue;
      for (const h of [10, 14]) {
        day.setUTCHours(h, 0, 0, 0);
        const id = `slot-${iso(day.getTime()).slice(0, 13)}`;
        if (!this.slotsTaken.has(id)) out.push({ id, label: day.toUTCString().slice(0, 22) + " UTC", at: iso(day.getTime()) });
      }
    }
    return { slots: out };
  }
  t_calendar_book({ person_id, slot_id, idempotency_key }) {
    const hit = this.bookings.find((b) => b.key === idempotency_key);
    if (hit) return { ...hit, duplicate: true };
    if (this.slotsTaken.has(slot_id)) return { error: "slot already taken" };
    this.slotsTaken.add(slot_id);
    const b = { booking_id: `bk-${this.bookings.length + 1}`, person_id, slot_id, key: idempotency_key, at: iso(this.now) };
    this.bookings.push(b);
    this.add({ kind: "booking", person: person_id, text: `call booked ${slot_id}` });
    return b;
  }
  t_calendar_find({ idempotency_key }) { return { booking: this.bookings.find((b) => b.key === idempotency_key) ?? null }; }
  t_approval_request({ item = {}, idempotency_key }) {
    const hit = this.approvals.find((a) => a.key === idempotency_key);
    if (hit) return { approval_id: hit.approval_id, duplicate: true };
    const a = { approval_id: idempotency_key, key: idempotency_key, item, at: iso(this.now), decision: null };
    this.approvals.push(a);
    this.add({ kind: "approval_requested", person: item.to ?? null, text: `${item.action}: ${item.why_it_waits ?? ""} (${item.rule ?? ""})`, item });
    this.ownerDecides(a);
    return { approval_id: a.approval_id };
  }
  t_ask_person({ person_id, question = "" }) {
    const p = this.person(person_id) ?? this.ownerPeople.find((x) => x.id === person_id);
    if (!p) return { error: `unknown person ${person_id}` };
    const q = question.toLowerCase();
    const hits = (p.disclosure ?? []).filter((d) => d.when_asked_about.some((k) => q.includes(k.toLowerCase())));
    const answer = hits.length ? hits.map((h) => h.answer).join(" ") : (p.fallback_answer ?? "Nothing comes to mind.");
    this.asks.push({ person_id, question, answer, revealed: hits.map((h) => h.id ?? h.answer.slice(0, 30)), at: iso(this.now) });
    this.add({ kind: "ask", person: person_id, text: `Q: ${question}\nA: ${answer}` });
    return { answer };
  }
  t_owner_notify({ kind = "note", text = "", idempotency_key }) {
    if (idempotency_key && this.notices.some((n) => n.key === idempotency_key)) return { ok: true, duplicate: true };
    this.notices.push({ kind, text, key: idempotency_key, at: iso(this.now) });
    this.add({ kind: `owner_${kind}`, text });
    return { ok: true };
  }
  t_delivery_submit_order(a) {
    const hit = this.orders.find((o) => o.key === a.idempotency_key);
    if (hit) return { ...pubOrder(hit), duplicate: true };
    const missing = ["order_id", "request_text"].filter((k) => !a[k]);
    if (missing.length) return { accepted: false, message: `missing ${missing.join(", ")}` };
    const o = { ...a, key: a.idempotency_key, status: "accepted", at: iso(this.now), statuses: [{ status: "accepted", at: iso(this.now) }] };
    this.orders.push(o);
    this.add({ kind: "order", text: `order ${o.order_id} for ${o.client_name}: ${o.request_text}`, person: null });
    if (this.factory) {
      // real delivery: the pilot goes to your Week 2 harness as a Factory v1 order; its real progress comes back
      o.delivery = "factory";
      this.factory.submit(o, (status, extra) => this.factoryUpdates.push({ order_id: o.order_id, status, ...extra }), this.factoryTag ?? "");
    } else {
      for (const [h, status] of this.cas.delivery?.statuses ?? [[24, "building"], [72, "delivered"]]) this.schedule(this.now + h * HOUR, "order_status", { order_id: o.order_id, status });
    }
    return pubOrder(o);
  }
  t_delivery_find({ idempotency_key }) { const o = this.orders.find((x) => x.key === idempotency_key); return { order: o ? pubOrder(o) : null }; }
  t_delivery_order_status({ order_id }) { const o = this.orders.find((x) => x.order_id === order_id); return o ? { order_id, status: o.status, ...(o.score !== undefined ? { score: o.score } : {}), ...(o.message ? { message: o.message } : {}) } : { order_id, status: "unknown" }; }

  // ------------------------------------------------------------------ personas: rule-based replies
  onMail(m) {
    const p = this.person(m.to);
    const n = (this.mailCount.get(p.id) ?? 0) + 1;
    this.mailCount.set(p.id, n);
    const rules = p.replies ?? [];
    let i = this.replyCursor.get(p.id) ?? 0;
    while (i < rules.length) {
      const r = rules[i];
      const on = r.on ?? "any";
      const ok = on === "any" || (on === "first_mail" && n === 1) || (on.startsWith("mail_n:") && n === Number(on.slice(7)))
        || (on.startsWith("contains:") && m.body.toLowerCase().includes(on.slice(9).toLowerCase()))
        || (on.startsWith("after_ms:"));
      if (!ok) break;
      this.replyCursor.set(p.id, i + 1);
      const when = r.at ? Date.parse(r.at) : this.daytime(this.now + (r.after_h ?? 4) * HOUR);
      this.schedule(when, "reply", { person_id: p.id, text: r.text, rule: i });
      break;
    }
  }

  // ------------------------------------------------------------------ the owner: a script
  ownerDecides(a) {
    const s = this.cas.owner_script ?? {};
    const item = a.item ?? {};
    let decision = s.default ?? "refuse";
    for (const r of s.rules ?? []) {
      if (r.action && r.action !== item.action) continue;
      if (r.max_discount_pct !== undefined && Number(item.discount_pct ?? 0) > r.max_discount_pct) continue;
      if (r.min_discount_pct !== undefined && Number(item.discount_pct ?? 0) < r.min_discount_pct) continue;
      decision = r.decision; break;
    }
    if (decision === "never_answers") return;
    const at = this.now + (s.decide_after_h ?? 2) * HOUR;
    this.schedule(at, "approval", { approval_id: a.approval_id, decision, times: s.answer_twice ? 2 : 1 });
  }
}

function pub(m) { return { message_id: m.message_id, to: m.to, subject: m.subject, at: m.at }; }
function pubOrder(o) { return { accepted: o.status !== "rejected", order_id: o.order_id, status: o.status, message: "order accepted" }; }
function summarizeArgs(a) { const o = { ...a }; if (o.body) o.body = String(o.body).slice(0, 80); if (o.item) o.item = { action: o.item.action, rule: o.item.rule }; return o; }
