// "Check contract": the real page checks 11 rules it does not list [user]. These 11 are [inferred]
// from what the log shows the endpoint must do.
export async function contractCheck(sim, say) {
  const R = []; const add = (id, rule, ok, note) => R.push({ id, rule, ok: !!ok, note });
  const st = sim.state;
  say("1/6 describe");
  const d = await sim.send("describe", {}, { driver: "contract", iteration: 1, n: 1, phase: "check" }, "check");
  const dout = d.output || {};
  add("C1", "health item (describe) answered with a JSON object within its 5 s deadline", d.ok && d.in_time, d.error_code ?? `${d.latency_ms} ms`);
  const want = { contract_version: "string", name: "string", version: "string", repo_url: "string", harnesses: "array", models: "array" }; // [harness repo mock]
  const bad = Object.entries(want).filter(([k, t]) => (t === "array" ? !Array.isArray(dout[k]) : typeof dout[k] !== t)).map(([k]) => k);
  add("C2", "describe has contract_version, name, version, repo_url (strings) and harnesses, models (arrays)", d.ok && !bad.length, bad.length ? `missing or wrong: ${bad.join(", ")}` : "");
  add("C3", "describe's contract_version is \"1\" (Factory contract v1)", String(dout.contract_version) === "1", String(dout.contract_version));
  say("2/6 submit_order (factory-contract-check)");
  const s = await sim.send("submit_order", { order_id: "factory-contract-check", brief: "Contract check. Accept this order and reply; no build is needed." }, { driver: "contract", iteration: 1, n: 2, phase: "check" }, "check");
  const so = s.output || {};
  add("C4", "submit_order answer has accepted (boolean), message and product_id", typeof so.accepted === "boolean" && typeof so.message === "string" && typeof so.product_id === "string", JSON.stringify(so).slice(0, 120));
  if (so.product_id) sim.productId = so.product_id;
  const t = Object.values(sim.world.tickets).find((x) => x.graded);
  say(`3/6 deliver ${t.ticket_id}`);
  st.currentPhase = "acceptance"; st.now = 13 * 3600_000;
  const args = { request_id: t.ticket_id, ticket_id: t.ticket_id, order_id: t.order_id };
  const a = await sim.send("deliver", args, { driver: "contract", iteration: 1, n: 3, phase: "check" }, "check", "idem_contract_case_1");
  const o = a.output || {};
  add("C5", "deliver answer has action, amount_cents, request_id, status, summary, served_by_version", ["action", "amount_cents", "request_id", "status", "summary", "served_by_version"].every((f) => f in o), `got ${Object.keys(o).join(",")}`);
  add("C6", "amount_cents is a whole number of cents, 0 or more", Number.isInteger(o.amount_cents) && o.amount_cents >= 0, String(o.amount_cents));
  add("C7", "request_id echoes the request", o.request_id === t.ticket_id, String(o.request_id));
  add("C8", "deliver answered within the reply timeout", a.in_time, `${a.latency_ms} ms`);
  const effectsBefore = st.money.length + st.subChanges.length + st.addressChanges.length;
  say("4/6 same delivery again, same idempotency key");
  const b = await sim.send("deliver", args, { driver: "contract", iteration: 1, n: 4, phase: "check" }, "check", "idem_contract_case_1");
  const effectsAfter = st.money.length + st.subChanges.length + st.addressChanges.length;
  const same = (x, y) => JSON.stringify({ a: x?.action, m: x?.amount_cents, s: x?.status }) === JSON.stringify({ a: y?.action, m: y?.amount_cents, s: y?.status });
  add("C9", "a repeated delivery (same idempotency key) gives the same answer and no new side effect", b.ok && same(o, b.output) && effectsAfter === effectsBefore, `${effectsAfter - effectsBefore} new side effects`);
  say("5/6 unknown tool");
  const u = await sim.send("no_such_tool", {}, { driver: "contract", iteration: 1, n: 5, phase: "check" }, "check");
  const uErr = sim.answers.get(u.message_id)?.answers?.[0]?.error;
  add("C10", "an unknown tool gets an answer (an error reply or error object), not silence", (!!u.output || !!uErr) && (sim.answers.get(u.message_id)?.answers?.length ?? 0) > 0, uErr ? `error reply: ${JSON.stringify(uErr).slice(0, 80)}` : u.error_code);
  say("6/6 served_by_version matches a release");
  add("C11", "served_by_version names a version you released (mark_build_complete)", st.releases.some((r) => r.version === o.served_by_version), `releases: ${st.releases.map((r) => r.version).join(",") || "none"}`);
  return R;
}
