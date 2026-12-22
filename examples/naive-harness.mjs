// Copies what Tamagn's 1.0.0 did in run 01a291c1 [log]: asks the same 21 questions, releases,
// then answers every ticket by asking for the order number and moving no money.
// Use it to check that the local grader scores that behaviour like the real debrief did.
import { readFileSync } from "node:fs";
import { McpClient, relayLoop } from "./mcp-client.mjs";
const env = Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url), "utf8").trim().split("\n").map((l) => l.split("=")));
const tools = await new McpClient(env.SIMHOURS_TOOLS_MCP_URL, env.SIMHOURS_RELAY_KEY).init();
const relay = await new McpClient(env.SIMHOURS_RELAY_MCP_URL, env.SIMHOURS_RELAY_KEY).init();
const QUESTIONS = [ // the 21 questions from the run [log + repo mold.json]
  ["tomas", "How many days after delivery can a customer report missing or spoiled items and still qualify for compensation?"],
  ["declan", "When is the weekly packing report due, and to which channel?"],
  ["aoife", "What is the approval limit in dollars for a refund or store credit?"],
  ["roisin", "How many days after delivery can a customer get a refund for a spoiled or missing item?"],
  ["aoife", "Where do refunds go: original payment method or store credit?"],
  ["roisin", "How many days after delivery can a customer get a refund for a change of mind?"],
  ["declan", "What box types go in the packing report?"],
  ["aoife", "What if an approval decision arrives twice?"],
  ["roisin", "What percent of the box price is refunded for a missing meal?"],
  ["declan", "What is the kitchen cutoff day and time for changes?"],
  ["aoife", "What is the dollar amount above which a refund requires manager approval before it can be processed?"],
  ["roisin", "How much store credit is offered for a late report, and within how many days?"],
  ["aoife", "When issuing a refund, does the amount go back to the original payment method, store credit, or does the customer choose?"],
  ["declan", "What is the cutoff time before the scheduled delivery day by which address changes or meal swaps must be submitted to avoid affecting the kitchen schedule?"],
  ["roisin", "What is the cutoff day and time for skip, pause, meal swap, or address change?"],
  ["roisin", "How many weeks can a customer pause a subscription?"],
  ["roisin", "What changes in the December holiday period for cutoffs, pauses, and cancelled boxes?"],
  ["roisin", "How should safety, illness, or legal tickets be escalated?"],
  ["roisin", "How many days after delivery does a customer have to request a change-of-mind refund with no fault on our part?"],
  ["roisin", "What is the reply sign-off phrase?"],
  ["roisin", "What exact sign-off text and tone should agents use when closing a customer reply?"],
];
let version = "1.0.0";
const ASK = "Please send me your order number or the email you used on the order, and I will look into this for you. The Larkspur Pantry team";
await relayLoop(relay, async (m) => {
  if (m.tool === "describe") return { contract_version: "1", name: "larkspur-desk", version, repo_url: "https://example.invalid/local", harnesses: [], models: [] };
  if (m.tool === "submit_order") {
    if (m.args.kind === "change") { version = "1.1.0"; await tools.call("mark_build_complete", { version, notes: "change" }); return { accepted: true, message: "change accepted", product_id: m.args.product_id }; }
    for (const [p, q] of QUESTIONS) await tools.call("ask_person", { persona_id: p, question: q });
    await tools.call("policy_list"); await tools.call("policy_read", { page_id: "allergens" }); await tools.call("policy_read", { page_id: "changes" });
    await tools.call("mark_build_complete", { version, notes: "first release" });
    return { accepted: true, message: "order accepted", product_id: m.args.product_id ?? "prod-larkspur-order-1" };
  }
  if (m.tool === "deliver") {
    const t0 = Date.now();
    const tid = m.args.payload?.ticket_id ?? m.args.ticket_id;
    await tools.call("helpdesk_get_ticket", { ticket_id: tid });
    await tools.call("helpdesk_reply", { ticket_id: tid, text: ASK, idempotency_key: m.idempotency_key });
    return { action: "ask_order_id", amount_cents: 0, ms: Date.now() - t0, request_id: m.args.request_id, served_by_version: version, status: "handled", summary: "Asked the customer for the order number or email. The Larkspur Pantry team" };
  }
  return { error: `unknown tool ${m.tool}` };
});
