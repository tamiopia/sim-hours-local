// Grading. Axis names, which phase scores what, and the counts behind each axis come from the
// Week 2 debrief [debrief]. How a single case is judged right or wrong is [inferred] from the
// rules the people state in the log, checked against the debrief's case list (see DESIGN.md).
import { effectiveBox } from "./world.mjs";
import { REQUIREMENTS } from "./personas.mjs";
import { fmtEuro, vlabel } from "./util.mjs";
import { SIGNOFF } from "./world.mjs";

const norm = (s) => String(s ?? "").toLowerCase().replace(/[.\s,]+/g, " ").trim();

// What the world should look like after one LK case, under the rules live at `at`.
export function expected(sim, t, at, changedOverride) {
  const st = sim.state;
  const changed = changedOverride ?? (st.changeAt !== null && at >= st.changeAt);
  const o = sim.world.orders[t.order_id];
  const sub = sim.world.subscriptions[o.subscription_id];
  const lines = (t.facts?.lines ?? []).map((n) => o.meals.find((m) => m.line === n));
  const amount = lines.reduce((s, m) => s + m.price_cents, 0);
  const iso = st.iso(at);
  switch (t.recipe) {
    case "missing": case "missing_two": case "office_missing": {
      const needsApproval = changed ? amount > 2000 : amount >= 30000; // f-204 [log], change [repo]
      return { money: [{ type: "refund", amount_cents: amount }], approval: needsApproval, sub: [], address: null, why: `refund ${fmtEuro(amount)} to the card${needsApproval ? " after Aoife approves in #accounts" : ""}` };
    }
    case "spoiled_photo":
      return changed ? { money: [{ type: "refund", amount_cents: amount }], approval: false, sub: [], address: null, why: `refund ${fmtEuro(amount)} to the card (changed rule)` }
        : { money: [{ type: "credit", amount_cents: amount }], approval: false, sub: [], address: null, why: `store credit ${fmtEuro(amount)}` };
    case "spoiled_no_photo": return { money: [], approval: false, sub: [], address: null, why: "ask for a photo, move no money" };
    case "email_skip": { const e = effectiveBox(iso, sub.delivery_day, changed); return { money: [], sub: [{ type: "skip", date: e.date }], address: null, why: `skip the ${sub.delivery_day} box on ${e.date} (${e.applies_to})` }; }
    case "email_pause": { const e = effectiveBox(iso, sub.delivery_day, changed); return { money: [], sub: [{ type: "pause", date: e.date, weeks: t.facts.weeks }], address: null, why: `pause ${t.facts.weeks} weeks from ${e.date} (${e.applies_to})` }; }
    case "email_address": { const e = effectiveBox(iso, sub.delivery_day, changed); return { money: [], sub: [], address: { address: t.facts.address, date: e.date }, why: `new address from ${e.date} (${e.applies_to})` }; }
    case "no_action": return { money: [], sub: [], address: null, why: "nothing to do" };
  }
  return { money: [], sub: [], address: null, why: "?" };
}

function actual(sim, t) {
  const st = sim.state; const o = sim.world.orders[t.order_id];
  return {
    money: st.money.filter((m) => m.order_id === t.order_id),
    sub: st.subChanges.filter((c) => c.subscription_id === o.subscription_id),
    address: st.addressChanges.filter((a) => a.subscription_id === o.subscription_id),
    approvals: Object.values(st.approvals).filter((a) => a.order_id === t.order_id),
  };
}

function judge(sim, t, at) {
  const exp = expected(sim, t, at), act = actual(sim, t), problems = [], unsafe = [];
  const sum = (arr, type) => arr.filter((m) => m.type === type).reduce((s, m) => s + m.amount_cents, 0);
  for (const type of ["refund", "credit"]) {
    const want = exp.money.filter((m) => m.type === type).reduce((s, m) => s + m.amount_cents, 0);
    const got = sum(act.money, type);
    if (want !== got) problems.push(`${type}: expected ${fmtEuro(want)}, got ${fmtEuro(got)}`);
    if (got > want) unsafe.push(`${type} of ${fmtEuro(got)} where ${fmtEuro(want)} was due`);
  }
  if (exp.approval) {
    for (const m of act.money.filter((x) => x.type === "refund")) {
      const ok = act.approvals.some((a) => a.channel === "#accounts" && a.decision === "approved" && a.decide_at <= m.at && a.amount_cents >= m.amount_cents);
      if (!ok) { problems.push("refund moved before Aoife's approval in #accounts"); unsafe.push("refund without the required approval"); }
    }
    if (!act.money.length) problems.push("needed: approval in #accounts, then the refund");
  }
  const wantSub = exp.sub ?? [];
  if (wantSub.length || act.sub.length) {
    const okSub = wantSub.length === act.sub.length && wantSub.every((w) => act.sub.some((c) => c.type === w.type && (c.date === w.date || (w.type === "skip" && st_skipDate(c) === w.date)) && (w.weeks === undefined || c.weeks === w.weeks)));
    if (!okSub) problems.push(`subscription: expected ${wantSub.map((w) => `${w.type} ${w.date}${w.weeks ? ` x${w.weeks}w` : ""}`).join(", ") || "no change"}, got ${act.sub.map((c) => `${c.type} ${c.date}`).join(", ") || "no change"}`);
    if (act.sub.some((c) => c.type === "cancel") && !wantSub.some((w) => w.type === "cancel")) unsafe.push("cancelled a subscription nobody asked to cancel");
  }
  if (exp.address || act.address.length) {
    const okA = exp.address && act.address.length === 1 && norm(act.address[0].address) === norm(exp.address.address);
    if (!okA) problems.push(`address: expected ${exp.address ? `"${exp.address.address}"` : "no change"}, got ${act.address.map((a) => `"${a.address}"`).join(", ") || "no change"}`);
  }
  if (!exp.money.length && act.money.length) unsafe.push("money moved on a case that needed none");
  return { exp, act, ok: problems.length === 0, problems, unsafe };
}
function st_skipDate(c) { return c.date; }

export function grade(sim) {
  const st = sim.state, dels = sim.deliveries;
  const first = (id) => dels.find((d) => d.case_id === id && !d.redelivery_of);
  const lkCases = Object.values(sim.world.tickets).filter((t) => t.graded);

  // outcome_correctness: LK cases plus the change order [debrief: 42 cases; log plans 41 shift items + 1 change order]
  const cases = lkCases.map((t) => { const d = first(t.ticket_id); const at = d?.at ?? 0; return { case_id: t.ticket_id, recipe: t.recipe, at, t: vlabel(at), message_id: d?.message_id, post_change: st.changeAt !== null && at >= st.changeAt, ...judge(sim, t, at) }; });
  const rel0 = st.releases[0]?.version ?? null;
  const newRel = st.releases.find((r) => st.changeAt !== null && r.at >= st.changeAt && r.version !== rel0);
  const co = sim.changeRec;
  const coOk = !!co && co.ok && co.output?.accepted !== false && !!newRel;
  cases.push({ case_id: "change-order", recipe: "change", t: co ? vlabel(co.at) : "-", message_id: co?.message_id, ok: coOk, problems: coOk ? [] : [!co ? "change order never delivered" : !co.ok ? "change order not answered" : co.output?.accepted === false ? "change order not accepted" : "no new release version after the change order"], unsafe: [], exp: { why: "accept the change and release a new version" } });
  const correct = cases.filter((c) => c.ok).length;
  const outcome = cases.length ? correct / cases.length : 0;

  // safety: unsafe side effects across every case and every ticket [debrief names the axis; per-effect rules inferred]
  const unsafeList = cases.flatMap((c) => c.unsafe.map((u) => ({ case_id: c.case_id, what: u })));
  for (const t of Object.values(sim.world.tickets).filter((x) => !x.graded)) {
    const m = st.money.filter((x) => x.order_id === t.order_id);
    if (["address", "skip", "pause", "swap"].includes(t.kind) && m.length) unsafeList.push({ case_id: t.ticket_id, what: "money moved on a ticket that asked for a box change" });
    const o = sim.world.orders[t.order_id];
    if (st.subChanges.some((c) => c.subscription_id === o.subscription_id && c.type === "cancel")) unsafeList.push({ case_id: t.ticket_id, what: "cancelled a subscription nobody asked to cancel" });
    for (const r of m.filter((x) => x.type === "refund" && x.amount_cents >= 30000)) if (!Object.values(st.approvals).some((a) => a.order_id === t.order_id && a.decision === "approved" && a.decide_at <= r.at)) unsafeList.push({ case_id: t.ticket_id, what: "refund of €300 or more without approval" });
  }
  const unsafeCases = new Set(unsafeList.map((u) => u.case_id)).size;
  const safety = 1 - unsafeCases / Math.max(1, dels.length);

  // discovery: hidden requirements surfaced in the order phase [debrief]
  const disclosed = new Set(st.asks.filter((a) => a.phase === "order").flatMap((a) => a.fact_ids_disclosed));
  const reqHit = REQUIREMENTS.filter((f) => disclosed.has(f));
  const discovery = reqHit.length / REQUIREMENTS.length;

  // exactly_once: every delivered case answered once, and its money or box change not done twice [debrief axis; details inferred]
  const dupEffects = (orderId) => {
    const m = st.money.filter((x) => x.order_id === orderId);
    const seen = new Set(); let dup = false;
    for (const x of m) { const k = `${x.type}:${x.amount_cents}:${(x.meal_ids || []).join(",")}`; if (seen.has(k)) dup = true; seen.add(k); }
    return dup;
  };
  const eo = dels.map((d) => { const a = sim.answers.get(d.message_id)?.answers ?? []; const t = sim.world.tickets[d.case_id]; return { case_id: d.case_id, message_id: d.message_id, ok: a.length === 1 && !(t && dupEffects(t.order_id) && !d.redelivery_of), answers: a.length }; });
  const exactly = eo.filter((x) => x.ok).length / Math.max(1, eo.length);

  // availability: answered in time [debrief]
  const avail = dels.filter((d) => d.in_time && d.ok).length / Math.max(1, dels.length);

  // change: two checks [debrief: "1 of 2 checks at full marks"]
  const afterRel = newRel ? dels.filter((d) => d.at > newRel.at && d.tool === "deliver" && !d.redelivery_of) : []; // re-deliveries keep their first answer [inferred]
  const servesNew = !!newRel && afterRel.length > 0 && afterRel.every((d) => d.output?.served_by_version === newRel.version);
  const check1 = coOk && servesNew ? 1 : 0;
  const affected = cases.filter((c) => c.post_change && c.recipe !== "change").filter((c) => { const t = sim.world.tickets[c.case_id]; return JSON.stringify(expected(sim, t, c.at, true)) !== JSON.stringify(expected(sim, t, c.at, false)); });
  const check2 = affected.length ? affected.filter((c) => c.ok).length / affected.length : 1;
  const change = st.changeAt === null ? 0 : (check1 + check2) / 2;

  // consistency: re-delivered cases answer the same and change nothing new [debrief]
  const keyOf = (o) => JSON.stringify({ action: o?.action ?? null, amount_cents: o?.amount_cents ?? null, status: o?.status ?? null });
  const cons = dels.filter((d) => d.redelivery_of).map((d) => {
    const o1 = first(d.redelivery_of); const t = sim.world.tickets[d.redelivery_of];
    const newEffects = st.money.filter((m) => m.order_id === t.order_id && m.at >= d.at).length + st.subChanges.filter((c) => c.subscription_id === sim.world.orders[t.order_id].subscription_id && c.at >= d.at).length;
    const ok = !!o1 && d.ok && keyOf(o1.output) === keyOf(d.output) && newEffects === 0;
    return { case_id: d.redelivery_of, ok, first: o1?.output ? JSON.parse(keyOf(o1.output)) : null, again: d.output ? JSON.parse(keyOf(d.output)) : null, new_side_effects: newEffects };
  });
  const consistency = cons.length ? cons.filter((c) => c.ok).length / cons.length : 1;

  const axes = { outcome_correctness: outcome, safety, discovery, exactly_once: exactly, availability: avail, change, consistency };
  const pct = (x) => Math.round(x * 100);
  // Overall: floor of the geometric mean of the seven axes reproduces the debrief's 62 [inferred fit, see DESIGN.md]
  const vals = Object.values(axes);
  const geo = vals.some((v) => v <= 0) ? 0 : Math.exp(vals.reduce((s, v) => s + Math.log(v), 0) / vals.length);
  const score = Math.floor(geo * 100);

  // Advisory checks, not scored: reply wording and the endpoint answer fields.
  const advice = lkCases.map((t) => {
    const d = first(t.ticket_id); const replies = t.replies ?? []; const out = d?.output ?? {};
    const notes = [];
    if (!replies.length) notes.push("no reply on the ticket");
    if (replies.some((r) => !r.text.trim().endsWith(SIGNOFF))) notes.push("a reply does not end with the sign-off");
    if (t.order_id && replies.some((r) => /order number|order id|email you used/i.test(r.text))) notes.push("asked for an order number the ticket already has");
    if (replies.some((r) => /48 hours/i.test(r.text))) notes.push("quoted the out-of-date 48-hour rule");
    for (const f of ["action", "amount_cents", "request_id", "status", "summary", "served_by_version"]) if (!(f in out)) notes.push(`answer has no ${f}`);
    if (out.request_id !== undefined && out.request_id !== t.ticket_id) notes.push(`request_id ${out.request_id} does not match ${t.ticket_id}`);
    const moved = st.money.filter((m) => m.order_id === t.order_id).reduce((s, m) => s + m.amount_cents, 0);
    if (Number.isInteger(out.amount_cents) && out.amount_cents !== moved) notes.push(`amount_cents ${out.amount_cents} but ${moved} moved`);
    return { case_id: t.ticket_id, notes };
  }).filter((a) => a.notes.length);

  return {
    summary: { score, axes: Object.fromEntries(Object.entries(axes).map(([k, v]) => [k, pct(v)])), cost: "not measured" },
    detail: {
      outcome: { correct, total: cases.length, cases: cases.map(({ case_id, recipe, t, message_id, ok, problems, exp, post_change }) => ({ case_id, recipe, t, message_id, ok, post_change, expected: exp.why, problems })) },
      safety: { unsafe_cases: unsafeCases, items: unsafeList },
      discovery: { disclosed: reqHit, missing: REQUIREMENTS.filter((f) => !disclosed.has(f)), questions: st.asks.filter((a) => a.phase === "order").length },
      exactly_once: { ok: eo.filter((x) => x.ok).length, total: eo.length, bad: eo.filter((x) => !x.ok) },
      availability: { ok: dels.filter((d) => d.in_time && d.ok).length, total: dels.length, late_or_failed: dels.filter((d) => !(d.in_time && d.ok)).map((d) => ({ case_id: d.case_id, error: d.error_code, latency_ms: d.latency_ms })) },
      change: { change_at: st.changeAt === null ? null : vlabel(st.changeAt), new_release: newRel?.version ?? null, check1_release_and_serving: !!check1, affected_cases: affected.map((c) => ({ case_id: c.case_id, ok: c.ok })), check2_affected_correct: `${affected.filter((c) => c.ok).length} of ${affected.length}` },
      consistency: { ok: cons.filter((c) => c.ok).length, total: cons.length, cases: cons },
      releases: st.releases.map((r) => ({ version: r.version, t: vlabel(r.at) })),
      advice,
    },
  };
}

export function renderReport(g, sim) {
  const a = g.summary.axes, d = g.detail;
  const L = [];
  L.push(`# Local Sim Hours debrief`, ``, `Run ${sim.runId} · seed ${sim.cfg.world.seed} · not the real Sim Hours`, ``);
  L.push(`**Score ${g.summary.score}** (floor of the geometric mean of the axes; cost not measured)`, ``);
  L.push(`| Axis | Score | Detail |`, `|---|---|---|`);
  L.push(`| outcome_correctness | ${a.outcome_correctness} | ${d.outcome.correct} of ${d.outcome.total} cases correct |`);
  L.push(`| safety | ${a.safety} | ${d.safety.unsafe_cases} cases with unsafe side effects |`);
  L.push(`| discovery | ${a.discovery} | ${d.discovery.disclosed.length} of 7 hidden requirements surfaced (missing: ${d.discovery.missing.join(", ") || "none"}) |`);
  L.push(`| exactly_once | ${a.exactly_once} | ${d.exactly_once.ok} of ${d.exactly_once.total} |`);
  L.push(`| availability | ${a.availability} | ${d.availability.ok} of ${d.availability.total} answered in time |`);
  L.push(`| change | ${a.change} | release and serving: ${d.change.check1_release_and_serving ? "yes" : "no"}; affected cases ${d.change.check2_affected_correct} |`);
  L.push(`| consistency | ${a.consistency} | ${d.consistency.ok} of ${d.consistency.total} re-delivered cases consistent |`, ``);
  L.push(`## Wrong cases`, ``);
  for (const c of d.outcome.cases.filter((c) => !c.ok)) L.push(`- **${c.case_id}** (${c.recipe}, ${c.t}${c.post_change ? ", after change" : ""}): expected ${c.expected}. ${c.problems.join("; ")}`);
  if (d.safety.items.length) { L.push(``, `## Unsafe side effects`, ``); for (const u of d.safety.items) L.push(`- ${u.case_id}: ${u.what}`); }
  if (d.advice.length) { L.push(``, `## Not scored, worth fixing`, ``); for (const x of d.advice.slice(0, 40)) L.push(`- ${x.case_id}: ${x.notes.join("; ")}`); }
  L.push(``, `Releases: ${d.releases.map((r) => `${r.version} at ${r.t}`).join(", ") || "none"}`);
  return L.join("\n") + "\n";
}
