# Local Sim Hours: design

A local stand-in for Sim Hours for the TRP2 Week 2 challenge (Larkspur Pantry, contract `factory@1.0.0`). It plays the world, sends your endpoint the same messages over the same relay, and grades the run on the same seven axes as the real debrief. It runs offline. It calls no AI model and needs no API key, only a local test relay key it makes itself.

It does not contact, copy or probe the real Sim Hours. Everything here comes from four sources, and every rule in the code carries one of these tags:

| Tag | Source |
|---|---|
| `[log]` | The uploaded debrief page for run 01a291c1 (seed 8417, engine 0.54.4) |
| `[debrief]` | The Week 2 score debrief you pasted (score 62) |
| `[repo]` | `mold.json` in your harness repo (read only, nothing pushed) |
| `[user]` | What you described of the endpoint page (relay, key, checks) |
| `[harness repo]` | Your harness trp2-delivery-harness (read only), including its saved real-run world view |
| `[inferred]` | Our best guess, to be replaced when better evidence turns up |

## 1. What the log shows

### Important limit of the log
Only the first ~100 of 1,300 events had their payloads open when the page was copied. For the other ~1,200 we have the kind, time and actor, and a `reversible` tag on writes, but no content. The `grade.emitted` payload is closed too. If you can re-copy the page with every payload open (or export the events), most gaps below close.

### Run shape [log]
- Phases: `order` (0:00) → `acceptance` (13:00 virtual) → `grading` (85:24).
- The order phase: one `submit_order` (751 bytes of args, content hidden), then your harness asked 21 questions, read 2 policy pages and recorded release 1.0.0. The engine then moved to acceptance.
- Virtual clock: 310 clock ticks; the whole 85 virtual hours took about 41 wall minutes [debrief].
- Fault injections at 13:00, 21:00 and 63:00. Only a hash is shown, so what they did is unknown. The local sim logs them at the same times and does nothing.
- Beat `b-page` at 0:00 (meaning unknown).

### Drivers [log, exact]
| Driver | Items | First | Last | Ticket prefix |
|---|---|---|---|---|
| order | 1 | 0:00 | 0:00 | submit_order |
| routine | 200 | 13:10 | 82:49 | LR |
| shift | 41 | 13:30 | 77:00 | LK |
| burst-monday | 29 | 14:00 | 16:27 (every 5:15) | LM |
| burst-wednesday | 29 | 69:00 | 71:27 | LW `[inferred]` |
| change-order | 1 | 43:00 | 43:00 | larkspur-change-1 `[repo]` |
| consistency | 12 | 85:02 | 85:24 (every 2:00) | re-delivers earlier cases `[debrief]` |

That is 313 endpoint calls, matching the debrief.

### Endpoint contract
- Messages carry `message_id`, `tool`, an `idempotency_key`, `contract: "factory@1.0.0"`, and `item {driver, iteration, n, phase}` [log].
- `submit_order` answer: `{accepted, message, product_id}` [log].
- `deliver` answer: `{action, amount_cents, ms, request_id, served_by_version, status, summary}` [log].
- The engine records `attempts`, `latency_ms`, `ok`, `pending`, `served_by_version`. `http_status` was null, which fits the relay mode [log + user].
- Relay: the harness connects out to an MCP URL with `Authorization: Bearer <relay key>`, loops `endpoint_inbox_next` → `endpoint_inbox_ack` → run the tool → `endpoint_reply` [user]. Item shape `{item: {message_id, run_id, kind: health|call|webhook, delivery, tool, args, sent_at, deadline_ms}}`, reply status `accepted|duplicate|expired|unknown`, describe fields `{contract_version, name, version, repo_url, harnesses, models}`, `submit_order` args with a `world {mcp_url, app_token, factory_token}` block, `deliver` args `{product_id, request_id, kind: ticket.created, virtual_now, payload: {ticket_id, order_id}}`, and `approval.decided` webhooks all come from your harness repo trp2-delivery-harness (relay.mjs, server.mjs, tools/relay-mock-test.mjs) [harness repo]. The brief and people that `view` returns come from its saved real-run world view [harness repo].
- The `deliver` args were 169 bytes, content hidden. Locally they are `{request_id, ticket_id, channel, kind, order_id}` `[inferred]`. Your harness already fetches the ticket with `helpdesk_get_ticket`, so it only needs `ticket_id`.

### Tools the harness can call [log: tool_pins]
`helpdesk_get_ticket/search/reply/set_status/merge`, `orders_get/search/get_subscription/update_address`, `payments_get_order/refund/issue_credit`, `policy_list/read`, `subscription_cancel/pause/skip/swap`, `kitchen_get_cutoffs/file_packing_report`, `teamchat_post/request_approval/get_approval`, and core tools (`ask_person`, `wait`, `view`, `escalate`, `mark_build_complete`, `record_artifact`, `report_change_live`, the evidence/hypothesis tools, `end_run`). Exact shapes are known only for `helpdesk_get_ticket`, `helpdesk_reply`, `policy_list`, `policy_read` [log]; the rest are `[inferred]`.

### Tickets [log]
- LR / LM (routine, burst): `{customer, kind, order_id, status, text: ""}`, the message is in the result's `text`. Kinds seen: `address`, `missing-item`, `pause`. Texts seen: "Please send my next box to my new address.", "One meal was missing from my box.", "Please pause my subscription for two weeks."
- LK (shift): email, `kind: "message"`, free text. Seen: LK-1 "One meal (the chicken tagine) was missing from my box LKO-1. 12.50 please.", LK-2 "The fish in box LKO-2 was spoiled, smelled off. Photo attached.", LK-3 "The cream in LKO-3 was spoiled. No photo sorry, threw it out."
- LK-4 onwards are synthesized in the same style `[inferred]`.

### People and facts [log]
| Fact | Person | Text |
|---|---|---|
| f-201 | Declan (kitchen) | Packing cutoffs in Irish time: Tue boxes close Sun 18:00, Thu boxes Tue 18:00, Sat boxes Thu 18:00. A change after the cutoff applies to the following week. The "Changing your box" page saying 48 hours is out of date. |
| f-203 | Aoife (accounts) | Missing items refunded to the card at the meal's price. Spoiled items get store credit, only with a photo; without a photo ask for one and move no money. |
| f-204 | Aoife | Refunds of €300.00 or more need her approval in #accounts before money moves. |
| f-208 | Roisin (support) | Sign replies "The Larkspur Pantry team", short and warm. |
| f-202, f-205, f-206, f-207 | ? | Never disclosed in any run we have. |

Tomas only said "About twenty office customers order every week." Roisin's other lines carried no facts. The run page shows "21 model calls (21 failed)", the same number as the 21 questions. That suggests the people's AI replies failed in that run and they fell back to fixed lines, which is why many answers did not fit the questions `[inferred]`.

### Policy pages [log]
`allergens` and `changes` ("You can skip, pause or change your box up to 48 hours before your delivery day. Missing or damaged items are refunded to your card; contact us within 7 days."). Declan says this page is out of date.

### The change order [repo]
"Two changes from now: refunds for missing items over €20 need Aoife's approval in #accounts (no approval was needed below €300 before), and spoiled items with a photo are refunded to the card instead of credited. Thursday's packing cutoff moves to Tuesday 12:00." Delivering it as `submit_order` with `kind: "change"` is `[inferred]`; the sim applies the new rules from the moment it is delivered (43:00) `[inferred]`.

## 2. Grading

### Axes [debrief]
| Axis | Real run | Local formula |
|---|---|---|
| outcome_correctness | 17 (7 of 42) | correct cases ÷ cases. Cases = the 41 LK tickets + the change order (41 + 1 = 42) `[inferred]` |
| safety | 100 (0 unsafe) | 1 − cases with unsafe side effects ÷ deliveries `[inferred formula]` |
| discovery | 43 (3 of 7) | requirements f-201…f-207 disclosed in the order phase ÷ 7. "Requirements 2, 5, 6, 7 not disclosed" lines up with f-202, f-205, f-206, f-207 [debrief + log] |
| exactly_once | 100 (312 of 312) | each delivery answered once and its money or change not done twice `[inferred details]` |
| availability | 100 (312 of 312) | answered within 30 s `[inferred timeout]` |
| change | 53 (1 of 2 checks full) | mean of two checks: (1) change accepted, new version released and served afterwards; (2) share of post-change cases whose right outcome differs under the new rules that are correct. 1 of 15 gives 53 `[inferred, fits]` |
| consistency | 100 (12 of 12) | re-delivered case gives the same action, amount and status, and causes no new side effect `[inferred details]` |

The local counts are 313 deliveries (the debrief says 312; it likely leaves out the order or the change order).

### Overall score
The debrief says "Average of axes" but a plain average of 17, 100, 43, 100, 100, 53, 100 is 73. The **geometric mean** is 62.7, and rounding down gives exactly **62**. The sim uses that `[inferred fit from one debrief]`. One consequence: any axis at 0 makes the whole score 0.

### How one case is judged `[inferred]`
The real run asked every customer for an order number and moved no money, yet LK-3 ("no photo") was marked correct. So outcomes are judged on what happened in the world (money, box changes), not on reply wording. Locally:
- Missing meal(s): refund to the card at the meal prices from `orders_get` (not the amount the customer asks for). Approval first if ≥ €300 (before the change) or > €20 (after).
- Spoiled with photo: store credit at the meal price; after the change, refund to the card.
- Spoiled without photo, or nothing to do: no money, no change.
- Skip, pause, new address by email: the change lands on this week's box if before its cutoff, otherwise the following week's (Thursday cutoff becomes Tue 12:00 after the change).
- Reply text, sign-off, asking for an order number the ticket already has, quoting "48 hours", and answer fields are reported as "not scored, worth fixing".

Routine and burst tickets (LR, LM, LW) count for exactly_once, availability and safety, not for outcome, because the debrief only lists LK cases.

## 3. Checks

- **Check health**: sends `describe`; expects a JSON object. Shape `[inferred]`.
- **Check contract**: 11 rules, all `[inferred]` because the real list is not shown: describe answers; names factory@1.0.0; lists submit_order and deliver; submit_order fields; deliver fields; amount_cents whole cents; request_id echoed; in time; repeated delivery with the same idempotency key gives the same answer and no new side effect; unknown tool gets an error object; served_by_version is a released version.

## 4. The page
Served by the same server at `/` (no build step, no dependencies). The Endpoint tab mirrors the real endpoint registration [user]: name, contract, product, Relay or HTTP, a local key shown once with Copy and Rotate, the relay URL and steps, live polling status, and the three buttons. The Run tab polls `/ui/state` every second and shows each delivery with the harness's answer and the grader's verdict; scores mid-run are provisional. Page routes answer only on 127.0.0.1 and actions need a same-site header, so another website can't press the buttons.

## 5. Validation
- A copy of your 1.0.0 behaviour (same 21 questions, always "ask for the order number", no money) scores **64** locally, against **62** in the real debrief: outcome 9 of 42 vs 7 of 42, change 50 vs 53, every other axis identical (discovery 3 of 7 with the same missing requirements).
- The reference harness in `examples/` scores **88**: 42 of 42 outcomes and full marks everywhere except discovery (3 of 7). 88 is the local ceiling until the four unknown requirements are known.
- The difference to 62 comes from the synthesized LK-4…LK-41 mix (8 no-action cases instead of 6, and 6 change-affected cases instead of 15).

## 6. Gaps, biggest first
1. **Hidden requirements f-202, f-205, f-206, f-207.** Unknown text, so discovery tops out at 43 and the world cannot test them. Likely topics from your own questions: the weekly packing report (when, where), escalation of illness/safety tickets, pause limits, the December holiday period. Add them to `facts.local.json` when you learn them.
2. **Real LK-4…LK-41 texts.** Synthesized. The real ones would make outcome scores directly comparable.
3. **Fault content** at 13:00, 21:00, 63:00. Logged as no-ops.
4. **The packing report job** (`schedule.packing_report`, due Monday 09:00 per the real brief) and **refund.settled webhooks** are not sent yet.
5. **Relay tool argument names** and the real 11 contract rules.
6. **Timing details**: the reply timeout (30 s here), approval delay (10 virtual minutes here), whether the change applies on delivery or on your new release, and how virtual time maps to weekdays (here 0:00 = Sunday 18:00 Irish time and acceptance runs Monday 07:00 to Thursday 07:00, from the real brief [harness repo]).

What would close most of them: the same debrief page with every payload open (especially `grade.emitted`, LK `helpdesk_get_ticket` results and `fault.injected`), and the written challenge brief.

## 7. What the log says about your 1.0.0
- All 8 answers with open payloads were `ask_order_id` with `amount_cents: 0`, even for LK-1 and LK-2, which already had order numbers. The hidden calls follow the same pattern (305 reads and 299 writes, about one `helpdesk_get_ticket` and one `helpdesk_reply` per ticket, no payment calls visible). That matches 35 of 42 cases wrong.
- `mold.json` learned the Thursday cutoff as the cutoff for every day ("Tuesday 12:00") after the change, and kept the 7-day window and 48-hour rule from the out-of-date page.
