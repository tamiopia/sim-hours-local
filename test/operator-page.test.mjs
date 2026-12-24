// Smoke test for the operator page: runs the page's script against a stub DOM and the real server,
// loads the newest finished run, and checks the timeline, checks table and pass^k matrix render.
// Usage: node test/operator-page.test.mjs   (needs at least one finished run in runs/)
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { OpApp } from "../src/operator/app.mjs";
import { PAGE } from "../src/operator/ui.mjs";

const base = dirname(dirname(fileURLToPath(import.meta.url)));
const app = await new OpApp(base, { port: 7419 }).start();
const els = new Map();
const el = (id) => {
  if (!els.has(id)) els.set(id, { id, innerHTML: "", textContent: "", value: "", className: "", style: {}, dataset: {}, clientWidth: 1200,
    classList: { toggle() {}, add() {}, remove() {} }, querySelectorAll: () => [], onclick: null, onchange: null });
  return els.get(id);
};
globalThis.document = { getElementById: el, querySelectorAll: () => [] };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.innerWidth = 1400;
const realFetch = globalThis.fetch;
globalThis.fetch = (u, o) => realFetch(`http://127.0.0.1:7419${u}`, { ...o, headers: { ...(o?.headers ?? {}), host: "127.0.0.1:7419" } });
globalThis.setInterval = () => 0;
globalThis.alert = (m) => { throw new Error(`alert: ${m}`); };
const js = PAGE.slice(PAGE.indexOf("<script>") + 8, PAGE.lastIndexOf("</script>"));
const run = new Function(`${js}; return {tick, loadRun, get RUN(){return RUN}};`)();
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`); if (!ok) failed++; };
await run.tick();
await new Promise((r) => setTimeout(r, 300));
const state = await realFetch("http://127.0.0.1:7419/ui/state").then((r) => r.json());
check("cases list renders", el("cases").innerHTML.includes("Stale pilot price"));
check("pass^k matrix renders", el("matrix").innerHTML.includes("pass^k"));
if (state.runs.length) {
  await run.loadRun(state.runs[0].run_id);
  check("timeline svg renders", el("tl").innerHTML.startsWith("<svg") && el("tl").innerHTML.includes("<path"));
  check("grader checks table renders", el("t-checks").innerHTML.includes("PASS") || el("t-checks").innerHTML.includes("FAIL"));
  check("policy table renders from the agent trace", el("t-policy").innerHTML.includes("<table"));
  check("score shows", /\d+/.test(el("score").textContent));
} else console.log("no finished runs yet; run a case first");
app.stop();
process.exit(failed ? 1 : 0);
