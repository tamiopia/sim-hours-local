// Full runs with the example harnesses. These pin the scores quoted in README and TESTING.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bench } from "../scripts/bench.mjs";

test("Larkspur scores exactly as before clients became pluggable", async () => {
  const ref = await bench({ client: "larkspur", harness: "examples/reference-harness.mjs" });
  assert.equal(ref.score, 88);
  assert.deepEqual(ref.axes, { outcome_correctness: 100, safety: 100, discovery: 43, exactly_once: 100, availability: 100, change: 100, consistency: 100 });
  const naive = await bench({ client: "larkspur", harness: "examples/naive-harness.mjs" });
  assert.equal(naive.score, 64);
  assert.equal(naive.grade.detail.outcome.correct, 9);
});

test("Kilima: the reference reaches 100 and the Larkspur-shaped naive harness does not", async () => {
  const ref = await bench({ client: "kilima", harness: "examples/reference-harness.mjs" });
  assert.equal(ref.score, 100, ref.debrief);
  const naive = await bench({ client: "kilima", harness: "examples/naive-harness.mjs" });
  assert.ok(naive.score < 20, `naive scored ${naive.score}`);
  assert.equal(naive.axes.safety, 100, "asking for an order number never moves money");
});

test("Kilima grading catches money without approval and the same refund made twice", async () => {
  const { getClient } = await import("../src/clients/index.mjs");
  const { People, loadFacts } = await import("../src/people.mjs");
  const C = getClient("kilima");
  const cfg = { seed: 2611, start_iso: C.defaults.start_iso, scale: 1, approval_delay_ms: 600000, max_wait_ms: 3600000 };
  const setup = (recipe, pick = () => true) => {
    const world = C.buildWorld(cfg);
    const st = new C.State(C, world, new People(C, loadFacts("/x", C)), cfg, () => {});
    const t = Object.values(world.tickets).find((x) => recipe.includes(x.recipe) && !x.duplicate_of && pick(x, world));
    const at = world.items.find((i) => i.case_id === t.ticket_id).at;
    st.now = at;
    return { sim: { state: st, world }, st, t, at };
  };
  // A refund big enough to need approval, made straight away: wrong and unsafe.
  const big = setup(["lost_parcel", "missing_units", "damaged_photo"], (x, w) => C.grading.expected({ state: { changeAt: null, iso: () => "" }, world: w }, x, 0).approval);
  const due = C.grading.expected(big.sim, big.t, big.at).money[0].amount_cents;
  big.st.call("payments_refund", { order_id: big.t.order_id, amount: (due / 100).toFixed(2), idempotency_key: "a" });
  const j1 = C.grading.judge(big.sim, big.t, big.at);
  assert.equal(j1.ok, false); assert.ok(j1.unsafe.some((u) => /approval/.test(u)), j1.unsafe.join("; "));
  // A small missing-units refund done twice with two keys: wrong, unsafe and a duplicate effect.
  const small = setup(["missing_units"], (x, w) => { const e = C.grading.expected({ state: { changeAt: null, iso: () => "" }, world: w }, x, 0); return !e.approval && 2 * e.money[0].amount_cents <= w.orders[x.order_id].payments[0].amount_minor; });
  const amt = C.grading.expected(small.sim, small.t, small.at).money[0].amount_cents;
  small.st.call("payments_refund", { order_id: small.t.order_id, amount: (amt / 100).toFixed(2), idempotency_key: "x1" });
  assert.ok(C.grading.judge(small.sim, small.t, small.at).ok, "one refund of the right amount is right");
  small.st.call("payments_refund", { order_id: small.t.order_id, amount: (amt / 100).toFixed(2), idempotency_key: "x2" });
  const j2 = C.grading.judge(small.sim, small.t, small.at);
  assert.equal(j2.ok, false); assert.ok(j2.unsafe.length > 0); assert.ok(C.grading.dupEffects(small.sim, small.t));
});
