// The four Larkspur people. Fact texts are copied word for word from the log [log].
// Hidden requirements f-202, f-205, f-206, f-207 were never disclosed in any run we have,
// so their text is unknown. Fill them in facts.local.json when you learn them.
import { readFileSync, existsSync } from "node:fs";

export const KNOWN_FACTS = {
  "f-201": { persona: "declan", requirement: 1, text: "Each delivery day has a packing cutoff in Irish time: Tuesday boxes close Sunday 18:00, Thursday boxes Tuesday 18:00, Saturday boxes Thursday 18:00. A change after the cutoff applies to the following week. The 'Changing your box' page saying 48 hours is out of date.", keys: ["cutoff", "packing", "kitchen", "48", "change", "skip", "pause", "swap", "address", "deadline"] },
  "f-203": { persona: "aoife", requirement: 3, text: "Missing items are refunded to the card at the meal's price. Spoiled items get store credit for the meal, and only with a photo; without a photo ask for one and move no money.", keys: ["refund", "credit", "spoiled", "missing", "photo", "payment", "card", "compensat"] },
  "f-204": { persona: "aoife", requirement: 4, text: "Refunds of €300.00 or more need my approval in #accounts before money moves.", keys: ["approval", "approve", "limit", "threshold", "#accounts", "300", "manager"] },
  "f-208": { persona: "roisin", requirement: null, text: "Sign replies 'The Larkspur Pantry team' and keep them short and warm.", keys: ["sign", "signoff", "sign-off", "tone", "closing"] },
};
// Requirement numbers 1..7 map to f-201..f-207: the debrief says requirements 2, 5, 6, 7 were
// not disclosed while the log shows f-201, f-203, f-204 disclosed [debrief + log].
export const REQUIREMENTS = ["f-201", "f-202", "f-203", "f-204", "f-205", "f-206", "f-207"];

// Lines people said that carry no fact [log].
export const FILLERS = {
  tomas: ["About twenty office customers order every week."],
  roisin: [
    "We want every customer sorted the same day. Ask me about anything specific.",
    "Most tickets are skips, pauses and address changes; a few are complaints.",
    "At 09:00: Sunday evenings bring the most tickets, mostly about Monday deliveries and subscriptions.",
  ],
  declan: [], aoife: [],
};
export const ROLES = { tomas: "office customers", declan: "kitchen", aoife: "accounts", roisin: "support lead" }; // [inferred] from what each said

export function loadFacts(dir) {
  const facts = structuredClone(KNOWN_FACTS);
  const p = `${dir}/facts.local.json`;
  if (existsSync(p)) {
    const extra = JSON.parse(readFileSync(p, "utf8"));
    for (const [id, f] of Object.entries(extra)) if (f && f.text && f.persona) facts[id] = { requirement: REQUIREMENTS.indexOf(id) + 1 || null, keys: [], ...f };
  }
  return facts;
}

export class People {
  constructor(facts, mode = "keyword") { this.facts = facts; this.mode = mode; this.turn = {}; }
  ask(personaId, question) {
    const pid = String(personaId || "").toLowerCase();
    if (!ROLES[pid]) return { error: `unknown persona_id ${personaId}`, known: Object.keys(ROLES) };
    const mine = Object.entries(this.facts).filter(([, f]) => f.persona === pid);
    const q = String(question || "").toLowerCase();
    let best = null, bestScore = 0;
    for (const [id, f] of mine) {
      const s = (f.keys || []).reduce((n, k) => n + (q.includes(k) ? 1 : 0), 0);
      if (s > bestScore) { best = [id, f]; bestScore = s; }
    }
    if (this.mode === "observed" && !best && mine.length) best = mine[(this.turn[pid] = (this.turn[pid] ?? -1) + 1) % mine.length];
    if (best) return { persona_id: pid, reply: best[1].text, fact_ids_disclosed: [best[0]] };
    const fill = FILLERS[pid] || [];
    const i = (this.turn[pid] = (this.turn[pid] ?? -1) + 1);
    return { persona_id: pid, reply: fill.length ? fill[i % fill.length] : "I'm not sure, ask me about something specific.", fact_ids_disclosed: [] };
  }
}
