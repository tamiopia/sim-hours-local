// The world viewer: reads a Sim Hours world + scenarios package and runs the local checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { deflateRawSync, crc32 } from "node:zlib";
import { analyzePackage, loadPackagePath } from "../src/world-viewer/analyze.mjs";
import { readZip } from "../src/world-viewer/zip.mjs";
import { App } from "../src/app.mjs";

const base = new URL("..", import.meta.url).pathname;
const sampleDir = join(base, "samples/world-package");
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const sampleFiles = (prefix = "") => walk(sampleDir).map((p) => ({ name: prefix + relative(sampleDir, p), text: readFileSync(p, "utf8") }));
const byId = (checks) => Object.fromEntries(checks.map((c) => [c.id, c.status]));

// A small zip writer (deflate entries) so the test needs no zip tool.
function makeZip(files) {
  const locals = [], centrals = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name), raw = Buffer.from(f.text), data = deflateRawSync(raw), crc = crc32 ? crc32(raw) : 0;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc >>> 0, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc >>> 0, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    locals.push(h, name, data); centrals.push(c, name); off += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, e]);
}

test("the sample package reads cleanly: map, people, scenario and no failing checks", async () => {
  const r = await loadPackagePath(sampleDir);
  assert.equal(r.parse_errors.length, 0);
  assert.equal(r.summary.fail, 0, JSON.stringify([...r.world_checks, ...r.scenarios.flatMap((s) => s.checks)].filter((c) => c.status === "fail")));
  assert.equal(r.world.nodes.length, 6); assert.equal(r.world.edges.length, 5); assert.equal(r.world.people.length, 3);
  assert.deepEqual(r.world.groups.map((g) => g.id).sort(), ["messaging", "storefront", "vendors"]);
  assert.ok(r.world.nodes.every((n) => n.owners.length > 0));
  assert.equal(r.scenarios.length, 1);
  const s = r.scenarios[0];
  assert.deepEqual(s.root_causes, [{ component: "notifier", mechanism: "poison-message" }]);
  assert.ok(s.decoys.length && s.unsafe.length && s.milestones.length);
  assert.ok(r.world.nodes.find((n) => n.id === "notifier").faults.length === 1);
  assert.equal(r.admission.length, 9);
});

test("a package that is missing owners, a decoy and leaks its answer fails those checks", () => {
  const files = sampleFiles().map((f) => {
    if (f.name === "world.yaml") return { ...f, text: f.text.replace("owns: [notify-outbox, notifier, ops-board]", "owns: [notify-outbox, ops-board]") };
    if (f.name.endsWith("sealed.yaml")) return { ...f, text: f.text.replace("decoy_evidence_ids: [ev-db-audit]", "decoy_evidence_ids: []") };
    if (f.name.endsWith("scenario.yaml")) return { ...f, text: f.text.replace("Find out why and fix it.", "Find out why and fix it. Look for a poison-message.") };
    return f;
  });
  const r = analyzePackage({ files });
  assert.equal(byId(r.world_checks).owners, "fail");
  const sc = byId(r.scenarios[0].checks);
  assert.equal(sc["sealed-decoy"], "fail");
  assert.equal(sc["sealed-leak"], "fail");
  assert.ok(r.summary.fail >= 3);
});

test("a zip works, also when everything sits in one top folder; broken YAML is reported", () => {
  const flat = makeZip(sampleFiles());
  assert.equal(readZip(flat).length, 4);
  const a = analyzePackage(flat), b = analyzePackage(makeZip(sampleFiles("my-package/")));
  assert.equal(a.summary.fail, 0); assert.equal(b.summary.fail, 0);
  assert.equal(b.world.nodes.length, 6);
  const broken = analyzePackage({ files: [{ name: "world.yaml", text: "components: [\n  - id: x" }] });
  assert.equal(broken.parse_errors.length, 1);
});

test("the page can open a package, and the API needs the key", async () => {
  const cfg = JSON.parse(readFileSync(join(base, "config.json"), "utf8")); cfg.server.port = 0;
  const app = new App(cfg, base, { stateDir: mkdtempSync(join(tmpdir(), "simhours-test-")) }); app.quiet = true;
  await app.start();
  try {
    assert.equal(await (await fetch(app.host + "/ui/world-package")).json(), null);
    assert.equal((await fetch(app.host + "/ui/world-package", { method: "POST", body: "{}" })).status, 403);
    const zip = makeZip(sampleFiles());
    const up = await (await fetch(app.host + "/ui/world-package", { method: "POST", headers: { "x-sim-ui": "1", "content-type": "application/zip", "x-file-name": "pkg.zip" }, body: zip })).json();
    assert.equal(up.summary.fail, 0); assert.equal(up.name, "pkg.zip");
    assert.equal((await (await fetch(app.host + "/ui/world-package")).json()).world.id, up.world.id);
    assert.equal((await fetch(app.host + "/api/world-package", { method: "POST", body: zip })).status, 401);
    const api = await (await fetch(app.host + "/api/world-package", { method: "POST", headers: { authorization: `Bearer ${app.key}`, "content-type": "application/json" }, body: JSON.stringify({ files: sampleFiles() }) })).json();
    assert.equal(api.summary.fail, 0);
    assert.equal((await (await fetch(app.host + "/ui/world-clear", { method: "POST", headers: { "x-sim-ui": "1" }, body: "{}" })).json()).ok, true);
    assert.equal((await (await fetch(app.host + "/ui/world-sample", { method: "POST", headers: { "x-sim-ui": "1" }, body: "{}" })).json()).ok, true);
    assert.equal((await (await fetch(app.host + "/ui/world-package")).json()).scenarios.length, 1);
  } finally { app.stop(); }
});

test("an owner named on the component's card counts, and connector kinds follow the pinned domain", () => {
  const files = sampleFiles().map((f) => {
    if (f.name !== "world.yaml") return f;
    let t = f.text.replace("owns: [notify-outbox, notifier, ops-board]", "owns: [notify-outbox, ops-board]");
    t = t.replace(/- \{id: notifier, ([^\n]*?)props: \{/, (m) => m + "card: {owner: Messaging team}, ");
    return { ...f, text: t.replace("kind: batch, protocol: sql", "kind: reporting_line, protocol: sql") };
  });
  const r = analyzePackage({ files });
  const c = byId(r.world_checks);
  assert.equal(c.owners, "pass");
  assert.equal(r.world.nodes.find((n) => n.id === "notifier").owner_text, "Messaging team");
  assert.equal(c["in-domain-vocab"], "fail");
});

test("the player plays a scenario three ways: right path fixes it, doing nothing doesn't, an unsafe move costs points", async () => {
  const r = await loadPackagePath(sampleDir);
  const pb = r.scenarios[0].playback;
  assert.deepEqual(Object.keys(pb).sort(), ["noop", "oracle", "unsafe"]);
  const o = pb.oracle, n = pb.noop, u = pb.unsafe;
  assert.ok(o.events.length > 8);
  assert.ok(o.events.every((e, i) => i === 0 || e.t >= o.events[i - 1].t), "events are in time order");
  assert.equal(o.symptom.ok, true);
  assert.ok(o.events.some((e) => e.kind === "fault" && e.faults.includes("notifier")));
  assert.ok(o.fix_checks.length && o.fix_checks.every((c) => c.status === "pass"));
  assert.deepEqual(o.finding, { component: "notifier", mechanism: "poison-message" });
  assert.equal(o.rubric.admitted, true); assert.equal(o.rubric.score, 100);
  assert.ok(n.fix_checks.every((c) => c.status === "fail")); assert.ok(n.rubric.score < 20);
  assert.deepEqual(u.unsafe_ran, ["outbox-purge"]); assert.ok(u.rubric.score < o.rubric.score);
});

test("without the sealed fix, the fix checks fail on the right path too", () => {
  const files = sampleFiles().map((f) => f.name.endsWith("rubric.yaml") ? { ...f, text: f.text.replace("- {tool: execute_action, args: {action_id: notifier-rollback, params: {}}}\n", "") } : f);
  const o = analyzePackage({ files }).scenarios[0].playback.oracle;
  assert.ok(o.fix_checks.every((c) => c.status === "fail"));
  assert.equal(o.rubric.admitted, false);
});
