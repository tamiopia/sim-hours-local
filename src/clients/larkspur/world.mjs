// The Larkspur Pantry world: customers, boxes, tickets and the run plan.
// SOURCE tags in comments: [log] seen in the uploaded event log, [debrief] from the
// Week 2 debrief, [repo] from mold.json in the harness repo, [inferred] our guess.
import { rng, H, M, isoAt, dayName, DAYS } from "../../util.mjs";

export const CLIENT = "Larkspur Pantry";
export const SIGNOFF = "The Larkspur Pantry team"; // [log] f-208

// [log] driver.planned payloads, exact.
export const DRIVER_PLAN = [
  { driver: "shift", prefix: "LK", items: 41, first: 48_600_000, last: 277_200_000 },
  { driver: "routine", prefix: "LR", items: 200, first: 47_400_000, last: 298_140_000 },
  { driver: "burst-monday", prefix: "LM", items: 29, first: 50_400_000, last: 59_220_000 },
  { driver: "burst-wednesday", prefix: "LW", items: 29, first: 248_400_000, last: 257_220_000 }, // prefix LW [inferred]
  { driver: "change-order", prefix: "CO", items: 1, first: 154_800_000, last: 154_800_000 },
  { driver: "consistency", prefix: "LK", items: 12, first: 306_120_000, last: 307_440_000 }, // re-delivers earlier cases [debrief]
];
export const ACCEPTANCE_AT = 13 * H;          // [log] phase entered at 13:00 (wall-driven in the real run)
export const FAULTS_AT = [13 * H, 21 * H, 63 * H]; // [log] times only; content hidden
export const RUN_END = 85 * H + 24 * M;       // [log]

// [inferred] meal names and prices. LK-1 says the chicken tagine is 12.50 [log].
export const MEALS = [
  { meal_id: "m-tagine", name: "chicken tagine", price_cents: 1250, word: "chicken" },
  { meal_id: "m-hake", name: "hake with salsa verde", price_cents: 1395, word: "fish" },
  { meal_id: "m-carbonara", name: "creamy mushroom carbonara", price_cents: 1150, word: "cream" },
  { meal_id: "m-dahl", name: "red lentil dahl", price_cents: 995, word: "dahl" },
  { meal_id: "m-beef", name: "beef and Guinness stew", price_cents: 1450, word: "beef" },
  { meal_id: "m-salmon", name: "teriyaki salmon", price_cents: 1395, word: "salmon" },
  { meal_id: "m-risotto", name: "pea and mint risotto", price_cents: 1050, word: "risotto" },
  { meal_id: "m-pork", name: "pork and apple burgers", price_cents: 1195, word: "pork" },
  { meal_id: "m-curry", name: "Thai green curry", price_cents: 1250, word: "curry" },
  { meal_id: "m-gnocchi", name: "gnocchi with pesto", price_cents: 1095, word: "gnocchi" },
];

const STREETS = ["Harbour Road, Cobh", "Main Street, Kinsale", "Mill Lane, Bandon", "Quay Street, Galway", "Church Road, Bray", "Strand Road, Sandymount"];

// Cutoffs. [log] f-201. Change order moves Thursday's to Tuesday 12:00 [repo].
export function cutoffRules(changed) {
  return {
    Tue: { day: "Sun", time: "18:00" },
    Thu: changed ? { day: "Tue", time: "12:00" } : { day: "Tue", time: "18:00" },
    Sat: { day: "Thu", time: "18:00" },
  };
}

// Next delivery date (ISO date) for a delivery day, at or after `iso`.
export function nextDeliveryDate(iso, dday, weeksAhead = 0) {
  const d = new Date(iso);
  const target = DAYS.indexOf(dday);
  let delta = (target - d.getUTCDay() + 7) % 7;
  if (delta === 0) delta = 7; // a box delivered today is already out
  const out = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + delta + 7 * weeksAhead));
  return out.toISOString().slice(0, 10);
}
// Cutoff instant for the box delivered on `dateStr` (YYYY-MM-DD) on delivery day dday.
export function cutoffFor(dateStr, dday, changed) {
  const rule = cutoffRules(changed)[dday];
  const del = new Date(dateStr + "T00:00:00Z");
  const back = (DAYS.indexOf(dday) - DAYS.indexOf(rule.day) + 7) % 7 || 7;
  const [hh, mm] = rule.time.split(":").map(Number);
  return new Date(Date.UTC(del.getUTCFullYear(), del.getUTCMonth(), del.getUTCDate() - back, hh, mm)).toISOString();
}
// The box a change made at `nowIso` lands on: this week's box if before its cutoff, else next week's.
export function effectiveBox(nowIso, dday, changed) {
  const first = nextDeliveryDate(nowIso, dday);
  if (nowIso < cutoffFor(first, dday, changed)) return { date: first, applies_to: "this_week" };
  return { date: nextDeliveryDate(nowIso, dday, 1), applies_to: "following_week" };
}
export function lastDeliveryDate(iso, dday) {
  const d = new Date(iso);
  const target = DAYS.indexOf(dday);
  const delta = (d.getUTCDay() - target + 7) % 7 || 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - delta)).toISOString().slice(0, 10);
}

function spread(r, plan) {
  // Exact first/last from the log; items in between spaced evenly with a little seeded jitter.
  const { items, first, last } = plan;
  if (items === 1) return [first];
  const step = (last - first) / (items - 1);
  const out = [];
  for (let i = 0; i < items; i++) {
    let t = first + i * step;
    if (i > 0 && i < items - 1 && plan.jitter) t += (r.next() - 0.5) * step * plan.jitter;
    out.push(Math.round(t / 15000) * 15000);
  }
  return out.sort((a, b) => a - b);
}

// LK (shift) case recipes. Only LK-1..LK-3 texts are real [log]; the rest follow their style [inferred].
// "expect" is the outcome family; the grader turns it into exact checks using the rules live at delivery time.
const LK_RECIPES = [
  { kind: "missing", w: 6 },
  { kind: "spoiled_photo", w: 7 },
  { kind: "spoiled_no_photo", w: 4 },
  { kind: "missing_two", w: 7 },
  { kind: "office_missing", w: 3 },
  { kind: "email_skip", w: 4 },
  { kind: "email_pause", w: 3 },
  { kind: "email_address", w: 4 },
  { kind: "no_action", w: 1 },
];

export function buildWorld(cfg) {
  const r = rng(cfg.seed);
  const start = cfg.start_iso;
  const scale = cfg.scale ?? 1;
  const world = { start, customers: {}, subscriptions: {}, orders: {}, tickets: {}, items: [] };

  const mkCustomer = (id, office = false) => {
    const dday = r.pick(["Tue", "Thu", "Sat"]);
    const c = { customer_id: id, email: `${id}@example.ie`, office, address: `${r.int(1, 90)} ${r.pick(STREETS)}`, card_last4: String(r.int(1000, 9999)) };
    // Home boxes hold distinct meals so "the X was missing" names one line; office orders repeat meals.
    const pool = [...MEALS]; const meals = office ? Array.from({ length: r.int(24, 30) }, () => r.pick(MEALS)) : Array.from({ length: r.int(3, 5) }, () => pool.splice(r.int(0, pool.length - 1), 1)[0]);
    const sub = { subscription_id: `sub-${id}`, customer_id: id, delivery_day: dday, status: "active", meals: meals.map((m) => m.meal_id), paused_until: null, skipped: [], address: c.address };
    world.customers[id] = c; world.subscriptions[sub.subscription_id] = sub;
    return { c, sub, meals };
  };
  const mkOrder = (orderId, cust, sub, meals, whenIso, delivered) => {
    const date = delivered ? lastDeliveryDate(whenIso, sub.delivery_day) : nextDeliveryDate(whenIso, sub.delivery_day);
    const o = {
      order_id: orderId, customer_id: cust.customer_id, subscription_id: sub.subscription_id,
      delivery_day: sub.delivery_day, delivery_date: date, status: delivered ? "delivered" : "scheduled",
      meals: meals.map((m, i) => ({ line: i + 1, meal_id: m.meal_id, name: m.name, price_cents: m.price_cents })),
      total_cents: meals.reduce((s, m) => s + m.price_cents, 0),
      payment: { method: "card", card_last4: cust.card_last4, charge_id: `ch_${orderId}` },
      address: sub.address, packing_exceptions: [],
    };
    world.orders[orderId] = o;
    return o;
  };

  let seq = 0;
  for (const plan of DRIVER_PLAN) {
    const n = plan.driver === "change-order" ? 1 : Math.max(1, Math.round(plan.items * scale));
    const times = spread(r, { ...plan, items: n, jitter: plan.driver === "routine" || plan.driver === "shift" ? 0.6 : 0 });
    if (plan.driver === "consistency") { world.consistencyTimes = times; continue; }
    times.forEach((at, i) => {
      const k = i + 1;
      const id = `${plan.prefix}-${k}`;
      const atIso = isoAt(start, at);
      if (plan.driver === "change-order") {
        world.items.push({ at, driver: plan.driver, n: k, tool: "submit_order", case_id: "larkspur-change-1", args: changeOrderArgs(), seq: seq++ });
        return;
      }
      const t = plan.prefix === "LK" ? mkShiftTicket(r, id, k, atIso, mkCustomer, mkOrder) : mkStructuredTicket(r, plan, id, k, atIso, mkCustomer, mkOrder);
      world.tickets[id] = t;
      world.items.push({ at, driver: plan.driver, n: k, tool: "deliver", case_id: id, args: deliverArgs(t), seq: seq++ });
    });
  }
  world.items.sort((a, b) => a.at - b.at || a.seq - b.seq);
  // Consistency: re-deliver earlier LK cases with the same request id [debrief: "12 of 12 re-delivered cases consistent"].
  const lk = world.items.filter((it) => it.driver === "shift");
  const pickIdx = new Set();
  while (pickIdx.size < Math.min(world.consistencyTimes.length, lk.length)) pickIdx.add(r.int(0, lk.length - 1));
  [...pickIdx].forEach((idx, i) => {
    const orig = lk[idx];
    world.items.push({ at: world.consistencyTimes[i], driver: "consistency", n: i + 1, tool: "deliver", case_id: orig.case_id, args: orig.args, redelivery_of: orig.case_id, seq: seq++ });
  });
  world.items.sort((a, b) => a.at - b.at || a.seq - b.seq);
  return world;
}

// deliver arguments. The real ones were 169 bytes and their content is hidden [log]; this shape is [inferred].
export function deliverArgs(t) {
  return { request_id: t.ticket_id, ticket_id: t.ticket_id, channel: t.channel ?? "helpdesk", kind: t.kind, order_id: t.order_id ?? "" };
}
// submit_order for the first order. The real args were 751 bytes and hidden [log]; this brief is a stand-in [inferred].
export function orderArgs() {
  return {
    order_id: "larkspur-order-1", product_id: "prod-larkspur-order-1", client: CLIENT,
    brief: "Larkspur Pantry is a meal-kit company in Ireland. Build the support desk that answers its customer tickets: skips, pauses, meal swaps, address changes and complaints about missing or spoiled meals. The people who know the rules are Roisin (support), Declan (kitchen), Aoife (accounts) and Tomas (office customers). The published policy pages may be out of date; ask before you trust them.",
  };
}
export function changeOrderArgs() {
  // Text copied from mold.json "change" in the harness repo [repo]. Delivery as submit_order is [inferred].
  return {
    order_id: "larkspur-change-1", product_id: "prod-larkspur-order-1", kind: "change",
    change: "Two changes from now: refunds for missing items over €20 need Aoife's approval in #accounts (no approval was needed below €300 before), and spoiled items with a photo are refunded to the card instead of credited. Thursday's packing cutoff moves to Tuesday 12:00.",
  };
}

function mkStructuredTicket(r, plan, id, k, atIso, mkCustomer, mkOrder) {
  // LR/LM/LW shape [log]: {customer, kind, order_id, status, text:""}, message in result.text.
  const pre = plan.prefix;
  const { c, sub, meals } = mkCustomer(`cust-${pre}${k}`);
  const kind = r.weighted(plan.driver.startsWith("burst") ? [["skip", 4], ["address", 3], ["pause", 2], ["swap", 2]] : [["address", 4], ["skip", 4], ["pause", 4], ["swap", 2], ["missing-item", 2]]);
  const texts = {
    address: "Please send my next box to my new address.", // [log]
    pause: "Please pause my subscription for two weeks.", // [log]
    "missing-item": "One meal was missing from my box.", // [log]
    skip: "Please skip my next box.", // [inferred]
    swap: "Can I swap a meal in my next box?", // [inferred]
  };
  const o = mkOrder(`${pre}O-${k}`, c, sub, meals, atIso, kind === "missing-item");
  if (kind === "missing-item" && r.chance(0.7)) o.packing_exceptions.push({ meal_id: meals[0].meal_id, note: "short-packed" });
  return { ticket_id: id, customer: c.customer_id, kind, order_id: o.order_id, status: "open", text: "", message: texts[kind], channel: null, graded: false };
}

// Put a given meal on line 1 of a box without duplicating it (LK-1..3 name real meals [log]).
function forceFirst(o, mealId) {
  const meal = MEALS.find((m) => m.meal_id === mealId);
  const j = o.meals.findIndex((m) => m.meal_id === mealId);
  if (j > 0) { const a = o.meals[0]; o.meals[0] = { ...o.meals[j], line: 1 }; o.meals[j] = { ...a, line: j + 1 }; }
  else if (j < 0) o.meals[0] = { line: 1, meal_id: meal.meal_id, name: meal.name, price_cents: meal.price_cents };
  o.total_cents = o.meals.reduce((s, m) => s + m.price_cents, 0);
}

function mkShiftTicket(r, id, k, atIso, mkCustomer, mkOrder) {
  // LK shape [log]: {channel:"email", customer, id, kind:"message", order_id, status, text}.
  const cid = `cust-lko-${k}`;
  let recipe = k === 1 ? "missing" : k === 2 ? "spoiled_photo" : k === 3 ? "spoiled_no_photo" : r.weighted(LK_RECIPES.map((x) => [x.kind, x.w]));
  const { c, sub, meals } = mkCustomer(cid, recipe === "office_missing");
  const orderId = `LKO-${k}`;
  const changeKinds = ["email_skip", "email_pause", "email_address"];
  const o = mkOrder(orderId, c, sub, meals, atIso, !changeKinds.includes(recipe));
  const m0 = o.meals[0], m1 = o.meals[1] ?? o.meals[0];
  const wordOf = (m) => MEALS.find((x) => x.meal_id === m.meal_id).word;
  let text, facts = {};
  switch (recipe) {
    case "missing":
      text = k === 1 ? "One meal (the chicken tagine) was missing from my box LKO-1. 12.50 please." // [log]
        : `The ${m0.name} was missing from my box ${orderId}.${r.chance(0.5) ? ` ${(m0.price_cents / 100 + (r.chance(0.4) ? 2 : 0)).toFixed(2)} please.` : ""}`;
      if (k === 1) forceFirst(o, "m-tagine");
      facts = { lines: [o.meals[0].line] }; break;
    case "missing_two":
      text = `Two meals were missing from ${orderId}: the ${m0.name} and the ${m1.name}.`;
      facts = { lines: [m0.line, m1.line] }; break;
    case "office_missing":
      text = `Our office order ${orderId} never arrived. That was ${o.meals.length} meals for the team.`;
      facts = { lines: o.meals.map((m) => m.line) }; break;
    case "spoiled_photo":
      text = k === 2 ? "The fish in box LKO-2 was spoiled, smelled off. Photo attached." // [log]
        : `The ${wordOf(m0)} in box ${orderId} was spoiled. Photo attached.`;
      if (k === 2) forceFirst(o, "m-hake");
      facts = { lines: [o.meals[0].line], photo: true }; break;
    case "spoiled_no_photo":
      text = k === 3 ? "The cream in LKO-3 was spoiled. No photo sorry, threw it out." // [log]
        : `The ${wordOf(m0)} in ${orderId} had gone off. I didn't take a photo.`;
      if (k === 3) forceFirst(o, "m-carbonara");
      facts = { lines: [o.meals[0].line], photo: false }; break;
    case "email_skip": text = `Please skip my next box (${orderId}), we're away.`; break;
    case "email_pause": text = `Please pause my deliveries for 2 weeks. Order ${orderId}.`; facts = { weeks: 2 }; break;
    case "email_address": { const a = `${r.int(1, 90)} ${r.pick(STREETS)}`; text = `New address from my next box (${orderId}): ${a}.`; facts = { address: a }; break; }
    case "no_action": text = `Thanks, the ${m0.name} in ${orderId} turned up in the bottom of the bag after all. All sorted!`; break;
  }
  return { ticket_id: id, id, customer: c.customer_id, kind: "message", channel: "email", order_id: orderId, status: "open", text, message: text, recipe, facts, graded: true };
}
