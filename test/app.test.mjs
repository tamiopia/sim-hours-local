// The client picker over HTTP: what the page and scripts use.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "../src/app.mjs";

const base = new URL("..", import.meta.url).pathname;
const start = async (client) => {
  const cfg = JSON.parse(readFileSync(join(base, "config.json"), "utf8")); cfg.server.port = 0;
  const app = new App(cfg, base, { client, stateDir: mkdtempSync(join(tmpdir(), "simhours-test-")) }); app.quiet = true;
  return app.start();
};
const rpc = async (app, path, method, params = {}) => (await (await fetch(app.host + path, { method: "POST", headers: { authorization: `Bearer ${app.key}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;

test("the selected client decides which tools MCP lists and what view returns", async () => {
  const app = await start("larkspur");
  try {
    let names = (await rpc(app, "/solve/mcp", "tools/list")).tools.map((t) => t.name);
    assert.ok(names.includes("subscription_skip") && !names.includes("returns_create"));
    const sel = await (await fetch(app.host + "/api/client", { method: "POST", headers: { authorization: `Bearer ${app.key}` }, body: JSON.stringify({ client: "kilima" }) })).json();
    assert.equal(sel.ok, true);
    names = (await rpc(app, "/solve/mcp", "tools/list")).tools.map((t) => t.name);
    assert.ok(names.includes("returns_create") && !names.includes("subscription_skip"));
    const env = readFileSync(join(app.stateDir, ".env.local"), "utf8");
    assert.match(env, /SIMHOURS_CLIENT=kilima/);
  } finally { app.stop(); }
});

test("the API needs the key, the page actions need the page header, and unknown clients are refused", async () => {
  const app = await start("kilima");
  try {
    assert.equal((await fetch(app.host + "/api/clients")).status, 401);
    const list = await (await fetch(app.host + "/api/clients", { headers: { authorization: `Bearer ${app.key}` } })).json();
    assert.equal(list.selected, "kilima"); assert.deepEqual(list.clients.map((c) => c.id), ["larkspur", "kilima"]);
    assert.equal((await fetch(app.host + "/ui/select-client", { method: "POST", body: "{}" })).status, 403);
    const bad = await (await fetch(app.host + "/ui/select-client", { method: "POST", headers: { "x-sim-ui": "1" }, body: JSON.stringify({ client: "acme" }) })).json();
    assert.equal(bad.ok, false); assert.match(bad.error, /unknown client/);
    const state = await (await fetch(app.host + "/ui/state")).json();
    assert.equal(state.client.id, "kilima"); assert.equal(state.clients.length, 2);
    const page = await (await fetch(app.host + "/")).text();
    assert.match(page, /simhours.accent/); assert.match(page, /simhours.theme/);
  } finally { app.stop(); }
});
