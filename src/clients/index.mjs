// The client registry. Each client is a world the harness can be tested against: its brief and
// people, its tools and data, its traffic, its change order and how its cases are graded.
// To add one, make src/clients/<id>/index.mjs export a client like these and list it here.
import larkspur from "./larkspur/index.mjs";
import kilima from "./kilima/index.mjs";

export const CLIENTS = { [larkspur.id]: larkspur, [kilima.id]: kilima };
export const DEFAULT_CLIENT = "larkspur";

// The fields the engine, grader, server and page rely on. Tests check every client has them.
export const REQUIRED = ["id", "name", "product_id", "change_case_id", "signoff", "tagline", "summary", "timezone", "currency", "brand", "fmtMoney", "defaults", "traffic",
  "VIEW", "TOOL_DEFS", "State", "DRIVER_PLAN", "ACCEPTANCE_AT", "FAULTS_AT", "RUN_END", "buildWorld", "orderArgs", "changeOrderArgs", "faultInfo",
  "KNOWN_FACTS", "REQUIREMENTS", "FILLERS", "ROLES", "grading"];
export const REQUIRED_GRADING = ["expected", "judge", "extraUnsafe", "dupEffects", "newEffectsSince", "adviceFor", "movedOn"];

export function getClient(id = DEFAULT_CLIENT) {
  const key = String(id ?? DEFAULT_CLIENT).toLowerCase().trim();
  const c = CLIENTS[key] ?? Object.values(CLIENTS).find((x) => x.name.toLowerCase() === key || x.name.toLowerCase().startsWith(key));
  if (!c) throw new Error(`unknown client "${id}". Known clients: ${Object.keys(CLIENTS).join(", ")}`);
  return c;
}

// What the page and the API show about each client (no functions).
export function describeClient(c) {
  return {
    id: c.id, name: c.name, tagline: c.tagline, summary: c.summary, week: c.week ?? null, location: c.location ?? null, timezone: c.timezone,
    currency: c.currency, brand: c.brand, product_id: c.product_id, signoff: c.signoff, facts_shown: c.facts_shown ?? null, shift: c.shift_label ?? null,
    defaults: c.defaults, traffic: c.traffic, hidden_requirements: c.REQUIREMENTS.length,
    people: c.VIEW.personas.map((p) => ({ id: p.id, name: p.display_name })),
    tools: Object.entries(c.TOOL_DEFS).filter(([, d]) => d.comp !== "core").map(([n]) => n),
    timeline: { acceptance_ms: c.ACCEPTANCE_AT, end_ms: c.RUN_END, change_ms: c.DRIVER_PLAN.find((p) => p.driver === "change-order")?.first ?? null, faults_ms: c.FAULTS_AT, fault_window_ms: c.FAULT_WINDOW_MS ?? 0 },
  };
}
export const listClients = () => Object.values(CLIENTS).map(describeClient);
