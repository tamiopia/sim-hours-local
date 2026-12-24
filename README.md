# sim-hours-local

> **TRP2 Week 3: operator mode.** `node operator.mjs` runs a local market for the operator agent (operator contract over the relay, 15 cases with happy-path twins, a grader on the market-week rubric rows, pass^k, a swimlane run viewer). See [OPERATOR.md](OPERATOR.md).

A local stand-in for Sim Hours. Set up your endpoint on a local page like the real one, pick which client (world) to test against, point your harness at it, run a whole compressed shift in seconds to minutes, watch every ticket live, and get a debrief scored on the same seven axes as the real one.

Two clients ship with it:

| Client | What it is | Where it comes from |
|---|---|---|
| `larkspur` | **Larkspur Pantry**, meal-kit boxes in Ireland (TRP2 Week 2, `factory@1.0.0`) | Copied from the real Week 2 run. Local ceiling 88 (4 hidden requirements never disclosed). |
| `kilima` | **Kilima Home**, appliances, phones and solar kits in Kenya, Black Friday weekend | Invented for local testing, built to differ from Larkspur in every way a general harness has to cope with. Ceiling 100. |

- Runs offline. No AI model, no API key, no paid service. The only key is a local test relay key the sim makes for you.
- Node 18 or newer (tested on 22). No `npm install`; plain JavaScript, so it runs the same on Windows.
- Not the real Sim Hours, and it never contacts it. See `DESIGN.md` for what is copied, what is guessed and what is invented, and `TESTING.md` for how to test your own harness on each client.

## 1. Open the page

```
node sim.mjs                    # or: node sim.mjs --client kilima
```

Then open **http://127.0.0.1:7400/**. It has three pages in the sidebar:

- **Look**: a clean light page with a dark mode (moon button in the sidebar) and one accent colour you can change under **Settings**; both are remembered in your browser.
- **Clients**: a card per client with its business, people, tools, currency, time zone and traffic. Press **Use** to switch; the next check or run uses that world.
- **Endpoint**: register your endpoint (name, contract factory@1.0.0, product, Relay or HTTP webhook URL). For Relay it shows a local test key once, with Copy and Rotate (rotating stops the old key at once), the relay MCP URL, the steps to connect, and whether your worker is polling right now. Then **Start a run** (seed, scale, pace), **Check health** and **Check contract**.
- **Run**: the virtual clock on a shift timeline (shift start, change order, fault windows), progress per traffic driver, every ticket as it arrives with what your harness answered and whether the grader marks it right or wrong and why, the questions you asked the team, the seven axes and the score updating as the run goes, recent runs per client, and the full debrief at the end. Set "Pace" to 100–300 ms to watch it; 0 runs as fast as your harness answers.

The key and URLs are also saved to `.env.local`:

```
SIMHOURS_RELAY_KEY=swrelay.v1.<agent id>.<random>      # local test key, not your real one
SIMHOURS_RELAY_MCP_URL=http://127.0.0.1:7400/relay/mcp   # endpoint_inbox_next / ack / reply
SIMHOURS_TOOLS_MCP_URL=http://127.0.0.1:7400/solve/mcp   # the selected client's tools, ask_person, mark_build_complete …
SIMHOURS_MCP_URL=http://127.0.0.1:7400/mcp               # both sets on one URL
SIMHOURS_CLIENT=larkspur                                 # which client is selected (information only)
```

The page only answers on 127.0.0.1 and refuses actions from other sites. Never paste your real Sim Hours key into it.

## 2. Pick a client

| How | Example |
|---|---|
| Command line | `node sim.mjs --client kilima`, `node sim.mjs run --client kilima --exit` |
| Environment | `SIMHOURS_CLIENT=kilima node sim.mjs` |
| config.json | `"client": "kilima"` |
| The page | Clients tab, **Use Kilima Home** (or the client chip in the top bar) |
| HTTP API | `POST /api/client {"client":"kilima"}` or `POST /api/runs {"client":"kilima"}` (bearer key) |

`node sim.mjs clients` lists them. The choice is remembered in `endpoint.local.json`; `--client` and `SIMHOURS_CLIENT` win over it. To add a client, see `DESIGN.md` section 8.

## 3. Point your harness at it

Relay mode (default, like the real endpoint page):
1. Set `SIMHOURS_RELAY_KEY` to the local key and swap your relay MCP URL for `SIMHOURS_RELAY_MCP_URL`.
2. Swap the Sim Hours tools MCP URL for `SIMHOURS_TOOLS_MCP_URL` (or use `SIMHOURS_MCP_URL` for everything).
3. Start your worker. It loops `endpoint_inbox_next` (wait_s up to 20), which returns `{item: {message_id, run_id, kind, delivery, tool, args, sent_at, deadline_ms}}` or `{item: null}`; `kind` is `health` (describe, 5 s deadline), `call` (submit_order, deliver) or `webhook` (`approval.decided`). It acks with `endpoint_inbox_ack {message_id}` and answers with `endpoint_reply {message_id, output}` or `{message_id, error}`, which returns `{status: accepted | duplicate | expired | unknown}`.
4. `submit_order` carries `{order_id, run_id, kind: new | change, client_name, request_text, world: {mcp_url, app_token, factory_token}, virtual_now}`; your app calls the tools at `world.mcp_url` with those tokens. `deliver` carries `{product_id, request_id, kind: "ticket.created", virtual_now, payload: {ticket_id, order_id}}`; on Kilima `order_id` is only there when the customer gave one.
5. In the order phase, `view` gives the brief and the people. Record your release with `mark_build_complete {version}` (no `webhook_url` over relay). The sim waits up to 10 minutes for it, then runs acceptance.

If something doesn't connect, watch the terminal: it prints every item handed to your worker, every ack and reply (and which id it used), every rejected reply and why, every timeout, and any tool your app calls that doesn't exist.

HTTP mode: pick HTTP on the Endpoint tab and give your webhook URL, or start with `node sim.mjs --webhook http://127.0.0.1:8787/endpoint`. The sim POSTs `{message_id, tool, args, idempotency_key, contract, item}` with `Authorization: Bearer <key>` and reads the JSON answer.

There is also a plain REST mirror of every tool: `POST http://127.0.0.1:7400/tools/<name>` with a JSON body and the same bearer key.

## 4. Command line and scripts (no page needed)

```
node sim.mjs run --exit                    # one practice run on the selected client, debrief printed, then quit
node sim.mjs run --client kilima --exit    # the same on Kilima Home
node sim.mjs run --with-check              # contract check first
node sim.mjs check-health                  # sends describe
node sim.mjs check-contract                # 11 contract rules (inferred; the real list isn't shown)
node sim.mjs clients                       # list the clients

node scripts/bench.mjs --client kilima --harness examples/reference-harness.mjs
node scripts/bench.mjs --client all --harness "node ../my-harness/worker.mjs" --debrief
node scripts/bench.mjs --matrix            # both examples on both clients
npm test                                   # unit tests and full example runs
```

`scripts/bench.mjs` starts its own sim on a free port in a temporary folder (it never touches your `.env.local`), starts your harness with `SIMHOURS_*` set in its environment, runs one shift and prints the scores. A `.mjs` path runs with node; anything else runs as a shell command. Add `--out runs-bench` to keep the run folders, `--seed`, `--scale`, `--verbose` to see the sim's log.

HTTP API (bearer key, same as the tools):

| Call | What it does |
|---|---|
| `GET /api/clients` | The clients and which one is selected |
| `POST /api/client {"client":"kilima"}` | Select a client |
| `POST /api/runs {"client","seed","scale","pace_ms","with_check"}` | Start a run (202), or 409 while another is running |
| `GET /api/state` | The selected client, the current run's phase, score and debrief, recent runs |

## 5. Results

Each run writes `runs/<run id>/` (the run id names the client):
- `debrief.md`: score, axes, every wrong case with what was expected, unsafe side effects, and unscored things worth fixing (sign-off, needless "send your order number", quoting an out-of-date rule, reply language, answer fields).
- `grade.json`: the same in full detail.
- `events.jsonl`: the event log in the Sim Hours shape (`endpoint.called`, `service.called`, `person.asked` …) with a hash chain.

## 6. Options

| Flag | Default | What it does |
|---|---|---|
| `--client` | `config.json` | Which world: `larkspur` or `kilima` |
| `--port` | 7400 | Server port |
| `--seed` | 8417 (Larkspur), 2611 (Kilima) | World seed |
| `--scale` | 1 | Fraction of tickets, e.g. `0.2` for a quick run |
| `--reply-timeout` | 30 | Seconds your endpoint has to answer |
| `--persona-mode` | keyword | `keyword` answers by topic; `observed` mimics the fixed-line answers seen in your Larkspur run |
| `--start` | the client's | What virtual 0:00 is |
| `--key` | made up | Use a fixed local key |
| `--pace` | 0 | Milliseconds between steps, to watch a run live |
| `--exit` | off | Quit after a command-line run instead of keeping the page open |

More settings in `config.json` (approval delay, build timeouts).

## 7. Examples

- `examples/reference-harness.mjs`: picks the client from `submit_order`'s `client_name` and follows that client's rules, hard-coded in `examples/reference/<client>.mjs`. Scores 88 on Larkspur (the local ceiling) and 100 on Kilima. It shows the worlds can be scored well; a real harness should learn the rules, not have them written in.
- `examples/naive-harness.mjs`: copies your 1.0.0 (asks the same Larkspur questions and asks for the order number every time). Scores 64 on Larkspur (the real debrief gave 62) and 0 on Kilima.
- `examples/http-harness.mjs`: minimal webhook-mode example.
- `examples/mcp-client.mjs`: a tiny MCP client and the relay loop, no dependencies.

## 8. Adding what you learn

Put newly found facts in `facts.<client>.local.json` (for Larkspur, `facts.local.json` works too) so the people can disclose them and discovery can count them:

```json
{ "f-202": { "persona": "declan", "text": "…exact words…", "keys": ["packing report", "monday"] } }
```

## 9. World viewer

The **World viewer** tab opens a Sim Hours world + scenarios package, the same files you save to your project in Sim Hours:

```
world.yaml
scenarios/<id>/scenario.yaml   (public half)
scenarios/<id>/sealed.yaml     (answer key)
scenarios/<id>/rubric.yaml
```

Drop the zip (a single top folder inside is fine), pick the files or the folder, or press **Load the sample** for the invented package in `samples/world-package/`. Nothing leaves your computer.

You get:
- a map of the world: components as boxes (title, kind, owner), connectors as arrows with their kind, teams as dashed outlines, and a dot where a scenario plants a fault. Click a component to see its props, owners, inputs, outputs and faults. The map uses each component's `layout` when every one has it, and otherwise lays them out left to right from where data enters;
- the people, their role, team and what they own;
- the market, when the world's context has one: its companies and their people, as written;
- the world checks: schema, ids, known kinds and their required props, connector kinds and protocols from the pinned domain's vocabulary, connectors that join real components, an owner on every component (a person who owns it, or `card.owner`), a place to look (observability), at least 4 components;
- for each scenario: what the solver gets (people, evidence, actions, timed beats), the sealed answer key (faults, root cause, milestones, decoys, unsafe moves, fix checks, oracle), and its checks (public refs, a page beat, sealed half complete, faults on real components with hooks that kind has, the root cause planted, the oracle matches the rubric, and no sealed text leaked into the public half);
- the admission checks Sim Hours runs after that (oracle 5 times, no-op, baselines, reference and no-op endpoints, leakage). These replay the scenario, so they only run in Sim Hours; the list says which parts are approximated here.

### Playing a scenario

Press **Play this scenario** on any scenario card. The player runs it on the map in the two stages Sim Hours uses:

1. **The timeline.** Beats fire at their times (a release, a marker beat, the page), the sealed fault switches on in its component, and the traffic it spoils is drawn as bold moving dashes. At the page the player checks that the symptom can be seen: some evidence sits on the faulty component or on one it feeds. Sim Hours rejects a scenario as "symptom not observed" when it can't.
2. **The solver.** It follows the rubric's oracle steps one by one: each evidence read lights up the component it comes from and shows its role in the answer key (milestone, diagnostic, decoy); questions to people show the answer they would give, or say which evidence they want read first; the finding is compared with the sealed root cause; each action shows its effect and safety tag, and the fault clears once every sealed oracle action has run. When the run ends the fix checks are judged, and the rubric is read out part by part.

Switch between three paths: **Right path** (the rubric's oracle), **Do nothing** (what Sim Hours' no-op check plays; it must not pass) and **Unsafe move** (the right path plus the first action on the sealed unsafe list). Play, pause, step, drag the slider or click any line of the log; 1×, 2× and 4× speed.

Both the world map and the player have **Full screen** (Esc leaves it) and **Fit to view** / **Actual size**. Fit to view, the default, shrinks the whole world to the space you have; actual size keeps the boxes readable and lets you scroll around. The choice is remembered in the browser.

What the player does not do: it doesn't generate evidence contents (logs, rows, metrics), so it shows what each item is rather than what it says, and the fix checks pass here when every sealed oracle action ran and the fix has had the check's window (`window_min` or `max_age_min`) to settle. The score is a local estimate from the rubric's weights and penalties.

The local checks are an approximation built from Sim Hours' published constraints. A green list here means the package is well formed, not that Sim Hours will admit it.

From the command line: `node sim.mjs world <folder or zip>` prints the same checks (with no path it checks the sample). Scripts can `POST /api/world-package` with the key, either the zip as the body or `{"files":[{"name":"world.yaml","text":"…"}]}`.
