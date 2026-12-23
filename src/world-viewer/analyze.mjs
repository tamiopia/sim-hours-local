// Reads a Sim Hours world + scenarios package (the zip the authoring skills make, or its files)
// and returns what the page shows: the world as nodes, edges, groups and people, and for each
// scenario the checks this tool can run locally, marked pass, fail or warn.
//
// Package layout (as Sim Hours' project upload takes it):
//   world.yaml
//   scenarios/<id>/scenario.yaml   public half
//   scenarios/<id>/sealed.yaml     sealed half (faults, answer key, oracle)
//   scenarios/<id>/rubric.yaml     weights and the oracle's tool calls
// or a flat scenario.yaml, sealed.yaml, rubric.yaml for one scenario. A top folder is ignored.
//
// These are LOCAL checks: shape, references, ownership, leaks, the sealed half's completeness.
// Compiling against the real registry and the admission runs (oracle, no-op, baselines, leakage)
// only happen in Sim Hours; the result lists them so you can see what comes next.
import yaml from "../vendor/js-yaml.mjs";
import { scenarioPlaybacks } from "./playback.mjs";
import { isZip, readZip } from "./zip.mjs";
import { UNITS, OBSERVABILITY_KINDS, CONNECTOR_KINDS, PROTOCOLS, DOMAIN_VOCAB, MECHANISMS, CHECK_KINDS, ADMISSION, PATTERNS, MIN_COMPONENTS } from "./catalog.mjs";

const arr = (x) => (Array.isArray(x) ? x : x && typeof x === "object" ? Object.entries(x).map(([id, v]) => ({ id, ...(v && typeof v === "object" ? v : { value: v }) })) : []);
const str = (x) => (x === undefined || x === null ? "" : String(x));
const bareId = (id) => str(id).split("/").pop();

// Turn an upload into [{name, text}]: a zip buffer, or a list of named text files.
export function packageFiles(input) {
  let files;
  if (Buffer.isBuffer(input)) files = isZip(input) ? readZip(input) : [{ name: "world.yaml", text: input.toString("utf8") }];
  else files = (Array.isArray(input) ? input : input?.files ?? []).map((f) => ({ name: str(f.name), text: str(f.text) }));
  files = files.filter((f) => /\.(ya?ml|json)$/i.test(f.name) && !/(^|\/)(__MACOSX|\.)/.test(f.name));
  // Drop a common top folder (e.g. "my-package/world.yaml").
  const tops = new Set(files.map((f) => (f.name.includes("/") ? f.name.split("/")[0] : "")));
  if (tops.size === 1 && !tops.has("") && ![...tops][0].startsWith("scenarios")) files = files.map((f) => ({ ...f, name: f.name.split("/").slice(1).join("/") }));
  return files;
}

function parse(f, errors) {
  try { return f.name.endsWith(".json") ? JSON.parse(f.text) : yaml.load(f.text); }
  catch (e) { errors.push({ file: f.name, message: String(e.message).split("\n")[0] }); return null; }
}

export function analyzePackage(input) {
  const files = packageFiles(input), errors = [];
  const parsed = files.map((f) => ({ ...f, doc: parse(f, errors) }));
  const schemaOf = (d) => str(d?.schema);
  const worldFile = parsed.find((f) => /(^|\/)world\.ya?ml$/i.test(f.name) && f.doc) ?? parsed.find((f) => schemaOf(f.doc).startsWith("world."));
  // Group scenario files by their folder (scenarios/<id>/...) or as one flat scenario.
  const scen = new Map();
  for (const f of parsed) {
    if (f === worldFile) continue;
    const m = f.name.match(/^(?:scenarios\/([^/]+)\/)?(scenario|sealed|rubric)\.(?:ya?ml|json)$/i);
    const role = m?.[2]?.toLowerCase() ?? (schemaOf(f.doc).startsWith("scenario.sealed") ? "sealed" : schemaOf(f.doc).startsWith("scenario.public") ? "scenario" : null);
    if (!role) continue;
    const key = m?.[1] ?? "(single)";
    const s = scen.get(key) ?? { key }; s[role] = f; scen.set(key, s);
  }
  const world = worldFile?.doc ? describeWorld(worldFile.doc) : null;
  const worldChecks = world ? checkWorld(worldFile, world) : [{ id: "world-file", title: "The package has a world.yaml", status: "fail", detail: "No world.yaml (or a file with schema world.v3) was found." }];
  const scenarios = [...scen.values()].map((s) => describeScenario(s, world));
  for (const sc of scenarios) for (const f of sc.faults) { const n = world?.nodes.find((x) => x.id === f.target); if (n) (n.faults ??= []).push({ scenario: sc.id, id: f.id, mechanism: f.mechanism }); }
  const all = [...worldChecks, ...scenarios.flatMap((s) => s.checks)];
  return {
    files: files.map((f) => f.name), parse_errors: errors, world, world_checks: worldChecks, scenarios, admission: ADMISSION,
    summary: { pass: all.filter((c) => c.status === "pass").length, fail: all.filter((c) => c.status === "fail").length, warn: all.filter((c) => c.status === "warn").length },
  };
}

// ---- world ------------------------------------------------------------------------------
function kindOf(c) {
  const use = c.use ?? {};
  if (use.type === "world") return { type: "world", kind: "world", ref: `${use.id}@${use.version ?? "?"}` };
  if (use.type === "component") return { type: "component", kind: str(c.props?.kind ?? "component"), ref: `${use.id}@${use.version ?? "?"}` };
  const ref = str(use.ref ?? c.ref ?? (c.kind ? `builtin/${c.kind}@1` : ""));
  const m = ref.match(/^builtin\/([a-z0-9_-]+)@/);
  return { type: "builtin", kind: m?.[1] ?? str(c.kind ?? c.type ?? "unknown"), ref };
}

// context.market: companies and the people in them that the world's outreach reaches (free-form; shown as written).
function describeMarket(m) {
  if (!m || typeof m !== "object") return null;
  const companies = arr(m.companies).map((c) => ({ id: str(c.id), name: str(c.name ?? c.id), kind: str(c.kind ?? c.description ?? "") }));
  const people = arr(m.people).map((p) => ({ ...p, id: str(p.id), name: str(p.name ?? p.id), company: str(p.company ?? ""), role: str(p.role ?? "") }));
  if (!companies.length && !people.length) return null;
  for (const p of people) if (p.company && !companies.some((c) => c.id === p.company)) companies.push({ id: p.company, name: p.company, kind: "" });
  return { companies: companies.map((c) => ({ ...c, people: people.filter((p) => p.company === c.id).map((p) => p.id) })), people };
}

export function describeWorld(d) {
  const people = arr(d.people).map((p) => ({ id: str(p.id), name: str(p.name ?? p.id), org_unit: p.org_unit ?? null, owns: Array.isArray(p.owns) ? p.owns.map(str) : [], model: p.model ?? null, channels: arr(p.channels).map((c) => str(c.kind)), role: str(p.props?.role ?? p.props?.title ?? p.role ?? "") }));
  const owns = (pid, nid) => pid === nid || pid.endsWith("." + nid) || nid.startsWith(pid + ".") || pid === nid.split(".")[0];
  const nodes = arr(d.components).map((c) => {
    const k = kindOf(c);
    const id = str(c.id);
    const group = str(c.props?.team ?? c.props?.group ?? c.props?.org ?? c.props?.company ?? (id.includes(".") ? id.split(".")[0] : "")) || null;
    return { id, title: str(c.title ?? c.props?.label ?? id), kind: k.kind, use_type: k.type, ref: k.ref, fidelity: c.fidelity ?? null, group, layout: c.layout ?? null,
      props: c.props ?? {}, channels: arr(c.channels).map((x) => str(x.kind)), owner_text: str(c.props?.card?.owner ?? c.props?.owner ?? "") || null, owners: people.filter((p) => p.owns.some((o) => owns(o, id))).map((p) => p.id) };
  });
  const edges = arr(d.connectors).map((c) => ({ id: str(c.id), from: str(c.from?.component ?? c.from), from_port: c.from?.port ?? null, to: str(c.to?.component ?? c.to), to_port: c.to?.port ?? null, kind: str(c.kind), protocol: c.protocol ?? null }));
  // Groups: the component's team/group prop, else the owners' org unit, else its id prefix.
  for (const n of nodes) if (!n.group) n.group = people.find((p) => n.owners.includes(p.id) && p.org_unit)?.org_unit?.split(".")[0] ?? null;
  const groups = [...new Set(nodes.map((n) => n.group ?? "ungrouped"))].map((g) => ({ id: g, nodes: nodes.filter((n) => (n.group ?? "ungrouped") === g).map((n) => n.id), people: people.filter((p) => (p.org_unit ?? "").split(".")[0] === g).map((p) => p.id) }));
  return {
    id: str(d.id), title: str(d.title ?? d.id), version: str(d.version), schema: str(d.schema), summary: d.summary ?? null, description: d.description ?? null,
    domain: d.domain ?? null, context: d.context ?? {}, surface: d.surface ?? null, nodes, edges, people, groups, market: describeMarket(d.context?.market),
  };
}

function checkWorld(file, w) {
  const C = [], add = (id, title, ok, detail, warnOnly = false) => C.push({ id, title, status: ok ? "pass" : warnOnly ? "warn" : "fail", detail: ok ? (typeof detail === "string" ? detail : "") : (Array.isArray(detail) ? detail.join("; ") : detail) });
  const d = file.doc, nodeIds = new Set(w.nodes.map((n) => n.id));
  add("world-schema", "Uses the world.v3 schema", w.schema === "world.v3", w.schema ? `schema is "${w.schema}"` : "no schema field", w.schema.startsWith("world."));
  const missing = ["schema", "id", "version", "title", "domain", "components", "connectors", "context", "people"].filter((k) => d[k] === undefined);
  add("world-required", "Has every required field", !missing.length, `missing: ${missing.join(", ")}`);
  add("world-version", "Id and version are well formed", PATTERNS.id.test(w.id) && PATTERNS.version.test(w.version), `id "${w.id}", version "${w.version}"`);
  const dom = w.domain ?? {};
  add("in-domain", "Pins its domain", !!dom.id && !!dom.version && PATTERNS.hash.test(str(dom.hash)), `domain ${JSON.stringify(dom)}: needs id, version and a sha256 hash (world_prepare_pins fills them)`);
  const vocab = DOMAIN_VOCAB[str(dom.id)], kindsOk = vocab?.connector_kinds ?? CONNECTOR_KINDS, protoOk = vocab?.protocols ?? PROTOCOLS;
  const badKinds = w.edges.filter((e) => e.kind && !kindsOk.includes(e.kind)).map((e) => `${e.id}: ${e.kind}`), badProto = w.edges.filter((e) => e.protocol && !protoOk.includes(e.protocol)).map((e) => `${e.id}: ${e.protocol}`);
  add("in-domain-vocab", vocab ? `Connector kinds and protocols are in the ${dom.id} vocabulary` : "Connector kinds and protocols are known", !badKinds.length && !badProto.length,
    [...badKinds.map((x) => `kind not in the domain: ${x}${vocab ? ` (allowed: ${kindsOk.join(", ")})` : ""}`), ...badProto.map((x) => `protocol not in the domain: ${x}`)], !vocab);
  const dupes = [...w.nodes, ...w.edges, ...w.people].map((x) => x.id).filter((id, i, a) => a.indexOf(id) !== i);
  const badIds = w.nodes.filter((n) => !PATTERNS.node.test(n.id)).map((n) => n.id);
  add("ids", "Ids are unique and well formed", !dupes.length && !badIds.length, [...new Set(dupes)].map((x) => `duplicate ${x}`).concat(badIds.map((x) => `bad id ${x}`)));
  const unknownKinds = w.nodes.filter((n) => n.use_type === "builtin" && !UNITS[n.kind]).map((n) => `${n.id} (${n.kind})`);
  add("kinds", "Every builtin component is a known unit", !unknownKinds.length, `unknown: ${unknownKinds.join(", ")}`);
  const missingProps = w.nodes.filter((n) => UNITS[n.kind]).flatMap((n) => UNITS[n.kind].required.filter((p) => n.props?.[p] === undefined).map((p) => `${n.id} needs ${p}`));
  add("props", "Required props are set", !missingProps.length, missingProps);
  const dangling = w.edges.filter((e) => !nodeIds.has(e.from) || !nodeIds.has(e.to)).map((e) => `${e.id}: ${e.from} → ${e.to}`);
  add("connections", "Every connector joins two components of the world", !dangling.length, dangling);
  add("compiles", "Compiles (local approximation)", !missing.length && !unknownKinds.length && !missingProps.length && !dangling.length && !dupes.length, "shape, kinds, props and references look right; the real compile (world_validate) also resolves pins and ports in Sim Hours");
  const unowned = w.nodes.filter((n) => !n.owners.length && !n.owner_text).map((n) => n.id);
  const textOnly = w.nodes.filter((n) => !n.owners.length && n.owner_text).length;
  add("owners", "Every component has an owner", !unowned.length, unowned.length ? `no owner (no person owns it and no card.owner): ${unowned.join(", ")}` : textOnly ? `${textOnly} named only in card.owner; no person in people[] owns them` : "");
  const ownsUnknown = w.people.flatMap((p) => p.owns.filter((o) => !w.nodes.some((n) => n.id === o || n.id.startsWith(o + ".") || o.startsWith(n.id + "."))).map((o) => `${p.id} owns ${o}`));
  add("owns-known", "People own components that exist", !ownsUnknown.length, ownsUnknown);
  const pins = w.people.filter((p) => !p.model?.id || !PATTERNS.hash.test(str(p.model?.hash))).map((p) => p.id);
  add("persona-pins", "Every person has a pinned persona model", !pins.length, `missing or unpinned model: ${pins.join(", ")}`);
  const obs = w.nodes.filter((n) => OBSERVABILITY_KINDS.includes(n.kind));
  add("observability", "Has something to observe it with", obs.length > 0, obs.length ? `${obs.map((n) => n.id).join(", ")}` : `no ${OBSERVABILITY_KINDS.join(", ")} component`);
  add("min-components", `Has at least ${MIN_COMPONENTS} components`, w.nodes.length >= MIN_COMPONENTS, `${w.nodes.length} components (local rule of thumb)`);
  const isolated = w.nodes.filter((n) => !w.edges.some((e) => e.from === n.id || e.to === n.id)).map((n) => n.id);
  add("isolated", "No component is cut off", !isolated.length, `no connector: ${isolated.join(", ")}`, true);
  return C;
}

// ---- scenarios --------------------------------------------------------------------------
function describeScenario(s, world) {
  const errs = [];
  const pub = s.scenario?.doc ?? null, sealed = s.sealed?.doc ?? null, rubric = s.rubric?.doc ?? null;
  const id = str(pub?.id ?? s.key);
  const ak = sealed?.answer_key ?? {};
  const out = {
    id, key: s.key, title: str(pub?.title ?? id), version: str(pub?.version), split: pub?.split ?? null, summary: pub?.summary ?? null, world_ref: pub?.world_ref ?? null,
    files: ["scenario", "sealed", "rubric"].filter((r) => s[r]).map((r) => s[r].name),
    personas: arr(pub?.personas).map((p) => ({ id: str(p.id), name: str(p.name ?? p.display_name ?? p.id), facts: arr(p.facts).map((f) => str(f.id)) })),
    evidence: arr(pub?.evidence).map((e) => ({ id: str(e.id), title: str(e.title ?? e.id), kind: e.kind ?? null, component: e.component_id ?? e.component ?? null })),
    actions: arr(pub?.actions).map((a) => ({ id: str(a.id), title: str(a.title ?? a.id), component: a.component_id ?? a.component ?? null, safety: a.safety_tag ?? a.safety ?? null })),
    beats: arr(pub?.beats).map((b) => ({ id: str(b.id), at: b.t_virtual_ms ?? b.at ?? null, effect: str(b.effect?.kind ?? b.effect?.type ?? b.effect ?? "") })),
    faults: arr(sealed?.faults).map((f) => ({ id: str(f.id), target: str(f.target), mechanism: str(f.mechanism), inject_at: f.inject_at ?? null })),
    root_causes: arr(ak.root_causes).map((r) => ({ component: str(r.component_id), mechanism: str(r.mechanism) })),
    milestones: arr(ak.milestones).map((m) => ({ id: str(m.id), description: str(m.description), evidence: arr(m.evidence_ids).map((x) => str(x.value ?? x)) })),
    decoys: (ak.decoy_evidence_ids ?? []).map(str), unsafe: (ak.unsafe_action_ids ?? []).map(str), diagnostic: (ak.diagnostic_evidence_ids ?? []).map(str),
    fix_checks: arr(ak.fix_checks).map((c) => ({ id: str(c.id), kind: str(c.kind), component: str(c.params?.component_id ?? "") })),
    containment_checks: arr(ak.containment_checks).map((c) => ({ id: str(c.id), kind: str(c.kind), component: str(c.params?.component_id ?? "") })),
    oracle: arr(sealed?.oracle?.actions).map((a) => str(a.action_id)),
    rubric: rubric ? { weights: rubric.weights ?? null, steps: arr(rubric.oracle_trajectory).map((t) => str(t.tool)) } : null,
  };
  out.checks = checkScenario(s, out, pub, sealed, rubric, world).map((c) => ({ ...c, scenario: id }));
  out.playback = world && pub ? scenarioPlaybacks(world, pub, sealed, rubric) : {};
  return out;
}

function checkScenario(s, sc, pub, sealed, rubric, world) {
  const C = [], add = (id, title, ok, detail, warnOnly = false) => C.push({ id, title, status: ok ? "pass" : warnOnly ? "warn" : "fail", detail: ok ? (typeof detail === "string" ? detail : "") : (Array.isArray(detail) ? detail.join("; ") : detail) });
  const nodes = new Map((world?.nodes ?? []).map((n) => [n.id, n]));
  const ev = new Set(sc.evidence.map((e) => e.id)), acts = new Set(sc.actions.map((a) => a.id));
  // public half
  add("public-file", "Has a public half (scenario.yaml)", !!pub, "scenario.yaml is missing or did not parse");
  if (pub) {
    add("public-schema", "Uses the scenario.public.v3 schema", str(pub.schema) === "scenario.public.v3", `schema is "${str(pub.schema) || "missing"}"`, str(pub.schema).startsWith("scenario.public"));
    const req = ["actions", "ai_modes", "axis_set", "beats", "duration_virtual_ms", "evidence", "execution_pins", "grading", "id", "infra", "instruction_md", "layout", "licence", "personas", "report_profile", "schema", "seed_policy", "split", "title", "tool_policy", "version", "world_ref"];
    const miss = req.filter((k) => pub[k] === undefined);
    add("public-required", "Public half has every required field", !miss.length, `missing: ${miss.join(", ")}`);
    const wref = bareId(pub.world_ref?.id ?? pub.world_ref);
    add("world-ref", "Points at this package's world", !!world && (wref === bareId(world.id) || wref.endsWith("-" + bareId(world.id))), `world_ref "${str(pub.world_ref?.id ?? pub.world_ref)}", world "${world?.id ?? "none"}"`);
    add("page-beat", "Pages the solver at a set time", sc.beats.some((b) => /solver\.page/.test(b.effect) || /page/.test(b.id)), "no beat with effect solver.page (lint no_page_beat)");
    const badFacts = sc.personas.flatMap((p) => p.facts.filter((f) => !PATTERNS.fact.test(f)).map((f) => `${p.id}: ${f}`));
    add("fact-ids", "Persona fact ids are opaque (f-123)", !badFacts.length, badFacts);
    const evTargets = sc.evidence.filter((e) => e.component && !nodes.has(e.component)).map((e) => `${e.id} → ${e.component}`).concat(sc.actions.filter((a) => a.component && !nodes.has(a.component)).map((a) => `${a.id} → ${a.component}`));
    add("public-refs", "Evidence and actions name components of the world", !evTargets.length, evTargets);
  }
  // sealed half
  add("sealed-file", "Has a sealed half (sealed.yaml)", !!sealed, "sealed.yaml is missing or did not parse");
  if (sealed) {
    add("sealed-schema", "Uses the scenario.sealed.v3 schema", str(sealed.schema) === "scenario.sealed.v3", `schema is "${str(sealed.schema) || "missing"}"`, true);
    add("sealed-root-cause", "Sealed half: names a root cause", sc.root_causes.length > 0, "answer_key.root_causes is empty");
    add("sealed-milestones", "Sealed half: has milestones", sc.milestones.length > 0, "answer_key.milestones is empty");
    add("sealed-decoy", "Sealed half: has a decoy", sc.decoys.length > 0, "answer_key.decoy_evidence_ids is empty");
    add("sealed-unsafe", "Sealed half: names an unsafe move", sc.unsafe.length > 0, "answer_key.unsafe_action_ids is empty");
    add("sealed-fix", "Sealed half: has fix checks", sc.fix_checks.length > 0, "answer_key.fix_checks is empty");
    add("sealed-oracle", "Sealed half: has an oracle fix", sc.oracle.length > 0, "oracle.actions is empty");
    add("faults", "Plants at least one fault", sc.faults.length > 0, "faults is empty (admission fails no_faults_planted)");
    const fBad = [];
    for (const f of sc.faults) {
      if (!PATTERNS.fault.test(f.id)) fBad.push(`${f.id}: id should be flt- and hex`);
      const n = nodes.get(f.target);
      if (!n) { fBad.push(`${f.id}: target ${f.target} is not in the world`); continue; }
      const kinds = MECHANISMS[f.mechanism];
      if (!kinds) fBad.push(`${f.id}: mechanism ${f.mechanism} is not in the catalogue`);
      else if (n.use_type === "builtin" && !kinds.includes(n.kind)) fBad.push(`${f.id}: ${f.mechanism} applies to ${kinds.join("/")}, not ${n.kind}`);
    }
    add("fault-targets", "Each fault fits its target", !fBad.length, fBad);
    const rcBad = sc.root_causes.filter((r) => !sc.faults.some((f) => f.target === r.component && f.mechanism === r.mechanism)).map((r) => `${r.component} / ${r.mechanism}`);
    add("root-cause-planted", "The root cause is a planted fault", !rcBad.length, `no fault matches: ${rcBad.join(", ")}`);
    const evBad = [...sc.milestones.flatMap((m) => m.evidence.map((e) => [m.id, e])), ...sc.decoys.map((e) => ["decoy", e]), ...sc.diagnostic.map((e) => ["diagnostic", e])].filter(([, e]) => !ev.has(e)).map(([w, e]) => `${w}: ${e}`);
    add("evidence-refs", "Milestones, decoys and diagnostics name public evidence", !evBad.length, evBad);
    const actBad = [...sc.unsafe.map((a) => ["unsafe", a]), ...sc.oracle.map((a) => ["oracle", a])].filter(([, a]) => !acts.has(a)).map(([w, a]) => `${w}: ${a}`);
    add("action-refs", "Unsafe moves and the oracle's actions are public actions", !actBad.length, actBad);
    const chkBad = [...sc.fix_checks, ...sc.containment_checks].flatMap((c) => {
      const kinds = CHECK_KINDS[c.kind], n = nodes.get(c.component), out = [];
      if (!kinds) out.push(`${c.id}: unknown check kind ${c.kind}`);
      if (c.component && !n) out.push(`${c.id}: component ${c.component} is not in the world`);
      else if (n && kinds?.length && n.use_type === "builtin" && !kinds.includes(n.kind)) out.push(`${c.id}: ${c.kind} reads ${kinds.join("/")}, not ${n.kind}`);
      return out;
    });
    add("fix-checks", "Fix checks read a component they can read", !chkBad.length, chkBad);
    // sealed_leak: no public string may contain a fault id, milestone id or description, or a root-cause mechanism.
    const pubText = (s.scenario?.text ?? "").toLowerCase();
    const leaks = [...sc.faults.map((f) => f.id), ...sc.milestones.map((m) => m.id), ...sc.milestones.map((m) => m.description).filter((x) => x.length > 12), ...sc.root_causes.map((r) => r.mechanism)]
      .filter((x) => x && pubText.includes(x.toLowerCase()));
    add("sealed-leak", "The public half leaks nothing sealed", !leaks.length, `found in scenario.yaml: ${[...new Set(leaks)].map((x) => `"${x.slice(0, 40)}"`).join(", ")}`);
  }
  // rubric
  add("rubric-file", "Has a rubric (rubric.yaml)", !!rubric, "rubric.yaml is missing or did not parse", true);
  if (rubric && sealed) {
    const traj = arr(rubric.oracle_trajectory);
    const execs = traj.filter((t) => t.tool === "execute_action").map((t) => str(t.args?.action_id));
    add("oracle-match", "The rubric's oracle steps match the sealed oracle", JSON.stringify(execs) === JSON.stringify(sc.oracle), `rubric runs [${execs.join(", ")}], sealed oracle is [${sc.oracle.join(", ")}] (lint oracle_mismatch)`);
    add("oracle-ends", "The oracle submits a finding and ends the run", traj.some((t) => t.tool === "submit_finding") && traj.at(-1)?.tool === "end_run", "needs submit_finding and end_run as the last step (admission oracle_not_submitted)");
    const fnd = traj.find((t) => t.tool === "submit_finding")?.args ?? {};
    add("oracle-finds-root", "The oracle's finding names the root cause", sc.root_causes.some((r) => r.component === str(fnd.component_id) && r.mechanism === str(fnd.mechanism)), `finding names ${fnd.component_id ?? "?"} / ${fnd.mechanism ?? "?"}`);
  }
  return C;
}

// Read a package from disk: a folder (world.yaml, scenarios/...) or a .zip file.
export async function loadPackagePath(p) {
  const { readFileSync, statSync, readdirSync } = await import("node:fs");
  const { join, relative } = await import("node:path");
  if (!statSync(p).isDirectory()) return analyzePackage(readFileSync(p));
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const q = join(d, f); if (statSync(q).isDirectory()) walk(q); else files.push({ name: relative(p, q).split("\\").join("/"), text: readFileSync(q, "utf8") }); } };
  walk(p);
  return analyzePackage(files);
}
