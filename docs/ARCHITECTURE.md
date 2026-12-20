# Architecture

## Principles

1. **Numbers come from code, words come from the model.** The engine is deterministic and tested. Any future LLM only explains engine output.
2. **Rules are data.** Tax rules live in versioned JSON with sources and a verification status, so a new Year of Assessment is a data change plus golden tests.
3. **The browser is a useful private runtime.** No account is needed to try the product, and salary data never has to leave the user's device.
4. **Pay per use.** The current build is static. Any future backend will use on-demand compute and no always-on capacity.

## Delivered design: static web app

```mermaid
flowchart LR
  U[Browser] -->|loads once| S[Static HTML, CSS and JS]
  S --> E[TypeScript tax engine]
  R[Versioned rules JSON] --> E
  E --> P[Planner and report]
  P -->|local file| D[Standalone HTML report]
  P -->|local file| J[Saved inputs JSON]
```

The web app imports the same rules JSON as the Python reference engine. A golden fixture generated from Python covers 14 cases and runs in CI. This gives two runtimes, not two sets of tax assumptions.

Why a static first product:

| Need | Design response |
|---|---|
| A visitor wants a quick answer | No sign-in, account or API call. The page is usable as soon as it loads. |
| Salary figures are sensitive | The browser computes locally. No analytics, cookies or external calls are added by the app. |
| A user wants to keep or change a case | The report is standalone, and saved inputs can be imported back into the page. |
| A future service may need a different runtime | The JSON rules and golden fixtures are the contract; another runtime can be added without changing the rules. |

## Target AWS design

The web app can be hosted as static files. This is the next milestone and has not been deployed.

```mermaid
flowchart LR
  U[Browser] -->|HTTPS| CF[CloudFront + private S3 bucket]
  U -->|optional future API| APIGW[API Gateway HTTP API]
  APIGW --> L1[Lambda: calculate and plan]
  APIGW --> L2[Lambda: explain]
  L1 --> CORE[Python sgtax package]
  L2 --> CORE
  L2 -->|Converse API| BR[Amazon Bedrock + Guardrail]
```

No database is needed for the current product. A database becomes useful only if a user asks for accounts, saved history or sharing.

The explain Lambda will call the engine first, pass the result to the model as the only source of figures, then check that every number in the reply appears in the engine output. A reply that fails the check will fall back to a templated explanation. The AI path will be optional; the calculator will still work when it is unavailable.

## Decisions

| Decision | Choice | Reason |
|---|---|---|
| Money type | Integer cents, `Decimal` in Python | Tax is computed to the cent. Floats give wrong cents. |
| Browser engine | TypeScript | Keeps the app static and private, with no runtime server. |
| Reference engine | Python 3.12, standard library | Readable by a finance reviewer and reusable in Lambda. |
| Cross-runtime correctness | Rules JSON plus golden fixture in CI | Keeps browser and CLI outputs aligned. |
| Provisional rules | Allowed, flagged in the UI and report | A planner is most useful before IRAS publishes the new year. Hiding that would be worse. |
| LLM role | Explanation only, checked against engine numbers | A model that computes tax will sometimes be wrong. |
| Infrastructure as code | AWS CDK in Python | One language for the reference engine and the deploy path. |
| Saved cases | Local files, not a cloud account | Users can keep control of their figures. |

## Roadmap and definition of done

| Milestone | Done when |
|---|---|
| 1. Deterministic engine | CLI reproduces IRAS rates and worked examples; 53 tests pass. Done. |
| 2. Web product | Form, live results, year-end plan, report and input import work in a browser; Playwright tests pass. Done. |
| 3. Static AWS hosting | `cdk deploy` creates S3 and CloudFront in a personal account. The public URL returns HTTP 200. `cdk destroy` leaves nothing behind. No Amazon credentials or Amazon account are used. |
| 4. Explainer | Replies pass a test set where figures must match the engine. Guardrail blocks investment-product advice. A failed number-check falls back to a template. |
| 5. Evaluation and cost | Measured monthly cost at 100 and 10,000 requests is in the README. Latency numbers come from the deployed stack. |

## Security and privacy

- No credentials, analytics, cookies, third-party scripts or remote fonts in the web app.
- No user input leaves the browser in the current product.
- The downloaded report is a standalone document with no scripts.
- Any future static hosting will use a private S3 bucket behind CloudFront Origin Access Control, HTTPS only, and a least-privilege deployment role.
- Any future AI API will validate input, limit request size, use a WAF rate limit, redact logs and avoid storing raw salary data.

## Adapting it for a customer

This is the forward-deployed path beyond the personal calculator:

- The JSON profile and result are the integration surface. A payroll vendor can send a case and get a result without a UI.
- Customer-specific assumptions, such as bonus timing or a CPF scheme, become explicit profile fields, not forks of the rules.
- A new tax year is a pull request with a rules file, its sources, and golden tests from the IRAS calculator.
- A difference between the engine and a customer's figures is reproduced as a test before any code changes.
- The same report engine can be used for an adviser's white-labelled client report after an agreed template is added.
