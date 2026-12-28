# Architecture

## Principles

1. **Numbers come from code.** The engine is deterministic and tested. There is no model in the loop.
2. **Rules are data.** Tax rules live in versioned JSON with sources and a verification status, so a new Year of Assessment is a data change plus golden tests.
3. **The browser is a useful private runtime.** No account is needed to try the product, and salary data never has to leave the user's device.

## Design: static web app

```mermaid
flowchart LR
  U[Browser] -->|loads once| S[Static HTML, CSS and JS]
  S --> E[TypeScript tax engine]
  R[Versioned rules JSON] --> E
  E --> P[Planner and report]
  P -->|local file| D[Standalone HTML report]
  P -->|local file| J[Saved inputs JSON]
```

The web app imports the same rules JSON as the Python reference engine. A golden fixture generated from Python (`scripts/make_golden.py`) covers 21 cases and runs in CI. This gives two runtimes, not two sets of tax assumptions.

Why a static first product:

| Need | Design response |
|---|---|
| A visitor wants a quick answer | No sign-in, account or API call. The page is usable as soon as it loads. |
| Salary figures are sensitive | The browser computes locally. No analytics, cookies or external calls are added by the app. |
| A user wants to keep or change a case | The report is standalone, and saved inputs can be imported back into the page. |
| A future service may need a different runtime | The JSON rules and golden fixtures are the contract; another runtime can be added without changing the rules. |

## Decisions

| Decision | Choice | Reason |
|---|---|---|
| Money type | Integer cents, `Decimal` in Python | Tax is computed to the cent. Floats give wrong cents. |
| Browser engine | TypeScript | Keeps the app static and private, with no runtime server. |
| Reference engine | Python 3.11 or later (CI runs 3.11 and 3.12), standard library | Readable by a finance reviewer. |
| Cross-runtime correctness | Rules JSON plus golden fixture in CI, including salaries that are not round numbers | Keeps browser and CLI outputs aligned. |
| Provisional rules | Allowed, flagged in the UI and report | A planner is most useful before IRAS publishes the new year. Hiding that would be worse. |
| Saved cases | Local files, not a cloud account | Users can keep control of their figures. |

## Security and privacy

- No credentials, analytics, cookies, third-party scripts or remote fonts in the web app.
- A Content-Security-Policy meta tag limits the page to its own files. The downloaded report carries a stricter one that allows no scripts at all.
- No user input leaves the browser.
- The downloaded report is a standalone document with no scripts.
- Imported input files are checked field by field before use. Unknown fields are ignored.
