#!/usr/bin/env node
// Run a harness against one or more clients without the page, each run in its own temporary
// folder and on a free port, so it never touches your .env.local or endpoint.local.json.
//
//   node scripts/bench.mjs --client kilima --harness examples/reference-harness.mjs
//   node scripts/bench.mjs --client all --harness "node ../my-harness/worker.mjs"
//   node scripts/bench.mjs --matrix            reference and naive examples on every client (the table in TESTING.md)
//
// The harness gets SIMHOURS_RELAY_KEY, SIMHOURS_RELAY_MCP_URL, SIMHOURS_TOOLS_MCP_URL, SIMHOURS_MCP_URL
// and SIMHOURS_CLIENT in its environment. A .mjs/.js path runs with node; anything else runs as a shell command.
import { readFileSync, mkdtempSync, cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { App } from "../src/app.mjs";
import { CLIENTS } from "../src/clients/index.mjs";

const base = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };

export async function bench({ client, harness, seed, scale, out, quiet = true, timeoutS = 900 }) {
  const cfg = JSON.parse(readFileSync(resolve(base, "config.json"), "utf8"));
  cfg.server.port = 0; cfg.endpoint.connect_timeout_s = 60;
  cfg.engine.build_timeout_s = Math.min(cfg.engine.build_timeout_s, 120); cfg.engine.change_build_timeout_s = Math.min(cfg.engine.change_build_timeout_s, 60);
  const stateDir = mkdtempSync(join(tmpdir(), "simhours-bench-"));
  const app = new App(cfg, base, { client, stateDir }); app.quiet = quiet;
  await app.start();
  const env = { ...process.env, SIMHOURS_RELAY_KEY: app.key, SIMHOURS_RELAY_MCP_URL: `${app.host}/relay/mcp`, SIMHOURS_TOOLS_MCP_URL: `${app.host}/solve/mcp`, SIMHOURS_MCP_URL: `${app.host}/mcp`, SIMHOURS_CLIENT: app.client.id };
  const isNode = /\.(m?js|cjs)$/.test(harness);
  const child = isNode ? spawn(process.execPath, [resolve(base, harness)], { env, stdio: ["ignore", "ignore", quiet ? "ignore" : "inherit"] })
    : spawn(harness, { env, shell: true, stdio: ["ignore", "ignore", quiet ? "ignore" : "inherit"] });
  const timer = setTimeout(() => { child.kill(); app.stop(); }, timeoutS * 1000);
  try {
    const g = await app.run({ seed, scale });
    if (out) cpSync(app.lastRun.dir, resolve(out, app.lastRun.runId), { recursive: true });
    return { client: app.client.id, harness, score: g.summary.score, axes: g.summary.axes, grade: g, debrief: app.lastRun.debriefMd };
  } finally { clearTimeout(timer); child.kill(); app.stop(); rmSync(stateDir, { recursive: true, force: true }); }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const matrix = argv.includes("--matrix");
  const clients = matrix || flag("client", "larkspur") === "all" ? Object.keys(CLIENTS) : [flag("client", "larkspur")];
  const harnesses = matrix ? ["examples/reference-harness.mjs", "examples/naive-harness.mjs"] : [flag("harness", "examples/reference-harness.mjs")];
  const rows = [];
  for (const h of harnesses) for (const c of clients) {
    const r = await bench({ client: c, harness: h, seed: flag("seed"), scale: flag("scale"), out: flag("out"), quiet: !argv.includes("--verbose") });
    rows.push(r);
    console.log(`${c.padEnd(9)} ${h.padEnd(34)} score ${String(r.score).padStart(3)}  ${Object.entries(r.axes).map(([k, v]) => `${k.split("_")[0]} ${v}`).join(" · ")}`);
    if (argv.includes("--debrief")) console.log("\n" + r.debrief);
  }
  process.exit(0);
}
