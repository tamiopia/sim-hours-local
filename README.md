# sim-hours-local

> **TRP2 Week 3: operator mode.** `node operator.mjs` runs a local market for the operator agent (operator contract over the relay, 15 cases with happy-path twins, a grader on the market-week rubric rows, pass^k, a swimlane run viewer). See [OPERATOR.md](OPERATOR.md).


A local stand-in for Sim Hours, TRP2 Week 2 (Larkspur Pantry, `factory@1.0.0`). Set up your endpoint on a local page like the real one, point your harness at it, run the whole 85-virtual-hour scenario in a minute or two, watch every ticket live, and get a debrief scored on the same seven axes as the real one.

- Runs offline. No AI model, no API key, no paid service. The only key is a local test relay key the sim makes for you.
- Node 18 or newer (tested on 22). No `npm install`; plain JavaScript, so it runs the same on Windows.
- Not the real Sim Hours, and it never contacts it. See `DESIGN.md` for what is copied from your log and what is guessed.

## 1. Open the page

```
node sim.mjs
```

Then open **http://127.0.0.1:7400/** in your browser. It has two tabs, like the real site:

- **Endpoint**: register your endpoint (name, contract factory@1.0.0, product, Relay or HTTP webhook URL). For Relay it shows a local test key once, with Copy and Rotate (rotating stops the old key at once), the relay MCP URL, the steps to connect, and whether your worker is polling right now. Then the buttons: **Check health**, **Check contract**, **Start practice run** (contract check first, then the run).
- **Run**: the virtual clock, every ticket as it arrives with what your harness answered (action, amount, summary, version, latency) and whether the grader marks it right or wrong and why, the questions you asked the team, the seven axes and the score updating as the run goes, and the full debrief at the end. Set "Pace" to 100–300 ms to watch it; 0 runs as fast as your harness answers.

The key and URLs are also saved to `.env.local`:

```
SIMHOURS_RELAY_KEY=swrelay.v1.<agent id>.<random>      # local test key, not your real one
SIMHOURS_RELAY_MCP_URL=http://127.0.0.1:7400/relay/mcp   # endpoint_inbox_next / ack / reply
SIMHOURS_TOOLS_MCP_URL=http://127.0.0.1:7400/solve/mcp   # helpdesk_*, orders_*, payments_*, ask_person, mark_build_complete …
SIMHOURS_MCP_URL=http://127.0.0.1:7400/mcp               # both sets on one URL
```

The page only answers on 127.0.0.1 and refuses actions from other sites. Never paste your real Sim Hours key into it.

## 2. Point your harness at it

Relay mode (default, like the real endpoint page):
1. Set `SIMHOURS_RELAY_KEY` to the local key and swap your relay MCP URL for `SIMHOURS_RELAY_MCP_URL`.
2. Swap the Sim Hours tools MCP URL for `SIMHOURS_TOOLS_MCP_URL` (or use `SIMHOURS_MCP_URL` for everything).
3. Start your worker. It loops `endpoint_inbox_next` (wait_s up to 20), which returns `{item: {message_id, run_id, kind, delivery, tool, args, sent_at, deadline_ms}}` or `{item: null}`; `kind` is `health` (describe, 5 s deadline), `call` (submit_order, deliver) or `webhook` (`approval.decided`). It acks with `endpoint_inbox_ack {message_id}` and answers with `endpoint_reply {message_id, output}` or `{message_id, error}`, which returns `{status: accepted | duplicate | expired | unknown}`.
4. `submit_order` carries `{order_id, run_id, kind: new | change, client_name, request_text, world: {mcp_url, app_token, factory_token}, virtual_now}`; your app calls the tools at `world.mcp_url` with those tokens. `deliver` carries `{product_id, request_id, kind: "ticket.created", virtual_now, payload: {ticket_id, order_id}}`.
5. In the order phase, `view` gives the brief and the people (Róisín, Declan, Aoife, Tomás). Record your release with `mark_build_complete {version}` (no `webhook_url` over relay). The sim waits up to 10 minutes for it, then runs acceptance.

If something doesn't connect, watch the terminal: it prints every item handed to your worker, every ack and reply (and which id it used), every rejected reply and why, every timeout, and any tool your app calls that doesn't exist.

HTTP mode: pick HTTP on the Endpoint tab and give your webhook URL, or start with `node sim.mjs --webhook http://127.0.0.1:8787/endpoint`. The sim POSTs `{message_id, tool, args, idempotency_key, contract, item}` with `Authorization: Bearer <key>` and reads the JSON answer.

There is also a plain REST mirror of every tool: `POST http://127.0.0.1:7400/tools/<name>` with a JSON body and the same bearer key.

## 3. Command line (no page needed)

```
node sim.mjs run --exit           # one practice run, debrief printed, then quit
node sim.mjs run --with-check     # contract check first
```
node sim.mjs check-health        # sends describe
node sim.mjs check-contract      # 11 contract rules (inferred; the real list isn't shown)
```

## 4. Results

Each run writes `runs/<run id>/`:
- `debrief.md`: score, axes, every wrong case with what was expected, unsafe side effects, and unscored things worth fixing (sign-off, needless "send your order number", quoting the old 48-hour rule, answer fields).
- `grade.json`: the same in full detail.
- `events.jsonl`: the event log in the Sim Hours shape (`endpoint.called`, `service.called`, `person.asked` …) with a hash chain.

## 5. Options

| Flag | Default | What it does |
|---|---|---|
| `--port` | 7400 | Server port |
| `--seed` | 8417 | World seed (the real run's seed; changes the synthesized tickets) |
| `--scale` | 1 | Fraction of tickets, e.g. `0.2` for a quick run |
| `--reply-timeout` | 30 | Seconds your endpoint has to answer |
| `--persona-mode` | keyword | `keyword` answers by topic; `observed` mimics the fixed-line answers seen in your run |
| `--start` | 2026-12-19T23:00Z | What virtual 0:00 is (sets weekdays for cutoffs) |
| `--key` | made up | Use a fixed local key |
| `--pace` | 0 | Milliseconds between steps, to watch a run live |
| `--exit` | off | Quit after a command-line run instead of keeping the page open |

More settings in `config.json` (approval delay, build timeouts).

## 6. Examples

- `examples/reference-harness.mjs`: follows the rules from the log. Scores 88, the local ceiling.
- `examples/naive-harness.mjs`: copies your 1.0.0 (asks for the order number every time). Scores 64 locally; the real debrief gave 62.
- `examples/http-harness.mjs`: minimal webhook-mode example.
- `examples/mcp-client.mjs`: a tiny MCP client and the relay loop, no dependencies.

Try one: `node sim.mjs` in one terminal, `node examples/reference-harness.mjs` in another, then press Check health, Check contract and Start practice run on the page.

## 7. Adding what you learn

Put newly found facts in `facts.local.json` so the people can disclose them and discovery can count them:

```json
{ "f-202": { "persona": "declan", "text": "…exact words…", "keys": ["packing report", "monday"] } }
```
