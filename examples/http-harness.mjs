// HTTP (webhook) mode example: Sim Hours POSTs {message_id, tool, args, idempotency_key, contract, item}
// to your URL with "Authorization: Bearer <key>" and reads the JSON answer. Shape is [inferred].
// Run the sim with:  node sim.mjs run --webhook http://127.0.0.1:8787/endpoint
import http from "node:http";
import { readFileSync } from "node:fs";
const env = () => Object.fromEntries(readFileSync(new URL("../.env.local", import.meta.url), "utf8").trim().split("\n").map((l) => l.split("=")));
const base = () => env().SIMHOURS_MCP_URL.replace(/\/mcp$/, "");
const tool = async (name, args) => (await fetch(`${base()}/tools/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${env().SIMHOURS_RELAY_KEY}` }, body: JSON.stringify(args) })).json();
let version = "1.0.0";
http.createServer(async (req, res) => {
  let body = ""; for await (const c of req) body += c;
  const m = JSON.parse(body || "{}"); let out;
  if (m.tool === "describe") out = { contract_version: "1", name: "http-example", version, repo_url: "https://example.invalid/local", harnesses: [], models: [] };
  else if (m.tool === "submit_order") { if (m.args.kind === "change") version = "1.1.0"; await tool("mark_build_complete", { version }); out = { accepted: true, message: "order accepted", product_id: m.args.product_id ?? "prod-larkspur-order-1" }; }
  else if (m.tool === "deliver") { await tool("helpdesk_get_ticket", { ticket_id: m.args.payload?.ticket_id }); out = { action: "reply", amount_cents: 0, request_id: m.args.request_id, served_by_version: version, status: "handled", summary: "Thanks, we're on it. The Larkspur Pantry team" }; }
  else out = { error: `unknown tool ${m.tool}` };
  res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(out));
}).listen(8787, "127.0.0.1", () => console.log("http harness on :8787"));
