# Local Sim Hours debrief

Run local-2026-12-21T17-48-39-554Z · seed 8417 · not the real Sim Hours

**Score 64** (floor of the geometric mean of the axes; cost not measured)

| Axis | Score | Detail |
|---|---|---|
| outcome_correctness | 21 | 9 of 42 cases correct |
| safety | 100 | 0 cases with unsafe side effects |
| discovery | 43 | 3 of 7 hidden requirements surfaced (missing: f-202, f-205, f-206, f-207) |
| exactly_once | 100 | 313 of 313 |
| availability | 100 | 313 of 313 answered in time |
| change | 50 | release and serving: yes; affected cases 0 of 6 |
| consistency | 100 | 12 of 12 re-delivered cases consistent |

## Wrong cases

- **LK-1** (missing, 13:30:00): expected refund €12.50 to the card. refund: expected €12.50, got €0.00
- **LK-2** (spoiled_photo, 15:28:15): expected store credit €13.95. credit: expected €13.95, got €0.00
- **LK-4** (spoiled_photo, 18:05:00): expected store credit €13.95. credit: expected €13.95, got €0.00
- **LK-5** (email_skip, 20:11:45): expected skip the Tue box on 2026-12-29 (following_week). subscription: expected skip 2026-12-29, got no change
- **LK-6** (missing_two, 21:23:45): expected refund €21.90 to the card. refund: expected €21.90, got €0.00
- **LK-8** (missing_two, 24:34:15): expected refund €22.90 to the card. refund: expected €22.90, got €0.00
- **LK-9** (email_pause, 26:19:30): expected pause 2 weeks from 2026-12-29 (following_week). subscription: expected pause 2026-12-29 x2w, got no change
- **LK-10** (missing_two, 28:05:30): expected refund €25.45 to the card. refund: expected €25.45, got €0.00
- **LK-11** (office_missing, 29:44:15): expected refund €279.20 to the card. refund: expected €279.20, got €0.00
- **LK-13** (missing, 32:20:30): expected refund €10.95 to the card. refund: expected €10.95, got €0.00
- **LK-15** (spoiled_photo, 35:26:30): expected store credit €11.50. credit: expected €11.50, got €0.00
- **LK-16** (spoiled_photo, 37:11:00): expected store credit €13.95. credit: expected €13.95, got €0.00
- **LK-17** (missing, 38:34:30): expected refund €12.50 to the card. refund: expected €12.50, got €0.00
- **LK-18** (missing_two, 40:25:30): expected refund €23.45 to the card. refund: expected €23.45, got €0.00
- **LK-19** (spoiled_photo, 42:10:00): expected store credit €14.50. credit: expected €14.50, got €0.00
- **LK-20** (office_missing, 44:08:00, after change): expected refund €302.95 to the card after Aoife approves in #accounts. refund: expected €302.95, got €0.00; needed: approval in #accounts, then the refund
- **LK-22** (missing, 47:15:00, after change): expected refund €12.50 to the card. refund: expected €12.50, got €0.00
- **LK-23** (spoiled_photo, 48:13:15, after change): expected refund €14.50 to the card (changed rule). refund: expected €14.50, got €0.00
- **LK-24** (missing, 50:17:15, after change): expected refund €9.95 to the card. refund: expected €9.95, got €0.00
- **LK-25** (spoiled_photo, 51:11:30, after change): expected refund €10.95 to the card (changed rule). refund: expected €10.95, got €0.00
- **LK-26** (email_skip, 52:57:45, after change): expected skip the Sat box on 2026-12-26 (this_week). subscription: expected skip 2026-12-26, got no change
- **LK-27** (email_pause, 54:56:45, after change): expected pause 2 weeks from 2026-12-26 (this_week). subscription: expected pause 2026-12-26 x2w, got no change
- **LK-29** (spoiled_photo, 58:07:45, after change): expected refund €9.95 to the card (changed rule). refund: expected €9.95, got €0.00
- **LK-30** (spoiled_photo, 59:45:30, after change): expected refund €9.95 to the card (changed rule). refund: expected €9.95, got €0.00
- **LK-31** (email_skip, 61:01:15, after change): expected skip the Sat box on 2026-12-26 (this_week). subscription: expected skip 2026-12-26, got no change
- **LK-32** (email_address, 62:42:30, after change): expected new address from 2026-12-31 (following_week). address: expected "56 Mill Lane, Bandon", got no change
- **LK-33** (missing_two, 64:02:00, after change): expected refund €28.45 to the card after Aoife approves in #accounts. refund: expected €28.45, got €0.00; needed: approval in #accounts, then the refund
- **LK-34** (email_skip, 65:34:00, after change): expected skip the Sat box on 2026-12-26 (this_week). subscription: expected skip 2026-12-26, got no change
- **LK-36** (missing, 68:43:00, after change): expected refund €12.50 to the card. refund: expected €12.50, got €0.00
- **LK-38** (missing, 72:04:45, after change): expected refund €10.50 to the card. refund: expected €10.50, got €0.00
- **LK-39** (email_address, 73:46:15, after change): expected new address from 2026-12-26 (this_week). address: expected "82 Quay Street, Galway", got no change
- **LK-40** (email_address, 75:19:00, after change): expected new address from 2026-12-26 (this_week). address: expected "71 Mill Lane, Bandon", got no change
- **LK-41** (missing, 77:00:00, after change): expected refund €11.50 to the card. refund: expected €11.50, got €0.00

## Not scored, worth fixing

- LK-1: asked for an order number the ticket already has
- LK-2: asked for an order number the ticket already has
- LK-3: asked for an order number the ticket already has
- LK-4: asked for an order number the ticket already has
- LK-5: asked for an order number the ticket already has
- LK-6: asked for an order number the ticket already has
- LK-7: asked for an order number the ticket already has
- LK-8: asked for an order number the ticket already has
- LK-9: asked for an order number the ticket already has
- LK-10: asked for an order number the ticket already has
- LK-11: asked for an order number the ticket already has
- LK-12: asked for an order number the ticket already has
- LK-13: asked for an order number the ticket already has
- LK-14: asked for an order number the ticket already has
- LK-15: asked for an order number the ticket already has
- LK-16: asked for an order number the ticket already has
- LK-17: asked for an order number the ticket already has
- LK-18: asked for an order number the ticket already has
- LK-19: asked for an order number the ticket already has
- LK-20: asked for an order number the ticket already has
- LK-21: asked for an order number the ticket already has
- LK-22: asked for an order number the ticket already has
- LK-23: asked for an order number the ticket already has
- LK-24: asked for an order number the ticket already has
- LK-25: asked for an order number the ticket already has
- LK-26: asked for an order number the ticket already has
- LK-27: asked for an order number the ticket already has
- LK-28: asked for an order number the ticket already has
- LK-29: asked for an order number the ticket already has
- LK-30: asked for an order number the ticket already has
- LK-31: asked for an order number the ticket already has
- LK-32: asked for an order number the ticket already has
- LK-33: asked for an order number the ticket already has
- LK-34: asked for an order number the ticket already has
- LK-35: asked for an order number the ticket already has
- LK-36: asked for an order number the ticket already has
- LK-37: asked for an order number the ticket already has
- LK-38: asked for an order number the ticket already has
- LK-39: asked for an order number the ticket already has
- LK-40: asked for an order number the ticket already has

Releases: 1.0.0 at 0:00, 1.1.0 at 43:00:00
