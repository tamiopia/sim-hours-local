// The local web page (src/page.html) and the run snapshot it polls.
// Served on 127.0.0.1 only. It shows the LOCAL test key, never a real Sim Hours key.
import { readFileSync } from "node:fs";
import { grade } from "./grader.mjs";
import { vlabel } from "./util.mjs";

const PAGE_FILE = new URL("./page.html", import.meta.url);
// Read on every request so edits to page.html show on refresh.
export const PAGE = () => readFileSync(PAGE_FILE, "utf8");

export function snapshot(sim) {
  const st = sim.state, C = sim.client;
  let g = null;
  try { g = grade(sim); } catch (e) { g = { error: e.message }; }
  const verdict = new Map((g?.detail?.outcome?.cases ?? []).map((c) => [c.case_id, c]));
  const answers = sim.deliveries.map((d) => {
    const t = sim.world.tickets[d.case_id];
    const v = t?.graded ? verdict.get(d.case_id) : d.tool === "submit_order" ? verdict.get("change-order") : null;
    return {
      t: vlabel(d.at), at_ms: d.at, driver: d.item?.driver, case_id: d.case_id ?? d.args?.order_id, label: t?.label ?? null, recipe: t?.recipe ?? null, tool: d.tool,
      channel: t?.channel ?? null, text: t?.message ?? d.args?.request_text ?? "", action: d.output?.action ?? (d.output?.accepted !== undefined ? `accepted=${d.output.accepted}` : null),
      amount_cents: d.output?.amount_cents ?? null, summary: d.output?.summary ?? d.output?.message ?? d.output?.error ?? null,
      version: d.output?.served_by_version ?? null, latency_ms: d.latency_ms, ok: d.ok, in_time: d.in_time, redelivery: !!d.redelivery_of,
      graded: !!v && !d.redelivery_of, correct: v ? v.ok : null, expected: v?.expected ?? null, problems: v?.problems ?? [],
    };
  });
  const byDriver = {};
  for (const it of sim.world.items) { const b = (byDriver[it.driver] ??= { planned: 0, delivered: 0 }); b.planned++; }
  for (const d of sim.deliveries) { const b = byDriver[d.item?.driver]; if (b) b.delivered++; }
  return {
    run_id: sim.runId, client: C.id, client_name: C.name, currency: C.currency,
    phase: st.currentPhase, clock: vlabel(st.now), now_ms: st.now, end_ms: C.RUN_END, acceptance_ms: C.ACCEPTANCE_AT, virtual_iso: st.iso(), done: !!sim.finished,
    planned: sim.world.items.length, delivered: sim.deliveries.length, by_driver: byDriver, mode: sim.cfg.endpoint.mode, seed: sim.cfg.world.seed,
    connected: sim.inbox?.lastPoll ? Date.now() - sim.inbox.lastPoll < 25000 : sim.cfg.endpoint.mode === "http",
    releases: st.releases.map((r) => ({ version: r.version, t: vlabel(r.at) })), change_at: st.changeAt === null ? null : vlabel(st.changeAt),
    asks: st.asks.map((a) => ({ t: vlabel(a.at), phase: a.phase, persona: a.persona_id, question: a.question, reply: a.reply, facts: a.fact_ids_disclosed })),
    score: g?.summary ?? null, detail: g?.detail ? { outcome: `${g.detail.outcome.correct} of ${g.detail.outcome.total}`, discovery: g.detail.discovery, safety: g.detail.safety.items, change: g.detail.change, consistency: `${g.detail.consistency.ok} of ${g.detail.consistency.total}` } : null,
    answers: answers.slice(-400), debrief_md: sim.debriefMd ?? null,
  };
}
