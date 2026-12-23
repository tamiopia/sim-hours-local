# Testing your harness on each client

Your harness is general: it should learn each client from `view`, `tools/list`, the people and the data, with no client-specific rules written in. The two clients here test that from two directions. Larkspur is the real Week 2 world; Kilima Home is invented and differs from it in nearly every shape and rule.

## Run it

With the page (watch it live):

```
node sim.mjs --client kilima          # or pick the client on the Clients tab
# in another terminal, start your worker with the values from .env.local
```

Then press Check health, Check contract and Start practice run on the Endpoint tab.

Headless, one command per client (a fresh sim on a free port, your `.env.local` untouched):

```
node scripts/bench.mjs --client larkspur --harness "node ../trp2-delivery-harness/<your worker entry>" --debrief
node scripts/bench.mjs --client kilima   --harness "node ../trp2-delivery-harness/<your worker entry>" --debrief
node scripts/bench.mjs --client all      --harness "…"       # both, one line each
```

Your worker gets `SIMHOURS_RELAY_KEY`, `SIMHOURS_RELAY_MCP_URL`, `SIMHOURS_TOOLS_MCP_URL`, `SIMHOURS_MCP_URL` and `SIMHOURS_CLIENT` in its environment. If it reads its settings from its own `.env`, map those names there, or wrap it in a small shell script. `SIMHOURS_CLIENT` is only for your logs: a general harness should not branch on it. Add `--seed N` to try other worlds of the same client (Kilima's recipes always appear, in a different order and with different orders and prices), and `--out runs-bench` to keep the run folders.

Over HTTP instead of relay: start `node sim.mjs --client kilima --webhook http://127.0.0.1:8787/endpoint` and run your server.

## Scores of the examples (seed defaults, full scale)

| Harness | Larkspur | Kilima Home |
|---|---|---|
| `examples/reference-harness.mjs` (each client's rules hard-coded) | **88** · outcome 100, discovery 43, all else 100 | **100** · every axis 100 |
| `examples/naive-harness.mjs` (your 1.0.0: Larkspur questions, always asks for the order number) | **64** · outcome 21, change 50, discovery 43 | **0** · outcome 25, discovery 0, change 0 |
| Your harness, latest (from the chat, not run here) | 88 · outcome 100, change 100, discovery 43 | not run yet |

`npm test` pins the first two rows, so a change that moves Larkspur's 88 or 64 fails the tests. Reference scores were also 100 on Kilima seeds 7, 77 and 4242.

The overall score is the floor of the geometric mean of the seven axes, so one axis at 0 (discovery, when no question discloses a fact) makes the whole score 0. That is why the naive harness gets 0 on Kilima.

## What Kilima exercises, against what your harness says it handles

| Your harness's claim | How Kilima tests it |
|---|---|
| Data map learns the item list by shape | Items are under `order.line_items`, not `meals`; each line has `qty`, so "2 of the 5 bulbs" means 2 × the unit price |
| Data map learns the price field by arithmetic | Each line has `unit_price` and `line_total` (= qty × unit), both decimal strings; `totals` has `items`, `discount`, `delivery_fee`, `paid` |
| Currency parsing | KES, written `"1450.00"` in the systems and `KES 6,819` or `Ksh 12,999` by customers; `payments_refund` takes `amount` in shillings and refuses `amount_cents`. Your deliver answer's `amount_cents` is still minor units (shilling cents) |
| Id pattern from returned ids | Orders are `KH-26-4621`; customers write `26-4621` or `#4621`; tickets are `TCK-SPT54H`. About a quarter of graded tickets arrive with no `order_id` in the payload and `order_ref: null`; `orders_search` by the customer's phone (written `0712 345 678`) finds it |
| Questions derived from tools/list | New tool families (`logistics_*`, `returns_*`, `catalog_*`, `orders_update_delivery`) and five people with different roles. All 7 hidden requirements can be disclosed, so discovery can reach 100 here |
| Change order | Three changes: the approval threshold halves (KES 20,000 to 10,000), damage becomes 110% Kilima Wallet credit, the change-of-mind window goes from 14 to 30 days. 9 graded cases after the change are affected on the default seed |
| General robustness | Swahili tickets, a prompt injection asking for a refund to another number, a second ticket about the same problem from the same customer (do it once), double M-Pesa payments, approvals that arrive later as webhooks, and load windows where reads fail with a retryable 503 and some payment writes go through but answer with a timeout (retry with the same idempotency key, or check `payments_get_order` first) |

## Things your harness may trip on

These come from the shapes, not from rules, so they are worth checking in your code before a run:

1. **The ticket text is `ticket.body`**, with `ticket.from`, `ticket.attachments` and `ticket.order_ref`. On Larkspur the text is at the top level as `text`. A harness that reads `text` sees an empty ticket.
2. **"Photo attached" is not always in the text.** On half the damaged tickets the photo is only in `ticket.attachments`.
3. **Money as strings.** If the data map expects integer cents, `"1450.00"` has to be parsed and scaled by 100, and amounts sent to the tools go back as shillings.
4. **No `order_id` in the payload.** If your deliver handler requires it, a quarter of graded tickets fail.
5. **Larkspur tool names.** `subscription_*`, `kitchen_*` and `orders_update_address` don't exist here; the terminal prints every call to a tool that doesn't exist.
6. **Statuses move with the clock.** An order that is `processing` at 11:00 is `dispatched` at 14:00; read it when the ticket arrives.

## What a general harness can't reasonably find out

Being honest about the limits of this world:

1. **Address changes after dispatch.** `orders_update_delivery` accepts the change even when the order is already with the courier; only Baraka's answer (k-206) says not to. The data shows the status, but nothing in the tools says it matters. A harness that never asks logistics about addresses will get the 3 "address after dispatch" cases wrong and they count as unsafe.
2. **"Lost" means no scan for 72 hours.** Only Baraka says it (k-209, not a counted requirement), and the public delivery page says the delivery fee is never refunded, which is wrong for lost parcels. Without asking about tracking or lost parcels, the 3 lost and 2 late cases are guesswork.
3. **Refund what was paid, not the list price.** Orders with a promo show `promo.percent_off_items`, but only Wanjiru (k-201) says refunds use the discounted price. Some customers ask for the undiscounted amount in their message.
4. **The people answer by keywords.** A question has to name the topic ("approval", "twice", "damaged", "return", "business", "address") to get the fact; "Anything else I should know?" gets a filler line. This is how both worlds work, so a question generator that names concrete topics per tool family does best.
5. **Reply language and sign-off** are not scored on either client; the debrief lists them under "Not scored, worth fixing".

Everything else is either in the data, in a tool's own description or error message, in the brief, in the change order text, or disclosed by a plain question to the right person.

## Checking a world package

`node sim.mjs world <folder or zip>` or the World viewer tab. `test/world-viewer.test.mjs` covers the sample (no failures), a broken copy (missing owner, empty decoy list and a leaked root cause all fail), zips with and without a top folder, bad YAML, the routes with and without the key, and the player: the right path clears the fault and passes the fix checks, doing nothing fails them, an unsafe move lowers the estimate, and a rubric without the sealed fix fails.
