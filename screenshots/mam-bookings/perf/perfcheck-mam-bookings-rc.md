# perfcheck mam-bookings-rc

Site: http://127.0.0.1:8787/ · 3 runs, median · Slow 4G + 4x CPU · QA user · baseline: 20261101-early-fetch (live, main 859fe94; phone today warm, phone home sw, aTablet today sw from 2026-11-02 recheck) (2026-11-02)

| page | real content (ms) | baseline | change | first paint | skeleton | JS bytes | requests | result |
|---|---|---|---|---|---|---|---|---|
| phone today cold | 2610 | 3465 | -25% | 964 | 191 | 319077 | 22 | FAIL (a) phone cold 2610 ms > 2500 |
| phone today warm | 662 | 722 | -8% | 232 | 197 | 0 | 22 | ok |
| phone today sw | 763 | 827 | -8% | 260 | 209 | 0 | 22 | ok |
| phone home cold | 2351 | 3283 | -28% | 964 | 193 | 319077 | 22 | ok |
| phone home warm | 565 | 613 | -8% | 236 | 196 | 0 | 22 | ok |
| phone home sw | 612 | 697 | -12% | 284 | 207 | 0 | 22 | ok |
| ipad today cold | 2890 | 3664 | -21% | 1016 | 195 | 319077 | 22 | ok |
| ipad today warm | 802 | 794 | +1% | 240 | 196 | 0 | 22 | ok |
| ipad today sw | 851 | 867 | -2% | 268 | 203 | 0 | 22 | ok |
| ipad home cold | 2563 | 3371 | -24% | 1016 | 196 | 319077 | 22 | ok |
| ipad home warm | 837 | 772 | +8% | 272 | 214 | 0 | 22 | ok |
| ipad home sw | 873 | 805 | +8% | 276 | 222 | 0 | 22 | ok |

Thresholds: (a) phone cold real content <= 2500 ms; (b) warm/cached reopen <= 1000 ms; (c) no page 20%+ (and 80+ ms) slower than baseline.

**RESULT: FLAGGED (1)**

- phone today cold: FAIL (a) phone cold 2610 ms > 2500
