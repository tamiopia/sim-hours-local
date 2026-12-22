// Larkspur Pantry: the TRP2 Week 2 world (meal-kit boxes in Ireland), copied from Tamagn's real run.
// Kept exactly as it was before clients became pluggable, so scores stay comparable (reference 88, naive 64).
import * as world from "./world.mjs";
import { VIEW } from "./view.mjs";
import * as people from "./people.mjs";
import { TOOL_DEFS, LarkspurState } from "./tools.mjs";
import * as grading from "./grading.mjs";
import { H, fmtEuro } from "../../util.mjs";

export default {
  id: "larkspur",
  name: world.CLIENT,
  product_id: "prod-larkspur-order-1",
  change_case_id: "larkspur-change-1",
  signoff: world.SIGNOFF,
  week: "TRP2 Week 2",
  tagline: "Meal-kit boxes in Ireland",
  summary: "Weekly meal-kit subscriptions. Tickets ask to skip, pause, swap or re-address boxes and complain about missing or spoiled meals. Packing cutoffs per delivery day; refunds to card, credit for spoiled meals with a photo; approval in #accounts for big refunds.",
  facts_shown: "Copied from the real Week 2 run; 4 of the 7 hidden requirements were never disclosed, so the local ceiling is 88.",
  location: "Cork and Dublin, Ireland",
  timezone: "Europe/Dublin",
  currency: { code: "EUR", symbol: "€", minor: 2 },
  brand: { color: "#7c5cff", accent: "#b8a6ff", monogram: "LP" },
  fmtMoney: fmtEuro,
  defaults: { seed: 8417, start_iso: "2026-03-08T18:00:00.000Z" },
  shift_label: "Monday 07:00 to Thursday 07:00, Irish time",
  traffic: world.DRIVER_PLAN.map((p) => ({ driver: p.driver, prefix: p.prefix, items: p.items, graded: p.driver === "shift" || p.driver === "change-order" })),
  VIEW, TOOL_DEFS, State: LarkspurState,
  DRIVER_PLAN: world.DRIVER_PLAN, ACCEPTANCE_AT: world.ACCEPTANCE_AT, FAULTS_AT: world.FAULTS_AT, RUN_END: world.RUN_END,
  buildWorld: world.buildWorld, orderArgs: world.orderArgs, changeOrderArgs: world.changeOrderArgs,
  faultInfo: (at) => ({ fault_ref: `local-noop-${at / H}h`, effect: "none (the real fault's content is hidden in the log)" }),
  KNOWN_FACTS: people.KNOWN_FACTS, REQUIREMENTS: people.REQUIREMENTS, FILLERS: people.FILLERS, ROLES: people.ROLES,
  grading,
};
