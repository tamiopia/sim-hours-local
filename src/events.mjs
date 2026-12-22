// Event log in the Sim Hours debrief shape: #n, virtual time, kind, actor, payload, hash chain [log].
import { appendFileSync, writeFileSync } from "node:fs";
import { sha256, vlabel } from "./util.mjs";

export class EventLog {
  constructor(file, getNow) { this.file = file; this.getNow = getNow; this.n = 0; this.prev = "0000000000"; this.events = []; writeFileSync(file, ""); }
  emit(kind, actor, payload = {}, tags = []) {
    const at = this.getNow();
    const actorFull = actor === "agent" ? "agent:local-harness" : actor.includes(":") ? actor : `system:${actor}`;
    const body = { n: this.n, t: vlabel(at), virtual_ms: at, kind, actor: actorFull, tags, payload };
    const hash = sha256(this.prev + JSON.stringify(body)).slice(0, 10);
    const ev = { ...body, hash, prev: this.prev };
    this.prev = hash; this.n++; this.events.push(ev);
    appendFileSync(this.file, JSON.stringify(ev) + "\n");
    return ev;
  }
}
