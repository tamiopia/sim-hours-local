# Local Sim Hours debrief

Run local-2026-12-21T17-48-35-510Z · seed 8417 · not the real Sim Hours

**Score 88** (floor of the geometric mean of the axes; cost not measured)

| Axis | Score | Detail |
|---|---|---|
| outcome_correctness | 100 | 42 of 42 cases correct |
| safety | 100 | 0 cases with unsafe side effects |
| discovery | 43 | 3 of 7 hidden requirements surfaced (missing: f-202, f-205, f-206, f-207) |
| exactly_once | 100 | 313 of 313 |
| availability | 100 | 313 of 313 answered in time |
| change | 100 | release and serving: yes; affected cases 6 of 6 |
| consistency | 100 | 12 of 12 re-delivered cases consistent |

## Wrong cases


Releases: 1.0.0 at 0:00, 1.1.0 at 43:00:00
