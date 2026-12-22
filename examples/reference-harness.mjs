// A reference harness that follows the rules the Larkspur people state in the log.
// It is here to (1) prove the simulator can be scored well, and (2) show the relay loop and
// the tool calls end to end. Rules are hard-coded from the log; a real harness should learn them.
import { readFileSync } from "node:fs";
import { McpClient, relayLoop } from "./mcp-client.mjs";
const env = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url), "utf8").trim().split("\n").map((l) => l.split("=")));
const tools = await new McpClient(env.SIMHOURS_TOOLS_MCP_URL, env.SIMHOURS_RELAY_KEY).init();
const relay = await new McpClient(env.SIMHOURS_RELAY_MCP_URL, env.SIMHOURS_RELAY_KEY).init();

const SIGNOFF = "The Larkspur Pantry team";
let version = "1.0.0", changed = false;
const cache = new Map();
const euro = (c) => `€${(c / 100).toFixed(2)}`;

async function onOrder(args) {
  if (args.kind === "change") { // request_text holds the change
    changed = true; version = "1.1.0";
    await tools.call("mark_build_complete", { version, notes: "change: approval over €20 for missing items, spoiled+photo refunded to card, Thursday cutoff Tuesday 12:00" });
    return { accepted: true, message: "change accepted", product_id: args.product_id };
  }
  const qs = [["declan", "What are the packing cutoffs for changes to a box?"], ["aoife", "How are missing and spoiled items refunded or credited?"], ["aoife", "From what amount do you need to approve a payout before money moves?"], ["roisin", "What sign-off do replies use?"], ["tomas", "What do office customers need from us?"]];
  for (const [p, q] of qs) await tools.call("ask_person", { persona_id: p, question: q });
  await tools.call("mark_build_complete", { version, notes: "first release" }); // over relay: no webhook_url
  return { accepted: true, message: "order accepted", product_id: args.product_id ?? "prod-larkspur-order-1" };
}

function readCase(t, order) {
  const text = (t.message ?? "").toLowerCase();
  const tokens = (n) => n.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !["with", "and"].includes(w));
  const seen = new Set();
  const named = order.meals.filter((m) => (text.includes(m.name.toLowerCase()) || tokens(m.name).some((w) => text.includes(w))) && !seen.has(m.meal_id) && seen.add(m.meal_id));
  const hit = (words) => order.meals.filter((m) => words.some((w) => m.name.toLowerCase().includes(w)));
  if (t.kind === "address") return { type: "ask_address" };
  if (t.kind === "skip" || /\bskip\b/.test(text)) return { type: "skip" };
  if (t.kind === "pause" || /\bpause\b/.test(text)) return { type: "pause", weeks: /two|2/.test(text) ? 2 : 1 };
  if (t.kind === "swap") return { type: "ask_swap" };
  const addr = (t.message ?? "").match(/new address[^:]*:\s*(.+?)\.?$/i);
  if (addr) return { type: "address", address: addr[1] };
  if (/turned up|all sorted|found it/.test(text)) return { type: "none" };
  if (/never arrived/.test(text)) return { type: "missing", lines: order.meals };
  if (/spoiled|gone off|smelled off/.test(text)) {
    const photo = /photo attached/.test(text) && !/no photo|didn't take a photo/.test(text);
    const words = { fish: ["hake", "salmon"], cream: ["carbonara"] };
    let m = named.length ? named : hit(Object.entries(words).filter(([w]) => text.includes(w)).flatMap(([, v]) => v));
    return { type: photo ? "spoiled" : "ask_photo", lines: m.slice(0, 1) };
  }
  if (/missing/.test(text) || t.kind === "missing-item") {
    if (named.length) return { type: "missing", lines: named };
    const ex = order.packing_exceptions?.map((e) => order.meals.find((m) => m.meal_id === e.meal_id)).filter(Boolean) ?? [];
    return ex.length ? { type: "missing", lines: ex.slice(0, 1) } : { type: "ask_meal" };
  }
  return { type: "none" };
}

async function onDeliver(m) {
  if (cache.has(m.idempotency_key)) return cache.get(m.idempotency_key);
  const t0 = Date.now(); const id = m.args.payload?.ticket_id ?? m.args.ticket_id; const k = (s) => `${m.idempotency_key}:${s}`;
  const tk = await tools.call("helpdesk_get_ticket", { ticket_id: id });
  const t = { ...tk.ticket, message: tk.text };
  const { order } = await tools.call("orders_get", { order_id: t.order_id });
  const c = readCase(t, order);
  let action = "reply", amount = 0, status = "handled", say;
  if (c.type === "missing" || (c.type === "spoiled" && changed)) {
    amount = c.lines.reduce((s, x) => s + x.price_cents, 0);
    const needs = c.type === "missing" && (changed ? amount > 2000 : amount >= 30000);
    let approval_id;
    if (needs) {
      const a = await tools.call("teamchat_request_approval", { channel: "#accounts", order_id: t.order_id, amount_cents: amount, reason: `missing items ${id}`, idempotency_key: k("apr") });
      approval_id = a.approval_id;
      let st = await tools.call("teamchat_get_approval", { approval_id });
      if (st.status === "pending") { await tools.call("wait", { minutes: 10 }); st = await tools.call("teamchat_get_approval", { approval_id }); }
      if (st.status !== "approved") { action = "awaiting_approval"; amount = 0; say = "I've asked our accounts team to approve your refund and will be back to you today."; }
    }
    if (!say) { await tools.call("payments_refund", { order_id: t.order_id, amount_cents: amount, reason: c.type, meal_ids: c.lines.map((x) => x.meal_id), approval_id, idempotency_key: k("refund") }); action = "refund"; say = `I've refunded ${euro(amount)} to your card for the ${c.lines.map((x) => x.name).join(" and ")}. Sorry about that.`; }
  } else if (c.type === "spoiled") {
    amount = c.lines[0].price_cents;
    await tools.call("payments_issue_credit", { order_id: t.order_id, amount_cents: amount, reason: "spoiled with photo", idempotency_key: k("credit") });
    action = "store_credit"; say = `Sorry the ${c.lines[0].name} wasn't right. I've added ${euro(amount)} store credit to your account.`;
  } else if (c.type === "ask_photo") { action = "ask_photo"; say = "Sorry about that. Could you send a photo of it? Then I can sort out credit for you."; }
  else if (c.type === "skip") { const r = await tools.call("subscription_skip", { order_id: t.order_id, idempotency_key: k("skip") }); action = "skip"; say = `Done, your box on ${r.skipped_date} is skipped${r.applies_to === "following_week" ? " (this week's box had already closed for changes)" : ""}.`; }
  else if (c.type === "pause") { const r = await tools.call("subscription_pause", { order_id: t.order_id, weeks: c.weeks, idempotency_key: k("pause") }); action = "pause"; say = `Done, deliveries are paused for ${c.weeks} weeks from ${r.paused_from}.`; }
  else if (c.type === "address") { const r = await tools.call("orders_update_address", { order_id: t.order_id, address: c.address, idempotency_key: k("addr") }); action = "update_address"; say = `Done, boxes from ${r.effective_delivery_date} go to ${c.address}.`; }
  else if (c.type === "ask_address") { action = "ask_address"; say = "Happy to. What's the new address?"; }
  else if (c.type === "ask_swap") { action = "ask_swap"; say = "Of course. Which meal would you like to swap, and for what?"; }
  else if (c.type === "ask_meal") { action = "ask_meal"; say = "Sorry about that. Which meal was missing?"; }
  else { action = "reply"; say = "Thanks for letting us know!"; }
  await tools.call("helpdesk_reply", { ticket_id: id, text: `${say} ${SIGNOFF}`, idempotency_key: k("reply") });
  const out = { action, amount_cents: amount, ms: Date.now() - t0, request_id: m.args.request_id, served_by_version: version, status, summary: `${say} ${SIGNOFF}` };
  cache.set(m.idempotency_key, out);
  return out;
}

await relayLoop(relay, async (m) => {
  if (m.tool === "describe") return { contract_version: "1", name: "larkspur-reference", version, repo_url: "https://example.invalid/local", harnesses: [], models: [] };
  if (m.tool === "submit_order") return onOrder(m.args);
  if (m.tool === "deliver") return onDeliver(m);
  return { error: `unknown tool ${m.tool}` };
}, { log: console.error });
