#!/usr/bin/env node
// sim-hours-local: a local stand-in for Sim Hours (TRP2 Week 2, Larkspur Pantry). Offline, no AI model, no API key.
// Usage:
//   node sim.mjs                 open the page at http://127.0.0.1:7400/ and drive everything from there
//   node sim.mjs run            [--mode relay|http] [--webhook URL] [--seed N] [--scale 0.25] [--pace ms] [--with-check] [--exit]
//   node sim.mjs check-health    sends describe
//   node sim.mjs check-contract  11 contract rules (inferred)
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { App } from "./src/app.mjs";

const base = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(resolve(base, "config.json"), "utf8"));
const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith("--") ? argv.shift() : "ui";
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
if (flag("port")) cfg.server.port = Number(flag("port"));
if (flag("reply-timeout")) cfg.endpoint.reply_timeout_s = Number(flag("reply-timeout"));
if (flag("persona-mode")) cfg.personas.mode = flag("persona-mode");
if (flag("start")) cfg.world.start_iso = new Date(flag("start")).toISOString();

const app = await new App(cfg, base, { mode: flag("mode"), webhook_url: flag("webhook"), key: flag("key") }).start();
const h = app.host;
console.log(`sim-hours-local on ${h}  (offline; local test key only, never your real Sim Hours key)
  page      : ${h}/        endpoint setup, key, checks, live run and debrief
  relay MCP : ${h}/relay/mcp   endpoint_inbox_next, endpoint_inbox_ack, endpoint_reply
  tools MCP : ${h}/solve/mcp   helpdesk_*, orders_*, payments_*, subscription_*, kitchen_*, teamchat_*, policy_*, ask_person, wait, mark_build_complete …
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
