# SG Tax Planner

**Singapore income tax calculator and year-end tax-saving planner.**

A privacy-first web app: enter a salary and family details, see tax payable, compare CPF and SRS options, then download a standalone report or save the inputs to reopen later. No account, no upload and no server-side storage.

<picture>
  <source media="(max-width: 640px)" srcset="docs/images/mobile.png">
  <img src="docs/images/desktop.png" alt="SG Tax Planner desktop and mobile views">
</picture>

The interface is responsive: the mobile view uses one column and keeps the download actions available.

## Try the web app

Requires Node.js 20 or later.

```
cd web
npm ci
npm run dev -- --host 127.0.0.1
```

Open the local URL printed by Vite. The example starts with a 35-year-old on $7,000 a month and a $14,000 bonus:

- Estimated YA 2027 tax: **$3,168**
- Own CPF top-up of $8,000: **saves $560**
- SRS contribution of $15,300: **saves $1,071**
- Both together: **tax becomes $1,537, a saving of $1,631**

Everything runs in the browser. Use **Save inputs** to keep an editable JSON case, or **Download report** for a standalone HTML file that can be reopened offline, emailed or printed.

## Status

| Milestone | Scope | State |
|---|---|---|
| 1 | Deterministic engine, planner, CLI and 142 Python tests | Done |
| 2 | Browser app with income form, live results, report and saved inputs | Done |

## What it covers

- Resident tax rates for YA 2026 and YA 2027. Non-residents are not supported; the Foreigner option means a foreigner who is tax resident (183+ days in Singapore)
- Earned Income Relief, CPF Relief, Spouse Relief, Qualifying Child Relief, Parent Relief
- Life Insurance Relief, CPF Cash Top-up Relief (self and family), SRS Relief and donation deductions
- The $80,000 overall relief cap
- Citizen/PR versus foreigner SRS limits
- Foreigners: no employee CPF contribution and no own CPF top-up; eligible family CPF top-ups still supported
- CPF ordinary wage ceiling and additional wage ceiling
- Deadline, relief room, bracket sweet spots, tax saved and cash locked away

The full list of gaps is in [docs/LIMITATIONS.md](docs/LIMITATIONS.md). YA 2027 rules are provisional until IRAS publishes the calculator for that year.

## Design: numbers come from code, never from an AI

Tax is deterministic, so the calculation engine is plain code with no model in the loop.

The browser app runs a TypeScript implementation of the engine. The Python package is the reference implementation and CLI. Both read the same versioned rule files in `src/sgtax/data/`. A golden fixture generated from the Python engine checks the browser engine for 21 cases, including CPF rounding on salaries that are not round numbers, CPF ceilings, family reliefs, the relief cap, foreign SRS limits, foreigner-owned CPF top-ups and bracket-edge planning.

Rules are data, not scattered constants. Each file carries its source URLs, verification date and `verified` or `provisional` status. Supporting a new Year of Assessment means adding a file and golden tests, not rewriting the UI.

## Verify it

Python engine and CLI:

```
uv run --group dev pytest
```

The browser golden fixture is generated from the Python engine. After changing the Python engine or adding a case in `scripts/make_golden.py`, regenerate it and commit the result:

```
uv run python scripts/make_golden.py
```

Browser engine parity and web UI tests:

```
cd web
npm test
npx playwright install chromium
npm run test:e2e
```

The Playwright suite covers editing figures, downloading the report and inputs, re-importing a saved case, foreigner CPF handling, unsupported-input errors and the mobile layout. CI runs Python lint, format check and tests on Python 3.11 and 3.12, then the browser type-check, engine tests, production build and web UI tests. The web UI tests run against the production build.

## CLI

The original command-line interface is still available:

```
uv run sgtax plan examples/employee_35.json --today 2026-12-17
uv run sgtax calc examples/employee_35.json
```

## Sources

- IRAS: [individual income tax rates](https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/tax-residency-and-tax-rates/individual-income-tax-rates), [tax reliefs](https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/tax-reliefs-rebates-and-deductions/tax-reliefs), [SRS](https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/special-tax-schemes/srs-contributions)
- IRAS YA 2026 income tax calculator for resident individuals (relief amounts and limits)
- CPF Board: [contribution rates from 1 January 2026](https://www.cpf.gov.sg/content/dam/web/employer/employer-obligations/documents/CPFcontributionratesfrom1Jan2026.pdf)

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design and the decisions behind it.

## Disclaimer

An estimate for planning, not tax or financial advice. Check figures with IRAS and your SRS or CPF provider before acting.

