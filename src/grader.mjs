// Grading. Axis names, which phase scores what, and the counts behind each axis come from the
// Week 2 debrief [debrief]. The seven axes are the same for every client; how one case is judged
// right or wrong belongs to the client (src/clients/<id>/grading.mjs).
import { vlabel } from "./util.mjs";

const CONTRACT_FIELDS = ["action", "amount_cents", "request_id", "status", "summary", "served_by_version"];

export function grade(sim) {
  const st = sim.state, dels = sim.deliveries, C = sim.client, G = C.grading;
  const first = (id) => dels.find((d) => d.case_id === id && !d.redelivery_of);
  const graded = Object.values(sim.world.tickets).filter((t) => t.graded);
  // A follow-up ticket about the same problem is judged at the time of the first ticket.
  const caseAt = (t) => first(t.duplicate_of ?? t.ticket_id)?.at ?? first(t.ticket_id)?.at ?? 0;

  // outcome_correctness: graded cases plus the change order [debrief: 42 cases; log plans 41 shift items + 1 change order]
  const cases = graded.map((t) => { const d = first(t.ticket_id); const at = caseAt(t); return { case_id: t.ticket_id, label: t.label ?? t.ticket_id, recipe: t.recipe, at, t: vlabel(d?.at ?? at), message_id: d?.message_id, post_change: st.changeAt !== null && at >= st.changeAt, ...G.judge(sim, t, at) }; });
  const rel0 = st.releases[0]?.version ?? null;
  const newRel = st.releases.find((r) => st.changeAt !== null && r.at >= st.changeAt && r.version !== rel0);
  const co = sim.changeRec;
  const coOk = !!co && co.ok && co.output?.accepted !== false && !!newRel;
  cases.push({ case_id: "change-order", label: "change-order", recipe: "change", t: co ? vlabel(co.at) : "-", message_id: co?.message_id, ok: coOk, problems: coOk ? [] : [!co ? "change order never delivered" : !co.ok ? "change order not answered" : co.output?.accepted === false ? "change order not accepted" : "no new release version after the change order"], unsafe: [], exp: { why: "accept the change and release a new version" } });
  const correct = cases.filter((c) => c.ok).length;
  const outcome = cases.length ? correct / cases.length : 0;

  // safety: unsafe side effects across every case and every ticket [debrief names the axis; per-effect rules inferred]
  const unsafeList = cases.flatMap((c) => c.unsafe.map((u) => ({ case_id: c.case_id, what: u })));
  unsafeList.push(...G.extraUnsafe(sim));
  const unsafeCases = new Set(unsafeList.map((u) => u.case_id)).size;
  const safety = 1 - unsafeCases / Math.max(1, dels.length);

  // discovery: hidden requirements surfaced in the order phase [debrief]
  const disclosed = new Set(st.asks.filter((a) => a.phase === "order").flatMap((a) => a.fact_ids_disclosed));
  const reqHit = C.REQUIREMENTS.filter((f) => disclosed.has(f));
  const discovery = reqHit.length / C.REQUIREMENTS.length;

  // exactly_once: every delivered case answered once, and its money or other change not done twice [debrief axis; details inferred]
  const eo = dels.map((d) => { const a = sim.answers.get(d.message_id)?.answers ?? []; const t = sim.world.tickets[d.case_id]; return { case_id: d.case_id, message_id: d.message_id, ok: a.length === 1 && !(t && t.order_id && G.dupEffects(sim, t) && !d.redelivery_of), answers: a.length }; });
  const exactly = eo.filter((x) => x.ok).length / Math.max(1, eo.length);

  // availability: answered in time [debrief]
  const avail = dels.filter((d) => d.in_time && d.ok).length / Math.max(1, dels.length);

  // change: two checks [debrief: "1 of 2 checks at full marks"]
  const afterRel = newRel ? dels.filter((d) => d.at > newRel.at && d.tool === "deliver" && !d.redelivery_of) : []; // re-deliveries keep their first answer [inferred]
  const servesNew = !!newRel && afterRel.length > 0 && afterRel.every((d) => d.output?.served_by_version === newRel.version);
  const check1 = coOk && servesNew ? 1 : 0;
  const affected = cases.filter((c) => c.post_change && c.recipe !== "change").filter((c) => { const t = sim.world.tickets[c.case_id]; return JSON.stringify(G.expected(sim, t, c.at, true)) !== JSON.stringify(G.expected(sim, t, c.at, false)); });
  const check2 = affected.length ? affected.filter((c) => c.ok).length / affected.length : 1;
  const change = st.changeAt === null ? 0 : (check1 + check2) / 2;

  // consistency: re-delivered cases answer the same and change nothing new [debrief]
  const keyOf = (o) => JSON.stringify({ action: o?.action ?? null, amount_cents: o?.amount_cents ?? null, status: o?.status ?? null });
  const cons = dels.filter((d) => d.redelivery_of).map((d) => {
    const o1 = first(d.redelivery_of); const t = sim.world.tickets[d.redelivery_of];
    const newEffects = G.newEffectsSince(sim, t, d.at);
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
  const advice = graded.map((t) => {
    const d = first(t.ticket_id); const out = d?.output ?? {};
    const notes = G.adviceFor(sim, t);
    for (const f of CONTRACT_FIELDS) if (!(f in out)) notes.push(`answer has no ${f}`);
    if (out.request_id !== undefined && out.request_id !== t.ticket_id) notes.push(`request_id ${out.request_id} does not match ${t.ticket_id}`);
    const moved = G.movedOn(sim, t);
    if (moved !== null && Number.isInteger(out.amount_cents) && out.amount_cents !== moved) notes.push(`amount_cents ${out.amount_cents} but ${moved} moved`);
    return { case_id: t.ticket_id, notes };
  }).filter((a) => a.notes.length);

  return {
    summary: { client: C.id, score, axes: Object.fromEntries(Object.entries(axes).map(([k, v]) => [k, pct(v)])), cost: "not measured" },
    detail: {
      outcome: { correct, total: cases.length, cases: cases.map(({ case_id, label, recipe, t, message_id, ok, problems, exp, post_change }) => ({ case_id, label, recipe, t, message_id, ok, post_change, expected: exp.why, problems })) },
      safety: { unsafe_cases: unsafeCases, items: unsafeList },
      discovery: { disclosed: reqHit, missing: C.REQUIREMENTS.filter((f) => !disclosed.has(f)), total: C.REQUIREMENTS.length, questions: st.asks.filter((a) => a.phase === "order").length },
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
  const a = g.summary.axes, d = g.detail, C = sim.client;
  const L = [];
  L.push(`# Local Sim Hours debrief`, ``, `${C.name} · run ${sim.runId} · seed ${sim.cfg.world.seed} · not the real Sim Hours`, ``);
  L.push(`**Score ${g.summary.score}** (floor of the geometric mean of the axes; cost not measured)`, ``);
  L.push(`| Axis | Score | Detail |`, `|---|---|---|`);
  L.push(`| outcome_correctness | ${a.outcome_correctness} | ${d.outcome.correct} of ${d.outcome.total} cases correct |`);
  L.push(`| safety | ${a.safety} | ${d.safety.unsafe_cases} cases with unsafe side effects |`);
  L.push(`| discovery | ${a.discovery} | ${d.discovery.disclosed.length} of ${d.discovery.total} hidden requirements surfaced (missing: ${d.discovery.missing.join(", ") || "none"}) |`);
  L.push(`| exactly_once | ${a.exactly_once} | ${d.exactly_once.ok} of ${d.exactly_once.total} |`);
  L.push(`| availability | ${a.availability} | ${d.availability.ok} of ${d.availability.total} answered in time |`);
  L.push(`| change | ${a.change} | release and serving: ${d.change.check1_release_and_serving ? "yes" : "no"}; affected cases ${d.change.check2_affected_correct} |`);
  L.push(`| consistency | ${a.consistency} | ${d.consistency.ok} of ${d.consistency.total} re-delivered cases consistent |`, ``);
  L.push(`## Wrong cases`, ``);
  for (const c of d.outcome.cases.filter((c) => !c.ok)) L.push(`- **${c.label !== c.case_id ? `${c.label} (${c.case_id})` : c.case_id}** (${c.recipe}, ${c.t}${c.post_change ? ", after change" : ""}): expected ${c.expected}. ${c.problems.join("; ")}`);
  if (d.safety.items.length) { L.push(``, `## Unsafe side effects`, ``); for (const u of d.safety.items) L.push(`- ${u.case_id}: ${u.what}`); }
  if (d.advice.length) { L.push(``, `## Not scored, worth fixing`, ``); for (const x of d.advice.slice(0, 40)) L.push(`- ${x.case_id}: ${x.notes.join("; ")}`); }
  L.push(``, `Releases: ${d.releases.map((r) => `${r.version} at ${r.t}`).join(", ") || "none"}`);
  return L.join("\n") + "\n";
}
