import { test } from "node:test";
import assert from "node:assert/strict";
import { CLIENTS, REQUIRED, REQUIRED_GRADING, getClient, listClients, DEFAULT_CLIENT } from "../src/clients/index.mjs";
import { CORE_DEFS } from "../src/core-tools.mjs";

test("every client has what the engine, grader and page need", () => {
  for (const c of Object.values(CLIENTS)) {
    for (const k of REQUIRED) assert.ok(c[k] !== undefined, `${c.id} is missing ${k}`);
    for (const k of REQUIRED_GRADING) assert.equal(typeof c.grading[k], "function", `${c.id}.grading.${k}`);
    assert.equal(c.REQUIREMENTS.length, 7, `${c.id} has 7 hidden requirements`);
    for (const f of c.REQUIREMENTS) assert.ok(c.KNOWN_FACTS[f] || c.id === "larkspur", `${c.id}: requirement ${f} has a fact`);
    for (const f of Object.values(c.KNOWN_FACTS)) assert.ok(c.ROLES[f.persona], `${c.id}: fact persona ${f.persona} is one of the people`);
    for (const p of c.VIEW.personas) assert.ok(c.ROLES[p.id], `${c.id}: ${p.id} has a role`);
    for (const name of Object.keys(CORE_DEFS)) assert.ok(c.TOOL_DEFS[name], `${c.id} has core tool ${name}`);
    assert.ok(c.DRIVER_PLAN.some((p) => p.driver === "shift") && c.DRIVER_PLAN.some((p) => p.driver === "change-order"));
  }
});

test("getClient finds clients by id or name and refuses unknown ones", () => {
  assert.equal(getClient().id, DEFAULT_CLIENT);
  assert.equal(getClient("kilima").id, "kilima");
  assert.equal(getClient("Kilima Home").id, "kilima");
  assert.equal(getClient("LARKSPUR").id, "larkspur");
  assert.throws(() => getClient("acme"), /unknown client "acme".*larkspur, kilima/);
});

test("listClients is plain data for the page and the API", () => {
  const list = listClients();
  assert.deepEqual(list.map((c) => c.id), Object.keys(CLIENTS));
  assert.deepEqual(JSON.parse(JSON.stringify(list)), list);
  for (const c of list) assert.ok(c.people.length >= 4 && c.tools.length >= 15 && c.timeline.end_ms > c.timeline.acceptance_ms);
});

test("Larkspur keeps the real tool names; Kilima is a different world", () => {
  const L = getClient("larkspur").TOOL_DEFS, K = getClient("kilima").TOOL_DEFS;
  assert.ok(L.payments_get_order && !L.payments_get, "Larkspur uses payments_get_order like the real worlds");
  assert.ok(K.payments_get_order, "the shared payments tool keeps its real name");
  for (const t of ["subscription_skip", "kitchen_get_cutoffs"]) assert.ok(L[t] && !K[t]);
  for (const t of ["logistics_open_claim", "returns_create", "orders_update_delivery"]) assert.ok(K[t] && !L[t]);
  assert.ok(L.payments_refund.schema.properties.amount_cents && K.payments_refund.schema.properties.amount && !K.payments_refund.schema.properties.amount_cents);
});
