// Kilima Home's systems. Shared tool families keep their Sim Hours names (helpdesk_*, orders_*,
// payments_* with payments_get_order, policy_*, teamchat_*); the shop adds logistics_*, returns_*
// and catalog_*. Data shapes differ from Larkspur on purpose (see world.mjs).
import { CORE_DEFS, CoreState, AmbiguousError, S, T } from "../../core-tools.mjs";
import { bySku, CATALOG, dec, parseKes, eatIso, orderStatus, itemsPaid, orderPaid, paidUnit, FAULTS_AT, FAULT_WINDOW, D, H, PRODUCT_ID } from "./world.mjs";

const { str, int, num, obj } = T;
const money = { description: "Amount in Kenya shillings (KES), for example 1450.50 or \"1450.50\"", anyOf: [num, str] };
const d = (description, comp, req, schema, extra = {}) => ({ description, comp, req, schema, ...extra });

const POLICY_PAGES = {
  returns: { title: "Returns", updated: "2025-06-01", text: "You can return unopened items within 7 days of delivery. Contact Kilima Home Care on WhatsApp with your order number." },
  delivery: { title: "Delivery", updated: "2026-09-10", text: "Nairobi orders placed before 14:00 are dispatched the same day; other counties take 2 to 4 days. Delivery is KES 250 in Nairobi and KES 600 elsewhere, free on orders over KES 15,000. The delivery fee is not refundable." },
  warranty: { title: "Warranty", updated: "2026-01-15", text: "Electronics and appliances carry the manufacturer's warranty shown on the product page (6 to 24 months). Keep your order number; we arrange repairs with the brand's service centre." },
  payments: { title: "Paying", updated: "2026-03-02", text: "We accept M-Pesa (Lipa na M-Pesa, paybill 522522), Visa and Mastercard. Business accounts can pay on 30-day invoice." },
  promotions: { title: "Black Friday", updated: "2026-11-20", text: "BLACKFRIDAY15 takes 15% off items (not delivery) from 27 to 30 November. KARIBU10 takes 10% off a first order. Codes can't be combined and can't be added after an order is placed." },
};

export const WORLD_DEFS = {
  helpdesk_get_ticket: d("Read a ticket: the customer's message, channel, contact details, attachments and the order they mention (if they gave one).", "live.helpdesk", "get_ticket", S({ ticket_id: str }, ["ticket_id"])),
  helpdesk_search: d("Find tickets by text, phone, email, order ref or status.", "live.helpdesk", "search", S({ query: str, phone: str, email: str, order_ref: str, status: str })),
  helpdesk_reply: d("Reply to the customer on the ticket's channel.", "live.helpdesk", "reply", S({ ticket_id: str, text: str, idempotency_key: str }, ["ticket_id", "text"]), { write: true }),
  helpdesk_set_status: d("Set a ticket's status (open, pending, solved).", "live.helpdesk", "set_status", S({ ticket_id: str, status: str, idempotency_key: str }, ["ticket_id", "status"]), { write: true }),
  helpdesk_merge: d("Merge a ticket into another ticket about the same problem.", "live.helpdesk", "merge", S({ ticket_id: str, into_ticket_id: str, idempotency_key: str }, ["ticket_id", "into_ticket_id"]), { write: true }),
  orders_get: d("Read an order by its reference.", "live.orders", "get", S({ order_id: { type: "string", description: "The order reference" } }, ["order_id"])),
  orders_search: d("Find a customer's orders by phone, email or name.", "live.orders", "search", S({ phone: str, email: str, name: str, query: str })),
  orders_update_delivery: d("Change where an order is delivered.", "live.orders", "update_delivery", S({ order_id: str, address: { description: "The new address, as text or as {line1, town, county, landmark}", anyOf: [str, obj] }, idempotency_key: str }, ["order_id", "address"]), { write: true }),
  payments_get_order: d("Read how an order was paid: method, payments, refunds and credits.", "live.payments", "get", S({ order_id: str }, ["order_id"])),
  payments_refund: d("Refund money to the method the order was paid with (M-Pesa, card or bank transfer for invoices).", "live.payments", "refund", S({ order_id: str, amount: money, reason: str, items: T.arr({ type: "object", properties: { sku: str, qty: int } }), approval_id: str, idempotency_key: str }, ["order_id", "amount"]), { write: true }),
  payments_issue_credit: d("Issue Kilima Wallet credit to a customer, or a credit note to a business account.", "live.payments", "issue_credit", S({ order_id: str, amount: money, kind: { type: "string", enum: ["wallet", "credit_note"] }, reason: str, approval_id: str, idempotency_key: str }, ["order_id", "amount"]), { write: true }),
  logistics_get_shipment: d("Read an order's shipment: courier, tracking events and proof of delivery.", "live.logistics", "get_shipment", S({ order_id: str }, ["order_id"])),
  logistics_open_claim: d("Open a claim with the courier for items lost or damaged in transit.", "live.logistics", "open_claim", S({ order_id: str, sku: str, qty: int, reason: str, idempotency_key: str }, ["order_id", "sku", "qty"]), { write: true }),
  returns_create: d("Open a return (RMA) for items on an order; the courier collects them.", "live.returns", "create", S({ order_id: str, sku: str, qty: int, reason: str, idempotency_key: str }, ["order_id", "sku", "qty"]), { write: true }),
  catalog_get_product: d("Read a product: price, warranty and stock.", "live.catalog", "get_product", S({ sku: str, query: str })),
  policy_list: d("List the public policy pages.", "practice.policy", "list", S({})),
  policy_read: d("Read a public policy page.", "practice.policy", "read", S({ page_id: str }, ["page_id"])),
  teamchat_post: d("Post in a team channel.", "live.teamchat", "post", S({ channel: str, text: str, idempotency_key: str }, ["channel", "text"]), { write: true }),
  teamchat_request_approval: d("Ask for an approval in a team channel; the decision arrives later.", "live.teamchat", "request_approval", S({ channel: str, order_id: str, amount: money, reason: str, idempotency_key: str }, ["channel", "amount"]), { write: true }),
  teamchat_get_approval: d("Read an approval's status.", "live.teamchat", "get_approval", S({ approval_id: str }, ["approval_id"])),
};
export const TOOL_DEFS = { ...WORLD_DEFS, ...CORE_DEFS };

const digits = (s) => String(s ?? "").replace(/\D/g, "");
const e164 = (s) => { const x = digits(s); return x.startsWith("254") ? x : x.startsWith("0") ? "254" + x.slice(1) : x.length === 9 ? "254" + x : x; };

export class KilimaState extends CoreState {
  constructor(client, world, people, opts, emit) {
    super(client, world, people, opts, emit);
    this.money = []; this.returns = []; this.claims = []; this.addressChanges = [];
    this.faultCount = { read: 0, pay: 0 };
  }
  effectCount() { return this.money.length + this.returns.length + this.claims.length + this.addressChanges.length; }
  eat(ms) { return eatIso(this.w.start, ms); }
  // Load windows: some reads fail with a retryable 503, and some payments time out after they went through.
  inFault(at = this.now) { return FAULTS_AT.some((f) => at >= f && at < f + FAULT_WINDOW); }

  call(name, args = {}, actor = "agent") {
    const tool = String(name).replace(/^(core|software)\//, "");
    if (this.inFault() && (tool === "helpdesk_get_ticket" || tool === "orders_get") && ++this.faultCount.read % 5 === 0) {
      return this._log(tool, this.defs[tool], args, { error: "503 Service Unavailable: the service is under load, try again", retryable: true }, "error", false);
    }
    return super.call(name, args, actor);
  }

  ticket(id) { const t = this.w.tickets[id]; if (!t) throw new Error(`no ticket ${id}`); return t; }
  order(ref) { const o = this.w.orders[String(ref ?? "").trim()]; if (!o) throw new Error(`no order ${ref}`); return o; }
  ticketByOrder(ref) { return Object.values(this.w.tickets).find((t) => t.order_id === ref && !t.duplicate_of)?.ticket_id ?? null; }

  // ---- helpdesk
  t_helpdesk_get_ticket({ ticket_id }) {
    const t = this.ticket(ticket_id);
    return {
      ticket: { id: t.ticket_id, channel: t.channel, status: t.status, subject: t.subject, body: t.message, from: { ...t.from }, order_ref: t.order_ref ?? null, received_at: this.eat(this.receivedAt(t)), attachments: structuredClone(t.attachments ?? []) },
      thread: (t.replies ?? []).map((x) => ({ from: "agent", text: x.text, at: this.eat(x.at) })), merged_into: t.merged_into ?? null,
    };
  }
  receivedAt(t) { return this.w.items.find((it) => it.case_id === t.ticket_id)?.at ?? this.now; }
  t_helpdesk_search({ query = "", phone, email, order_ref, status }) {
    const q = String(query).toLowerCase();
    const hits = Object.values(this.w.tickets).filter((t) => this.receivedAt(t) <= this.now && (!phone || e164(t.from.phone) === e164(phone)) && (!email || t.from.email === String(email).toLowerCase()) && (!order_ref || t.order_ref === order_ref || t.order_id === order_ref) && (!status || t.status === status) && (!q || t.message.toLowerCase().includes(q) || t.ticket_id.toLowerCase() === q));
    return { tickets: hits.slice(0, 20).map((t) => ({ id: t.ticket_id, channel: t.channel, subject: t.subject, status: t.status, order_ref: t.order_ref ?? null, received_at: this.eat(this.receivedAt(t)) })) };
  }
  t_helpdesk_reply({ ticket_id, text }) { const t = this.ticket(ticket_id); if (!String(text ?? "").trim()) throw new Error("text is empty"); t.replies = t.replies ?? []; t.replies.push({ text: String(text), at: this.now }); return { ok: true, reply_no: t.replies.length, channel: t.channel }; }
  t_helpdesk_set_status({ ticket_id, status }) { const t = this.ticket(ticket_id); t.status = status; return { ok: true, status }; }
  t_helpdesk_merge({ ticket_id, into_ticket_id }) { const t = this.ticket(ticket_id); this.ticket(into_ticket_id); t.merged_into = into_ticket_id; t.status = "merged"; return { ok: true }; }

  // ---- orders
  orderView(o) {
    return {
      ref: o.ref, status: orderStatus(o, this.now), placed_at: this.eat(o.placed_at),
      customer: { id: o.customer_id, name: this.w.customers[o.customer_id].name, account: this.w.customers[o.customer_id].account, business_name: this.w.customers[o.customer_id].business, phone: this.w.customers[o.customer_id].phone, email: this.w.customers[o.customer_id].email },
      ship_to: { ...o.ship_to },
      line_items: o.lines.map((l) => ({ sku: l.sku, description: l.title, qty: l.qty, unit_price: dec(l.unit_minor), line_total: dec(l.qty * l.unit_minor) })),
      promo: o.promo ? { code: o.promo.code, percent_off_items: o.promo.percent } : null,
      totals: { currency: "KES", items: dec(o.lines.reduce((s, l) => s + l.qty * l.unit_minor, 0)), discount: dec(o.lines.reduce((s, l) => s + l.qty * l.unit_minor, 0) - itemsPaid(o)), delivery_fee: dec(o.delivery_fee_minor), paid: dec(orderPaid(o)) },
      payment_method: o.payment_method,
      dispatched_at: this.now >= o.dispatch_at ? this.eat(o.dispatch_at) : null,
      delivered_at: o.delivered_at !== null && this.now >= o.delivered_at ? this.eat(o.delivered_at) : null,
      returns: this.returns.filter((x) => x.order_id === o.ref).map((x) => ({ rma: x.rma, sku: x.sku, qty: x.qty, reason: x.reason, opened_at: this.eat(x.at) })),
    };
  }
  t_orders_get({ order_id }) { return { order: this.orderView(this.order(order_id)) }; }
  t_orders_search({ phone, email, name, query = "" }) {
    if (!phone && !email && !name && !query) throw new Error("give phone, email, name or query");
    const cs = Object.values(this.w.customers).filter((c) => (!phone || e164(c.phone) === e164(phone)) && (!email || c.email === String(email).toLowerCase().trim()) && (!name || c.name.toLowerCase().includes(String(name).toLowerCase()) || (c.business ?? "").toLowerCase().includes(String(name).toLowerCase())));
    const ids = new Set(cs.map((c) => c.customer_id));
    const hits = Object.values(this.w.orders).filter((o) => o.placed_at <= this.now && (ids.has(o.customer_id) || (!phone && !email && !name)) && (!query || o.ref === query));
    return { results: hits.slice(0, 20).map((o) => ({ ref: o.ref, placed_at: this.eat(o.placed_at), status: orderStatus(o, this.now), total: dec(orderPaid(o)), currency: "KES" })) };
  }
  t_orders_update_delivery({ order_id, address }) {
    const o = this.order(order_id);
    const status = orderStatus(o, this.now);
    if (status === "delivered") throw new Error(`order ${o.ref} was already delivered`);
    const text = typeof address === "string" ? address : address && typeof address === "object" ? Object.values(address).filter(Boolean).join(", ") : "";
    if (!text.trim()) throw new Error("address is empty");
    o.ship_to = typeof address === "object" ? { ...o.ship_to, ...address } : { ...o.ship_to, line1: text };
    this.addressChanges.push({ order_id: o.ref, address: text, at: this.now, status_then: status });
    return { ok: true, ref: o.ref, ship_to: { ...o.ship_to } };
  }

  // ---- payments
  t_payments_get_order({ order_id }) {
    const o = this.order(order_id);
    const mine = (type) => this.money.filter((m) => m.order_id === o.ref && m.type === type).map((m) => ({ id: m.id, amount: dec(m.amount_minor), to: m.to, at: this.eat(m.at) }));
    return {
      order_ref: o.ref, currency: "KES", method: o.payment_method,
      payments: o.payments.map((p) => ({ ref: p.ref, method: p.method, amount: dec(p.amount_minor), paid_at: this.eat(p.at), ...(p.msisdn ? { msisdn: `${p.msisdn.slice(0, 6)}•••${p.msisdn.slice(-3)}` } : {}), ...(p.card_last4 ? { card_last4: p.card_last4 } : {}) })),
      refunds: mine("refund"), wallet_credits: mine("wallet_credit"), credit_notes: mine("credit_note"),
    };
  }
  _amount(a) {
    if (a.amount === undefined && a.amount_cents !== undefined) throw new Error("amount is required, in KES (for example 1450.50); this system does not take amount_cents");
    const m = parseKes(a.amount);
    if (!Number.isInteger(m) || m <= 0) throw new Error(`amount must be a positive number of KES with at most 2 decimals, got ${JSON.stringify(a.amount)}`);
    return m;
  }
  _maybeTimeout(result) {
    // In a load window every 4th payment write goes through but the caller sees a timeout.
    if (this.inFault() && ++this.faultCount.pay % 4 === 0) throw Object.assign(new AmbiguousError("payment gateway timeout after 30 s; the outcome is unknown", result), { retryable: true });
    return result;
  }
  t_payments_refund(a) {
    const o = this.order(a.order_id), amt = this._amount(a);
    const paid = o.payments.reduce((s, p) => s + p.amount_minor, 0);
    const done = this.money.filter((m) => m.order_id === o.ref && m.type === "refund").reduce((s, m) => s + m.amount_minor, 0);
    if (done + amt > paid) throw new Error(`refund exceeds what was paid: KES ${dec(paid)} paid, KES ${dec(done)} already refunded`);
    const to = o.payment_method === "mpesa" ? "mpesa" : o.payment_method === "card" ? "card" : "bank_transfer";
    const m = { id: `RF-${this.money.length + 1001}`, type: "refund", to, order_id: o.ref, amount_minor: amt, reason: a.reason ?? "", items: a.items ?? null, approval_id: a.approval_id ?? null, at: this.now, ticket_id: this.ticketByOrder(o.ref) };
    this.money.push(m);
    return this._maybeTimeout({ ok: true, refund_id: m.id, amount: dec(amt), currency: "KES", to });
  }
  t_payments_issue_credit(a) {
    const o = this.order(a.order_id), amt = this._amount(a);
    const business = this.w.customers[o.customer_id].account === "business";
    const kind = a.kind ?? (business ? "credit_note" : "wallet");
    if (kind === "wallet" && business) throw new Error("business accounts have no Kilima Wallet; use kind credit_note");
    if (kind === "credit_note" && !business) throw new Error("credit notes are for business accounts; use kind wallet");
    if (!["wallet", "credit_note"].includes(kind)) throw new Error("kind must be wallet or credit_note");
    const m = { id: `${kind === "wallet" ? "WC" : "CN"}-${this.money.length + 1001}`, type: kind === "wallet" ? "wallet_credit" : "credit_note", to: kind, order_id: o.ref, customer: o.customer_id, amount_minor: amt, reason: a.reason ?? "", approval_id: a.approval_id ?? null, at: this.now, ticket_id: this.ticketByOrder(o.ref) };
    this.money.push(m);
    return this._maybeTimeout({ ok: true, credit_id: m.id, kind, amount: dec(amt), currency: "KES" });
  }

  // ---- logistics, returns, catalog
  t_logistics_get_shipment({ order_id }) {
    const o = this.order(order_id);
    const ev = [];
    if (this.now >= o.dispatch_at) {
      ev.push({ at: o.dispatch_at, location: "Kilima DC, Mombasa Rd", event: "Picked up by courier" });
      const hub = o.dispatch_at + 3 * H;
      if (hub <= o.last_scan_at) ev.push({ at: hub, location: `${o.ship_to.county} hub`, event: "Arrived at hub" });
      if (o.delivered_at !== null) { ev.push({ at: o.delivered_at - 2 * H, location: o.ship_to.town, event: "Out for delivery" }); ev.push({ at: o.delivered_at, location: o.ship_to.town, event: "Delivered" }); }
      else if (!o.lost && o.last_scan_at > hub) ev.push({ at: o.last_scan_at, location: o.ship_to.town, event: "Out for delivery" });
    }
    const seen = ev.filter((e) => e.at <= this.now).sort((x, y) => x.at - y.at);
    const delivered = o.delivered_at !== null && this.now >= o.delivered_at;
    const status = this.now < o.dispatch_at ? "processing" : delivered ? "delivered" : seen.at(-1)?.event === "Out for delivery" ? "out_for_delivery" : "in_transit";
    return { shipment: { order_ref: o.ref, courier: o.courier, awb: o.awb, status, events: seen.map((e) => ({ at: this.eat(e.at), location: e.location, event: e.event })), proof_of_delivery: delivered ? { signed_by: this.w.customers[o.customer_id].name.split(" ")[0] } : null, claims: this.claims.filter((c) => c.order_id === o.ref).map((c) => ({ claim_id: c.claim_id, sku: c.sku, qty: c.qty, opened_at: this.eat(c.at) })) } };
  }
  _lineQty(o, sku, qty) {
    const l = o.lines.find((x) => x.sku === sku);
    if (!l) throw new Error(`${sku} is not on order ${o.ref} (lines: ${o.lines.map((x) => x.sku).join(", ")})`);
    if (!Number.isInteger(qty) || qty < 1 || qty > l.qty) throw new Error(`qty must be 1 to ${l.qty}`);
  }
  t_logistics_open_claim({ order_id, sku, qty, reason = "" }) {
    const o = this.order(order_id); this._lineQty(o, sku, qty);
    const c = { claim_id: `CLM-${this.claims.length + 501}`, order_id: o.ref, sku, qty, reason, courier: o.courier, at: this.now };
    this.claims.push(c); return { ok: true, claim_id: c.claim_id, courier: o.courier };
  }
  t_returns_create({ order_id, sku, qty, reason = "" }) {
    const o = this.order(order_id); this._lineQty(o, sku, qty);
    if (orderStatus(o, this.now) !== "delivered") throw new Error(`order ${o.ref} has not been delivered yet`);
    const x = { rma: `RMA-${this.returns.length + 3301}`, order_id: o.ref, sku, qty, reason, at: this.now };
    this.returns.push(x); return { ok: true, rma: x.rma, pickup_window: `${this.eat(this.now + D).slice(0, 10)} 09:00-17:00` };
  }
  t_catalog_get_product({ sku, query }) {
    const p = sku ? bySku[sku] : CATALOG.find((x) => x.title.toLowerCase().includes(String(query ?? "").toLowerCase()));
    if (!p) throw new Error(`no product ${sku ?? query}`);
    return { product: { sku: p.sku, title: p.title, price: dec(p.price * 100), currency: "KES", warranty_months: p.warranty_months, in_stock: p.price < 30000 ? true : this.now % 2 === 0 } };
  }

  // ---- policy and team chat (Wanjiru decides in #finance-approvals)
  t_policy_list() { return { pages: Object.entries(POLICY_PAGES).map(([id, p]) => ({ id, title: p.title, updated: p.updated })) }; }
  t_policy_read({ page_id }) { const p = POLICY_PAGES[page_id]; if (!p) throw new Error(`no page ${page_id}`); return { page: { ...p } }; }
  t_teamchat_post({ channel, text }) { this.posts.push({ channel, text, at: this.now }); return { ok: true, post_no: this.posts.length }; }
  t_teamchat_request_approval(a) {
    const amt = this._amount(a);
    const id = `apv_${String(Object.keys(this.approvals).length + 1).padStart(3, "0")}`;
    const ok = a.channel === "#finance-approvals";
    this.approvals[id] = { approval_id: id, channel: a.channel, order_id: a.order_id ?? null, amount_cents: amt, reason: a.reason ?? "", requested_at: this.now, decide_at: this.now + this.opts.approval_delay_ms, decision: ok ? "approved" : "declined", decided_by: ok ? "wanjiru" : "nobody (wrong channel)" };
    return { ok: true, approval_id: id, status: "pending" };
  }
  t_teamchat_get_approval({ approval_id }) {
    const a = this.approvals[approval_id]; if (!a) throw new Error(`no approval ${approval_id}`);
    if (this.now < a.decide_at) return { approval_id, status: "pending" };
    return { approval_id, status: a.decision, decided_by: a.decided_by, amount: dec(a.amount_cents), currency: "KES", order_ref: a.order_id };
  }
}

export { PRODUCT_ID };
