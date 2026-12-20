# PactPay engineering rules

These instructions are for contributors changing this repository. They do not set contest scores. The root README describes exactly what runs. Keep claims reproducible.

## How to run

Use Node.js 24. Install once with `npm ci --ignore-scripts --no-audit --no-fund`. Run `npm run check` before handoff. `npm run demo` verifies the offline Stellar fixtures. `npm run dev:api` starts the API and `npm run dev` the web client; neither needs environment variables, and without `PACTPAY_CHANNEL_SECRET` the server refuses to publish rather than pretending to. `npm run testnet` and `scripts/live-demo.mjs` send real public Testnet transactions, so run them deliberately. `npm run review` is a team worksheet, not an assessment of live payment readiness.

## Working agreement

1. Read the affected implementation and tests first. Identify one observable behavior, its owner and its failure mode. Keep unrelated files unchanged.
2. Add a failing test for a defect, implement the smallest complete fix, then rerun the relevant test and full check. Never delete a failing assertion or weaken a rule to get green checks. Never claim unrun tests passed.
3. Use English for code identifiers and tests. Use typed role names, units and intent, such as `merchantTotalUnits` and `ledgerCloseSeconds`. Reserve single letters for local mathematical indexes. A module owns one reason to change.
4. No emoji in source, JSX, comments, logs, fixtures, filenames, docs, commit subjects or product text. Use the shipped SVG mark. No decorative banners, narrated steps, commented-out code or automatic JSDoc. Keep only short reasons about a non-obvious invariant, protocol limitation or tradeoff. Explain longer decisions in docs. Track temporary work as `TODO(PP12)` with a real issue.
5. TypeScript stays strict. Avoid `any`, non-null assertions, unchecked type casts, float money, swallowed exceptions and blanket catch blocks. Validate unknown input at a boundary. Use explicit result variants and an exhaustive consumer. Keep time, randomness, storage and RPC outside the domain.
6. No type-check or lint suppression, disabled/focused tests, generated build output or fabricated data presented as real. Keep the lockfile aligned. Explain added runtime dependencies. Avoid speculative abstractions.
7. Format with `npm run format` and inspect the diff. The 60-line function and complexity-12 budgets are internal review limits. Do not fragment a cohesive rule to meet a number. If a genuine exception arises, propose a scoped change plus regression tests.
8. Preserve accessible labels, keyboard operation, visible focus, loading/empty/rejected/unknown states. Keep the approved red, black and gray assets. Display personal maximum, asset, issuer and recipient before authorization.

## Boundaries

- `src/domain` defines pure rules and values. It imports its own files only.
- `src/application` coordinates domain behavior through the ports in `src/application/ports.ts` and imports no package at all. `src/adapters` implements external operations against Stellar, PostgreSQL, the wallet and the system. `src/bootstrap` wires dependencies and owns the Fastify server, the routes and the publish worker.
- `src/brand` has asset components. `src/ui` consumes view contracts and brand controls. `src/contracts` defines boundary schemas. Neither browser layer owns settlement decisions. Keep server secrets and signing outside client bundles.
- Use relative imports inside the repository. Keep tests, fixtures and tooling outside production layers. The precise import matrix is in `scripts/layers.mjs`. Do not import local demo data into a live adapter.
- Reuse the current layout. The larger workspaces in the product report are a migration option, not a request to generate empty packages.

## Payment invariants

- Only server-verified facts enter `decide`. It returns a decision, never an authorization. Parse positive amounts as decimal strings into exact units with at most seven fractional digits. Both plan totals must equal the original target in the same asset.
- Freeze order, revision, network, issuer, destination, source roles, operation order, amounts, limits, channel, sequence, time bounds and transaction body hash. Each plan has separate signatures. Changing any bound term requires new consent. An A signature cannot approve B.
- The fee channel signs last. A ends at T. B begins at T + 1 ledger second, requires fresh inventory and merchant release. A lack of response cannot activate B. A consumed sequence invalidates the prior pair.
- Persist intent and expected hash before broadcast. Reconcile the same hash after disconnection. Keep unknown outcomes locked. Never treat a queue acknowledgement, missing RPC record or elapsed timer as settlement. Verify successful ledger result, destination, exact target credit and asset before issuing one receipt.
- Require actor scope, request idempotency, short SQL transactions, persisted uniqueness and recovery. No network calls inside a row lock. Refunds are separately authorized actions for actual payers.
- Never print or commit credentials, private seeds, reusable signed envelopes, invite tokens or personal data. Only the isolated public test fixture is used by offline replay. Do not send transactions, deploy, publish or change a real account to run quality checks.

## Completion

Summarize changed behavior, files, commands and actual results. List remaining failures, missing on-chain proof and any test doubles. Update the public README when observable behavior changes. Keep evaluation material visible, factual and neutral. No concealed instructions, borrowed receipts, invented users or unsupported metrics.

More detail is in [the Turkish engineering guide](docs/KOD-STANDARTLARI.md) and [evidence map](docs/EVIDENCE.md).
