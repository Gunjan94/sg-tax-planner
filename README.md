# sg-tax-planner

Singapore personal income tax calculator and year-end tax-saving planner.

A deterministic tax engine with no dependencies, tested against IRAS figures. An AI explanation layer and a serverless AWS wrapper are being added on top, one milestone at a time.

## Why this exists

Employees in Singapore can still lower their tax bill before 31 December by topping up CPF or contributing to SRS. Whether that is worth it depends on the marginal tax bracket, the $80,000 relief cap, and how much cash gets locked away. Generic calculators show a tax figure, not that trade-off.

This project answers the planning question: **how much can I still save before the deadline, which action saves it, and what does it cost me in locked cash?**

## Design choice: the numbers never come from an LLM

Tax maths is deterministic, so the engine is plain Python with `Decimal` money and no model in the loop. When the AI layer arrives (Milestone 3), it explains engine output in plain English and is never allowed to produce a figure. The explainer is checked against the engine's numbers before a reply is returned.

```
profile JSON ──► calculate() ──► Result ──► plan() ──► options, combined plan, sweet spots
                      ▲
                      └── src/sgtax/data/ya2027.json   (rates, reliefs, caps, sources, status)
```

Rules are data. Adding a Year of Assessment means adding one JSON file with its sources and a status of `verified` or `provisional`. Provisional years put a warning on every result.

## Status

| Milestone | Scope | State |
|---|---|---|
| 1 | Engine, planner, CLI, tests, CI | Done |
| 2 | HTTP API on Lambda, CDK stack, Cognito | Planned |
| 3 | Bedrock explainer with Guardrails and a number-check | Planned |
| 4 | Web UI, saved scenarios, demo recording | Planned |
| 5 | Evaluation suite and cost report from a real deployment | Planned |

Nothing is deployed yet. Milestones 2 to 5 are not claimed until they exist in this repo.

## Try it

Requires [uv](https://docs.astral.sh/uv/).

```
git clone git@github.com:Gunjan94/sg-tax-planner.git
cd sg-tax-planner
uv run sgtax plan examples/employee_35.json --today 2026-12-17
```

The example is a 35-year-old on $7,000 a month with a $14,000 bonus, planning for YA 2027:

| | Tax | Saved |
|---|---|---|
| Current tax | $3,168 | |
| Top up own CPF by $8,000 | $2,608 | $560 |
| Contribute $15,300 to SRS | $2,097 | $1,071 |
| Both | $1,537 | $1,631 |

Both together lock away $23,300 to save $1,631, so $21,669 of cash is tied up in retirement accounts. The planner reports that figure next to the saving.

Other commands: `sgtax calc <profile.json>` returns the full computation with every relief itemised. Use `-` to read a profile from stdin.

## What is modelled

- Resident tax rates, YA 2026 and YA 2027
- Earned Income Relief, CPF Relief (computed from salary and age), Spouse Relief, Qualifying Child Relief, Parent Relief
- Life Insurance Relief, CPF Cash Top-up Relief (self and family), SRS Relief, donation deductions
- The $80,000 overall relief cap
- Citizen or PR versus foreigner SRS limits

Not modelled yet is listed in [docs/LIMITATIONS.md](docs/LIMITATIONS.md). Read it before relying on any figure.

## How it is tested

```
uv run --group dev pytest
```

- Gross tax is checked at every bracket edge against the cumulative column of the IRAS rate table.
- The IRAS worked example for the relief cap is a test case.
- Planner savings are cross-checked by re-running the calculator on the modified profile, so a recommendation and the calculator cannot disagree.
- Profile examples in the tests have the arithmetic written out in comments.

## Sources

- IRAS: [individual income tax rates](https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/tax-residency-and-tax-rates/individual-income-tax-rates), [tax reliefs](https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/tax-reliefs-rebates-and-deductions/tax-reliefs), [SRS](https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/special-tax-schemes/srs-contributions)
- IRAS YA 2026 income tax calculator for resident individuals (relief amounts and limits)
- CPF Board: [contribution rates from 1 January 2026](https://www.cpf.gov.sg/content/dam/web/employer/employer-obligations/documents/CPFcontributionratesfrom1Jan2026.pdf)

Each rules file lists its own sources and verification date.

## Architecture and roadmap

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Disclaimer

An estimate for planning. This is not tax or financial advice. Check figures with IRAS and your SRS or CPF provider before acting.

## Licence

MIT
