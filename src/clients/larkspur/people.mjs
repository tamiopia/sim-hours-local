// The four Larkspur people. Fact texts are copied word for word from the log [log].
// Hidden requirements f-202, f-205, f-206, f-207 were never disclosed in any run we have,
// so their text is unknown. Fill them in facts.local.json when you learn them.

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
