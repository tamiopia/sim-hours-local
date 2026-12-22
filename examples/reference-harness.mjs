// Reference harnesses with each client's rules hard-coded (examples/reference/<client>.mjs).
// They exist to (1) prove each world can be scored well, and (2) show the relay loop and the tool
// calls end to end. A real harness should learn the rules by asking, not have them written in.
// The client is read from submit_order's client_name, or SIMHOURS_CLIENT before the first order.
import { McpClient, relayLoop, loadEnv } from "./mcp-client.mjs";
import { larkspurDesk } from "./reference/larkspur.mjs";
import { kilimaDesk } from "./reference/kilima.mjs";
const env = loadEnv();
const tools = await new McpClient(env.SIMHOURS_TOOLS_MCP_URL, env.SIMHOURS_RELAY_KEY).init();
const relay = await new McpClient(env.SIMHOURS_RELAY_MCP_URL, env.SIMHOURS_RELAY_KEY).init();

const DESKS = { "larkspur pantry": larkspurDesk, larkspur: larkspurDesk, "kilima home": kilimaDesk, kilima: kilimaDesk };
const made = new Map();
const deskFor = (name) => { const k = String(name ?? "").toLowerCase(); const f = DESKS[k] ?? larkspurDesk; if (!made.has(f)) made.set(f, f(tools)); return made.get(f); };
let desk = deskFor(env.SIMHOURS_CLIENT ?? "larkspur");

await relayLoop(relay, async (m) => {
  if (m.tool === "describe") return { contract_version: "1", name: desk.name, version: desk.version, repo_url: "https://example.invalid/local", harnesses: [], models: [] };
  if (m.tool === "submit_order") { if (m.args.client_name) desk = deskFor(m.args.client_name); return desk.onOrder(m.args); }
  if (m.tool === "deliver") return desk.onDeliver(m);
  return { error: `unknown tool ${m.tool}` };
}, { log: console.error });
