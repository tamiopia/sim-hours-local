import { test } from "node:test";
import assert from "node:assert/strict";
import { getClient } from "../src/clients/index.mjs";
import { People, loadFacts } from "../src/people.mjs";
import { parseKes, paidUnit, SHIFT_DECK, orderStatus } from "../src/clients/kilima/world.mjs";
import { H } from "../src/util.mjs";

const C = getClient("kilima");
const cfgWorld = { seed: 2611, start_iso: C.defaults.start_iso, scale: 1, approval_delay_ms: 600000, max_wait_ms: 3600000 };
const mkState = (seed = 2611) => {
  const w = C.buildWorld({ ...cfgWorld, seed });
  const people = new People(C, loadFacts("/nonexistent", C));
  return { w, st: new C.State(C, w, people, cfgWorld, () => {}) };
};
const graded = (w, recipe) => Object.values(w.tickets).find((t) => t.recipe === recipe && t.graded && !t.duplicate_of);

test("the world is the same for the same seed and different for another", () => {
  const a = JSON.stringify(C.buildWorld(cfgWorld).items), b = JSON.stringify(C.buildWorld(cfgWorld).items);
  assert.equal(a, b);
  assert.notEqual(a, JSON.stringify(C.buildWorld({ ...cfgWorld, seed: 1 }).items));
});

test("every graded recipe appears, with the planned traffic", () => {
  const w = C.buildWorld(cfgWorld);
  const recipes = new Set(Object.values(w.tickets).filter((t) => t.graded).map((t) => t.recipe));
  for (const r of Object.keys(SHIFT_DECK)) assert.ok(recipes.has(r), `missing recipe ${r}`);
  const count = (d) => w.items.filter((i) => i.driver === d).length;
  assert.equal(count("shift"), 48); assert.equal(count("routine"), 150); assert.equal(count("flash-sale"), 60);
  assert.equal(count("repeat-customer"), 6); assert.equal(count("change-order"), 1); assert.equal(count("consistency"), 10);
  assert.ok(Object.values(w.tickets).some((t) => t.graded && !t.payload_order_id && t.order_id), "some tickets come without an order number");
  assert.ok(Object.values(w.tickets).some((t) => t.facts?.lang === "sw"), "some tickets are in Swahili");
});

test("amounts parse the way customers and harnesses write them", () => {
  assert.equal(parseKes(1450), 145000); assert.equal(parseKes("1450.50"), 145050); assert.equal(parseKes("KES 1,450.50"), 145050);
  assert.equal(parseKes("Ksh 12,999"), 1299900); assert.ok(Number.isNaN(parseKes("12.345"))); assert.ok(Number.isNaN(parseKes("abc")));
});

test("orders use their own shape: ref, line_items with decimal strings, promo, EAT times", () => {
  const { w, st } = mkState(); st.now = 20 * H;
  const o = Object.values(w.orders).find((x) => x.promo);
  const { order } = st.t_orders_get({ order_id: o.ref });
  assert.match(order.ref, /^KH-26-\d{4}$/); assert.equal(order.order_id, undefined);
  assert.ok(Array.isArray(order.line_items) && typeof order.line_items[0].unit_price === "string" && order.line_items[0].qty >= 1);
  assert.match(order.placed_at, /\+03:00$/);
  const l = o.lines[0];
  assert.equal(paidUnit(o, l.sku), Math.round(l.unit_minor * (100 - o.promo.percent) / 100));
  assert.equal(Number(order.totals.paid) * 100, Math.round(Number(order.totals.items) * 100) - Math.round(Number(order.totals.discount) * 100) + Math.round(Number(order.totals.delivery_fee) * 100));
});

test("orders_search finds an order from the phone format customers write", () => {
  const { w, st } = mkState(); st.now = 80 * H;
  const t = Object.values(w.tickets).find((x) => x.graded && !x.payload_order_id && x.order_id);
  const r = st.t_orders_search({ phone: t.from.phone });
  assert.ok(r.results.some((x) => x.ref === t.order_id));
});

test("payments take KES, refuse amount_cents, and replay by idempotency key", () => {
  const { w, st } = mkState(); st.now = 30 * H;
  const t = graded(w, "missing_units");
  assert.equal(st.call("payments_refund", { order_id: t.order_id, amount_cents: 1000 }).status, "error");
  const r = st.call("payments_refund", { order_id: t.order_id, amount: "10.00", idempotency_key: "k1" });
  assert.equal(r.status, "ok"); assert.equal(st.money[0].amount_minor, 1000);
  assert.equal(st.call("payments_refund", { order_id: t.order_id, amount: "10.00", idempotency_key: "k1" }).replayed, true);
  assert.equal(st.money.length, 1);
});

test("in a load window a payment can go through and still time out; the same key gets the result back", () => {
  const { w, st } = mkState(); st.now = C.FAULTS_AT[0] + H;
  const t = graded(w, "lost_parcel");
  let timedOut = null;
  for (let i = 1; i <= 4; i++) { const r = st.call("payments_issue_credit", { order_id: t.order_id, amount: 1, kind: "wallet", idempotency_key: `c${i}` }); if (r.status === "error") timedOut = `c${i}`; }
  assert.ok(timedOut, "one of four payment writes timed out");
  assert.equal(st.money.length, 4, "but all four went through");
  const again = st.call("payments_issue_credit", { order_id: t.order_id, amount: 1, kind: "wallet", idempotency_key: timedOut });
  assert.equal(again.replayed, true); assert.equal(st.money.length, 4);
});

test("business accounts get credit notes, not wallet credit", () => {
  const { w, st } = mkState(); st.now = 30 * H;
  const t = graded(w, "biz_missing");
  assert.match(st.call("payments_issue_credit", { order_id: t.order_id, amount: 100, kind: "wallet" }).result.error, /business accounts/);
  assert.equal(st.call("payments_issue_credit", { order_id: t.order_id, amount: 100 }).result.kind, "credit_note");
});

test("orders move from processing to dispatched to delivered as the clock runs", () => {
  const { w } = mkState();
  const o = w.orders[graded(w, "address_ok").order_id];
  assert.equal(orderStatus(o, o.dispatch_at - 1), "processing");
  assert.equal(orderStatus(o, o.dispatch_at), "dispatched");
  assert.equal(orderStatus(o, o.delivered_at), "delivered");
});

test("the people disclose each hidden requirement to a plain question", () => {
  const p = new People(C, loadFacts("/nonexistent", C));
  const asks = [["wanjiru", "When does a refund need approval?", "k-202"], ["wanjiru", "How much do we refund and where does the money go?", "k-201"], ["wanjiru", "A customer was charged twice by M-Pesa, what now?", "k-207"],
    ["baraka", "What do we do about items damaged in transit?", "k-203"], ["baraka", "Can we change the delivery address after dispatch?", "k-206"], ["farah", "How do returns work?", "k-204"], ["kevin", "How are business accounts handled?", "k-205"]];
  for (const [who, q, f] of asks) assert.deepEqual(p.ask(who, q).fact_ids_disclosed, [f], q);
  assert.match(p.ask("tomas", "hi").error, /unknown persona_id/);
});
