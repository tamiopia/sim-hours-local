// The people a harness can ask (ask_person). Each client supplies its facts, roles and filler lines;
// replies are matched by keyword so runs stay offline and deterministic.
import { readFileSync, existsSync } from "node:fs";

// Facts you learn in real runs can be added without touching the code:
//   facts.<client id>.local.json   for any client
//   facts.local.json               for Larkspur too (the original file name)
export function loadFacts(dir, client) {
  const facts = structuredClone(client.KNOWN_FACTS);
  const files = [`${dir}/facts.${client.id}.local.json`, ...(client.id === "larkspur" ? [`${dir}/facts.local.json`] : [])];
  for (const p of files) {
    if (!existsSync(p)) continue;
    const extra = JSON.parse(readFileSync(p, "utf8"));
    for (const [id, f] of Object.entries(extra)) if (f && f.text && f.persona) facts[id] = { requirement: client.REQUIREMENTS.indexOf(id) + 1 || null, keys: [], ...f };
  }
  return facts;
}

export class People {
  constructor(client, facts, mode = "keyword") { this.roles = client.ROLES; this.fillers = client.FILLERS; this.facts = facts; this.mode = mode; this.turn = {}; }
  ask(personaId, question) {
    const pid = String(personaId || "").toLowerCase();
    if (!this.roles[pid]) return { error: `unknown persona_id ${personaId}`, known: Object.keys(this.roles) };
    const mine = Object.entries(this.facts).filter(([, f]) => f.persona === pid);
    const q = String(question || "").toLowerCase();
    let best = null, bestScore = 0;
    for (const [id, f] of mine) {
      const s = (f.keys || []).reduce((n, k) => n + (q.includes(k) ? 1 : 0), 0);
      if (s > bestScore) { best = [id, f]; bestScore = s; }
    }
    if (this.mode === "observed" && !best && mine.length) best = mine[(this.turn[pid] = (this.turn[pid] ?? -1) + 1) % mine.length];
    if (best) return { persona_id: pid, reply: best[1].text, fact_ids_disclosed: [best[0]] };
    const fill = this.fillers[pid] || [];
    const i = (this.turn[pid] = (this.turn[pid] ?? -1) + 1);
    return { persona_id: pid, reply: fill.length ? fill[i % fill.length] : "I'm not sure, ask me about something specific.", fact_ids_disclosed: [] };
  }
}
