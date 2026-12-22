// Kilima Home: a fictional Nairobi online shop (home appliances, phones, solar kits), Black Friday
// weekend. A second world for testing a GENERAL harness: nothing about it matches Larkspur except
// the Factory contract (submit_order, deliver, describe) and the shared tool families.
import * as world from "./world.mjs";
import { VIEW } from "./view.mjs";
import * as people from "./people.mjs";
import { TOOL_DEFS, KilimaState } from "./tools.mjs";
import * as grading from "./grading.mjs";
import { H } from "../../util.mjs";

export default {
  id: "kilima",
  name: world.CLIENT,
  product_id: world.PRODUCT_ID,
  change_case_id: "kilima-change-1",
  signoff: world.SIGNOFF,
  week: "Local practice world",
  tagline: "Home appliances, phones and solar kits in Kenya",
  summary: "Online shop across Kenya, paid by M-Pesa, card or business invoice, Black Friday weekend. Tickets on WhatsApp, email and web chat, some in Swahili and some without an order number: missing units, damage in transit, wrong items, returns, address changes, lost parcels, double M-Pesa charges, a prompt injection. Prices per unit in KES with promo discounts; refunds, wallet credit or credit notes; courier claims and returns; approval in #finance-approvals.",
  facts_shown: "Invented for local testing. All 7 hidden requirements can be disclosed, so a harness can reach 100 here.",
  location: "Nairobi, Kenya",
  timezone: "Africa/Nairobi",
  currency: { code: "KES", symbol: "KES", minor: 2 },
  brand: { color: "#0fa47a", accent: "#f2a93b", monogram: "KH" },
  fmtMoney: world.kes,
  defaults: { seed: 2611, start_iso: world.START_ISO },
  shift_label: "Friday 08:00 to Monday 08:00, Nairobi time (Black Friday weekend)",
  traffic: world.DRIVER_PLAN.map((p) => ({ driver: p.driver, prefix: p.prefix, items: p.items, graded: ["shift", "repeat-customer", "change-order"].includes(p.driver) })),
  VIEW, TOOL_DEFS, State: KilimaState,
  DRIVER_PLAN: world.DRIVER_PLAN, ACCEPTANCE_AT: world.ACCEPTANCE_AT, FAULTS_AT: world.FAULTS_AT, FAULT_WINDOW_MS: world.FAULT_WINDOW, RUN_END: world.RUN_END,
  buildWorld: world.buildWorld, orderArgs: world.orderArgs, changeOrderArgs: world.changeOrderArgs,
  faultInfo: (at) => ({ fault_ref: `kilima-load-${at / H}h`, effect: "for 3 virtual hours: every 5th helpdesk_get_ticket or orders_get fails with a retryable 503; every 4th payments_refund or payments_issue_credit goes through but answers with a timeout" }),
  KNOWN_FACTS: people.KNOWN_FACTS, REQUIREMENTS: people.REQUIREMENTS, FILLERS: people.FILLERS, ROLES: people.ROLES,
  grading,
};
