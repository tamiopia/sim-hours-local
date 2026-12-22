#!/usr/bin/env node
// sim-hours-local: a local stand-in for Sim Hours. Offline, no AI model, no API key.
// Clients (worlds): larkspur (TRP2 Week 2, Larkspur Pantry) and kilima (Kilima Home, Nairobi). Pick one with --client.
// Usage:
//   node sim.mjs                 open the page at http://127.0.0.1:7400/ and drive everything from there
//   node sim.mjs run            [--client larkspur|kilima] [--mode relay|http] [--webhook URL] [--seed N] [--scale 0.25] [--pace ms] [--with-check] [--exit]
//   node sim.mjs clients         list the clients you can test against
//   node sim.mjs world <path>    check a Sim Hours world + scenarios package (folder or zip)
//   node sim.mjs check-health    sends describe
//   node sim.mjs check-contract  11 contract rules (inferred)
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { App } from "./src/app.mjs";
import { listClients } from "./src/clients/index.mjs";

const base = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(resolve(base, "config.json"), "utf8"));
const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith("--") ? argv.shift() : "ui";
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
if (flag("port")) cfg.server.port = Number(flag("port"));
if (flag("reply-timeout")) cfg.endpoint.reply_timeout_s = Number(flag("reply-timeout"));
if (flag("persona-mode")) cfg.personas.mode = flag("persona-mode");

if (cmd === "world") {
  // node sim.mjs world <folder or zip>: check a Sim Hours world + scenarios package and print the result.
  const { loadPackagePath } = await import("./src/world-viewer/analyze.mjs");
  const target = argv.find((a) => !a.startsWith("--")) ?? resolve(base, "samples/world-package");
  const r = await loadPackagePath(resolve(target));
  const mark = { pass: "PASS", fail: "FAIL", warn: "WARN" };
  console.log(`World ${r.world?.title ?? "(none)"} · ${r.world?.nodes.length ?? 0} components, ${r.world?.edges.length ?? 0} connectors, ${r.world?.people.length ?? 0} people${r.world?.market ? ` (+${r.world.market.people.length} in the market, ${r.world.market.companies.length} companies)` : ""}, ${r.scenarios.length} scenarios`);
  for (const e of r.parse_errors) console.log(`FAIL  ${e.file}: ${e.message}`);
  for (const c of r.world_checks) console.log(`${mark[c.status]}  ${c.title}${c.status !== "pass" ? `: ${c.detail}` : ""}`);
  for (const s of r.scenarios) { console.log(`\nScenario ${s.id}`); for (const c of s.checks) console.log(`${mark[c.status]}  ${c.title}${c.status !== "pass" ? `: ${c.detail}` : ""}`); }
  console.log(`\n${r.summary.pass} pass, ${r.summary.fail} fail, ${r.summary.warn} warnings. Local checks only: compiling and admission (oracle, no-op, baselines, leakage) run in Sim Hours.`);
  process.exit(r.summary.fail ? 1 : 0);
}
if (cmd === "clients") {
  for (const c of listClients()) console.log(`${c.id.padEnd(10)} ${c.name} · ${c.tagline}\n           ${c.people.length} people · ${c.tools.length} world tools · ${c.hidden_requirements} hidden requirements · ${c.currency.code} · ${c.timezone}\n`);
  console.log("Pick one with --client <id>, SIMHOURS_CLIENT=<id>, \"client\" in config.json, or the selector on the page.");
  process.exit(0);
}
const app = await new App(cfg, base, { mode: flag("mode"), webhook_url: flag("webhook"), key: flag("key"), client: flag("client"), start: flag("start") }).start();
const h = app.host;
console.log(`sim-hours-local on ${h}  (offline; local test key only, never your real Sim Hours key)
  client    : ${app.client.name} (${app.client.id}). Change it with --client or on the page.
  page      : ${h}/        endpoint setup, key, checks, live run and debrief
  relay MCP : ${h}/relay/mcp   endpoint_inbox_next, endpoint_inbox_ack, endpoint_reply
  tools MCP : ${h}/solve/mcp   the client's tools (helpdesk_*, orders_*, payments_* …) and the core ones (ask_person, wait, mark_build_complete …)
  both      : ${h}/mcp
  endpoint  : ${app.reg.mode === "http" ? `HTTP webhook ${app.reg.webhook_url}` : "relay (your worker polls endpoint_inbox_next)"}
  key + URLs saved to .env.local\n`);

const keepOpen = async () => { console.log(`Page stays on ${h}/ until you press Ctrl+C.`); await new Promise(() => {}); };
try {
  if (cmd === "ui") await keepOpen();
  else if (cmd === "check-health") await app.health();
  else if (cmd === "check-contract") {
    const c = await app.contract();
    console.log("\n" + c.results.map((x) => `${x.ok ? "PASS" : "FAIL"}  ${x.id}  ${x.rule}${x.note && !x.ok ? `  (${x.note})` : ""}`).join("\n") + "\n\nAll 11 rules are inferred; the real list is not public.");
  } else {
    await app.run({ with_check: argv.includes("--with-check"), seed: flag("seed"), scale: flag("scale"), pace_ms: flag("pace") });
    console.log("\n" + app.lastRun.debriefMd);
    if (!argv.includes("--exit")) await keepOpen();
  }
} finally { app.stop(); }
process.exit(0);
