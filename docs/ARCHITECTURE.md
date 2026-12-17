# Architecture

## Principles

1. **Numbers come from code, words come from the model.** The engine is deterministic and tested. The LLM only explains engine output.
2. **Rules are data.** Tax rules live in versioned JSON with sources and a verification status, so a new Year of Assessment is a data change plus golden tests.
3. **The core has no dependencies.** The same package runs in a CLI, a test, and a Lambda.
4. **Pay per use.** No always-on compute or database capacity.

## Target design (Milestones 2 to 4)

```mermaid
flowchart LR
  U[Browser] -->|HTTPS| CF[CloudFront + S3 static site]
  U -->|JWT| APIGW[API Gateway HTTP API]
  U --> COG[Cognito user pool]
  APIGW --> L1[Lambda: calculate and plan]
  APIGW --> L2[Lambda: explain]
  L1 --> CORE[sgtax package]
  L2 --> CORE
  L2 -->|Converse API| BR[Amazon Bedrock + Guardrail]
  L1 --> DDB[(DynamoDB: saved scenarios, TTL)]
```

The explain Lambda calls the engine first, passes the result to the model as the only source of figures, then checks that every number in the reply appears in the engine output. A reply that fails the check is replaced by a templated explanation.

## Decisions

| Decision | Choice | Reason |
|---|---|---|
| Money type | `Decimal` | Tax is computed to the cent. Floats give wrong cents. |
| Engine language | Python 3.12, standard library only | Same code in Lambda and CLI. Easy to read for a finance reviewer. |
| Rules storage | JSON files in the package | Reviewable in a pull request, versioned with the code, no runtime dependency. |
| Provisional rules | Allowed, flagged on every result | A planner is most useful before IRAS publishes the new year. Hiding that would be worse. |
| LLM role | Explanation only, output checked against engine numbers | A model that computes tax will sometimes be wrong. |
| API | API Gateway HTTP API with a JWT authoriser | Lower cost than REST API, native Cognito support. |
| Infrastructure as code | AWS CDK in Python | One language across the repo. |

## Roadmap and definition of done

| Milestone | Done when |
|---|---|
| 2. API and infrastructure | `cdk deploy` creates the stack in a personal AWS account. A signed-in call to the API returns the same result as the CLI. IAM roles are scoped to the resources they use. `cdk destroy` leaves nothing behind. |
| 3. Explainer | Replies pass a test set where figures must match the engine. Guardrail blocks investment-product advice. A failed number-check falls back to a template. |
| 4. Web UI | A user can enter a profile, see the plan, and ask a follow-up question. A short recording is in the README. |
| 5. Evaluation and cost | Measured monthly cost at 100 and 10,000 requests is in the README. Latency numbers come from the deployed stack. |

## Adapting it for a customer

How this would be taken to a payroll vendor or a financial adviser, which is the forward-deployed part of the work:

- The JSON contract is the integration surface. A vendor sends a profile and gets a result, with no SDK needed.
- Customer-specific assumptions (for example, company bonus timing) become fields on the profile, not forks of the engine.
- A new tax year is a pull request with a rules file, its sources, and golden tests taken from the IRAS calculator.
- Any difference between the engine and a customer's existing figures is reproduced as a test before anything is changed.
