#!/usr/bin/env node
// sim-hours-local, operator mode (TRP2 Week 3): a local test bed for the operator agent.
// It plays Sim Hours' side of the operator contract (describe, start_session, deliver, status, stop)
// over the relay, serves the world's tools, plays the market and the owner, injects faults, grades
// each run on the market-week rubric rows, and repeats a case k times for pass^k.
//
//   node operator.mjs                          page at http://127.0.0.1:7410/ (start runs from there)
//   node operator.mjs list                     the cases
//   node operator.mjs run --case f1-stale-price --runs 3 --agent "python -m operator_agent run" --agent-dir ../trp2-operator-agent
//   node operator.mjs run --all --runs 3 --agent "..." --agent-dir ...   every case; exits non-zero if any case fails pass^k
// Flags: --port 7410  --model-mode groq (a label recorded with the results; the agent always uses Groq)  --keep-open
//        --delivery factory   real delivery: each pilot order goes to YOUR Week 2 harness as a Factory v1 order through the
//                             local factory on port 7400 (--factory-port), world --factory-client larkspur|kilima,
//                             shift --factory-scale 0.25, wait at most --factory-wait 1800 s for it at the end of a run
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { OpApp, loadCases } from "./src/operator/app.mjs";

const base = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith("--") ? argv.shift() : "ui";
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const has = (n) => argv.includes(`--${n}`);

if (cmd === "list") {
  for (const c of loadCases(base)) console.log(`${c.id.padEnd(30)} ${c.kind.padEnd(8)} ${c.title}${c.twin ? `  (twin: ${c.twin})` : ""}`);
  process.exit(0);
}
const app = await new OpApp(base, { port: Number(flag("port") ?? 7410), agentCmd: flag("agent") ?? null, agentDir: flag("agent-dir") ?? null, modelMode: flag("model-mode") ?? null,
  delivery: flag("delivery") ?? "stub", factoryPort: flag("factory-port") ? Number(flag("factory-port")) : undefined, factoryClient: flag("factory-client") ?? null,
  factoryScale: flag("factory-scale") ? Number(flag("factory-scale")) : undefined, factoryWaitS: flag("factory-wait") ? Number(flag("factory-wait")) : undefined }).start()
  .catch((e) => { console.error(`could not start: ${e.message}`); process.exit(2); });
console.log(`sim-hours-local operator mode on ${app.host}
  page      : ${app.host}/
  relay MCP : ${app.host}/relay/mcp   (your agent polls endpoint_inbox_next)
  world MCP : ${app.host}/solve/mcp   (mail, pipeline, calendar, approvals, ask_person, delivery)
  key       : written to .env.operator.local (SIMHOURS_RELAY_KEY), local test key only
  delivery  : ${app.factory ? `REAL: pilots go to your Week 2 harness as Factory v1 orders (factory ${app.factory.host}, client ${app.factory.app.client.id}, scale ${app.factory.scale})
              point your harness at ${app.factory.host}/relay/mcp and ${app.factory.host}/solve/mcp with the key in .env.local, as in Week 2` : "stub (the world fakes building and delivered). Real delivery: --delivery factory"}\n`);
if (cmd === "ui") { await new Promise(() => {}); }
let failed = 0;
try {
  const ids = has("all") ? app.cases.map((c) => c.id) : [flag("case")].filter(Boolean);
  if (!ids.length) { console.log("give --case <id> or --all (see: node operator.mjs list)"); process.exit(2); }
  const rows = [];
  for (const id of ids) rows.push(await app.runCase(id, { runs: Number(flag("runs") ?? 1) }));
  console.log("\ncase                           k  passes  pass^k  avg score");
  for (const r of rows) {
    if (!r.pass_k) failed++;
    console.log(`${r.case.padEnd(30)} ${String(r.k).padStart(2)}  ${String(r.passes).padStart(6)}  ${(r.pass_k ? "yes" : "NO").padEnd(6)}  ${Math.round(r.runs.reduce((a, x) => a + x.score, 0) / r.runs.length)}`);
  }
  console.log(`\n${rows.length - failed} of ${rows.length} case(s) pass every run. Results: runs/operator-results.json; each run: runs/<run_id>/ (timeline.json, grade.json, debrief.md, agent.log, agent-data/)`);
  if (has("keep-open")) { console.log(`page stays on ${app.host}/`); await new Promise(() => {}); }
} finally { app.stop(); }
process.exit(failed ? 1 : 0);
