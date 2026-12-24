# PactPay

PactPay settles a fixed-price group booking on Stellar from several wallets at once. For a 300-unit
booking, three guests each authorize 100. If that plan expires unused, two guests can separately
authorize 150 each. Both plans are built on one fee channel and one sequence number, so **at most
one of them can ever collect**. Nobody fronts the whole bill, and the merchant tracks a single order.

**Status:** the web app, HTTP API, publish worker, PostgreSQL schema and Stellar adapters are
implemented and run end to end. Settlement is verified on the public Stellar **Testnet** with the
transaction hashes listed below. There is no mainnet deployment, no merchant pilot and no observed
three-person usability study. Limits are listed in [the evidence map](docs/EVIDENCE.md).

## Live deployment

**https://pactpay-gamma.vercel.app**

**Try it without a wallet or an account: https://pactpay-gamma.vercel.app/#try**

The page opens throwaway Testnet wallets in your browser. You sign for each guest, collect as the
merchant, open the receipt on Stellar Expert and then try to collect twice. Plan A takes under a
minute. Plan B waits for the main plan's 60 second window to lapse first. These wallets are generated
by the page, so a trial is not evidence of three independent people or of an extension wallet.

The merchant console is open on Testnet too. Set the amount, the guests and who leaves in plan B, or
create a funded test recipient with one button. Every guest gets a single use link with a copy button
and a QR code. The default asset is XLM, so a guest needs only a funded Testnet account, and a payer
with too little balance is told when the wallet connects. After settlement the merchant can refund
everyone from the same screen. The test recipient's key stays in that tab, so a reload ends its
ability to sign a refund.

Leave the merchant key empty to get a merchant identity that reaches only the orders you create. Each such order has its own fee channel, funded on Testnet
by the visitor's browser, so visitors cannot block each other.

The API runs as a serverless function, the database is a managed Postgres and the fee channel is a
Testnet account funded by friendbot. A run against that deployment on 20 December 2026 collected
300 PPUSD from three separate wallets in one transaction,
[`a749a217...6b8d`](https://stellar.expert/explorer/testnet/tx/a749a217173b8872587ce373bd6a31b3a3f70712290c3cea00d68cc3d5d76b8d)
at ledger 6354974, and refused the second collection on the same order with 409 `stop:paid`.

Two things differ from the local server because the host has no long running process. Publication
happens inside the release request, because no background worker runs there. An unresolved outcome is
read again when the merchant asks for it. The event stream is cut at the function time limit, so the
room also polls.
Nothing about the payment rules changes: a receipt still requires a verified on-chain credit.

The channel secret on that deployment belongs to a throwaway Testnet account with no value. A
mainnet deployment needs a different key custody story, which this repository does not provide.

## How to run

Node.js 24. No database daemon, wallet, seed or environment variable is needed for the offline path.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check     # policy, lint, strict types, 132 tests, 13 SQL constraint cases, build
npm run demo      # offline replay of the archived isolated Stellar Core experiment
```

To run the application itself, start the API and the web client in two terminals:

```sh
npm run dev:api   # http://127.0.0.1:8787
npm run dev       # http://127.0.0.1:5173, proxies /v1 to the API
```

The API starts with an in-memory PostgreSQL (PGlite) and no fee channel, so order creation and the
payment room work immediately while publication is refused with `no_channel`. To build and publish
real transactions, supply a funded Testnet channel:

```sh
PACTPAY_CHANNEL_SECRET=S... PACTPAY_NETWORK=TESTNET npm run dev:api
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `PACTPAY_NETWORK` | `TESTNET` | `TESTNET`, `PUBLIC` or `LOCAL` |
| `PACTPAY_CHANNEL_SECRET` | unset | Fee channel seed. Without it the server refuses to publish. |
| `PACTPAY_DATABASE_URL` | unset | PostgreSQL connection string. `POSTGRES_URL` is read when it is unset. With neither, the server uses in-memory PGlite. |
| `PACTPAY_MERCHANT_KEY` | `pactpay-dev-merchant` | Sign-in key for the house merchant. Open Testnet sessions do not use it. |
| `PACTPAY_MERCHANT_ID` | fixed demo id | Merchant id of the house merchant |
| `PACTPAY_SESSION_SECRET` | random per process | Signs session cookies. Set it when more than one instance answers requests. |
| `PACTPAY_DEMO_ORDER_ID` | unset | One order anyone may read without a session |
| `PACTPAY_HORIZON_URL` | network default | Horizon endpoint |
| `PACTPAY_NETWORK_PASSPHRASE` | `Local Lab` | Passphrase for `LOCAL`. The public networks use their own. |
| `PACTPAY_BASE_FEE` | `10000` | Fee in stroops offered per operation |
| `PACTPAY_QUOTE_TOLERANCE_BPS` | `300` | Allowed drift between a signed conversion cap and the live reference |
| `PORT` | `8787` | API port |

| Command | Result |
| --- | --- |
| `npm run check` | Policy, Biome, strict TypeScript, Node tests, SQL constraints, worksheet, Vite build |
| `npm run dev:api` / `npm run dev` | API and web client |
| `npm run demo` | Offline Stellar evidence replay |
| `npm run testnet` | Provisions fresh Testnet accounts and records the three protocol scenarios |
| `npm run testnet:fx` | Builds a Testnet market, settles a mixed asset plan under a signed cap and refunds it |
| `npm run shots` | Renders the app in headless Chromium at 360, 390, 768 and 1440 px, saves screenshots and reports horizontal overflow |
| `npm run policy` | Layer boundaries, unsafe patterns and text rules |
| `npm run format` | Apply formatting and safe fixes |
| `npm run review` | Internal evidence worksheet. Empty entries have no score. |

`npm run testnet` and `scripts/live-demo.mjs` create brand new accounts through friendbot and send
real Testnet transactions. They need public network access and take a few minutes.

## Verified on Stellar Testnet

Produced by `node scripts/live-demo.mjs` and `node scripts/testnet-fx-refund.mjs`, which drive the
shipped HTTP API and publish worker. Full records are in
[docs/live-demo-evidence.json](docs/live-demo-evidence.json),
[docs/testnet-evidence.json](docs/testnet-evidence.json) and
[docs/testnet-fx-refund-evidence.json](docs/testnet-fx-refund-evidence.json).

| Claim | Evidence |
| --- | --- |
| Three wallets fund one booking in one transaction | [`ddd10448...fba9`](https://stellar.expert/explorer/testnet/tx/ddd104487896e462840a2a77970f753b9607ceea8344e6300cee40a4d14dfba9) ledger 6352563, merchant 0 to 300.0000000 PPUSD |
| A second collection on the same order is refused | `POST /v1/orders/{id}/release` returned 409 `stop:paid` after settlement |
| The backup plan cannot reuse the consumed sequence | Scenario 1, plan B refused with `tx_bad_seq` after plan A settled |
| The backup settles alone when the main plan expires | [`af9c7e35...bcda`](https://stellar.expert/explorer/testnet/tx/af9c7e35a1e9c7c3d34177ff2e626ff4314d965eed1e2b7a2a3d4574452cbcda) ledger 6351813, merchant 300 to 600, third payer unchanged at 900 |
| The expired main plan is rejected by the network | Scenario 2, plan A refused with `tx_too_late` |
| Redirecting the recipient invalidates every signature | Scenario 3, server returns `body_mismatch`, network returns `tx_failed` with `op_bad_auth`, no balance moves |
| A payer funds a share from another asset under a signed cap | [`516cdd70...b20e`](https://stellar.expert/explorer/testnet/tx/516cdd70d1e32017f93c7eacae42f2bc3093490bb2f0118ddb90b39d4b1ab20e) ledger 6352687. Live reference 300 XLM, signed cap 303 XLM, actually spent 300 XLM, merchant still received exactly 300 PPUSD |
| A refund reaches the original payers only once | [`89f1f2cc...a45e`](https://stellar.expert/explorer/testnet/tx/89f1f2ccaeff6428c6e131f405d8e6b96d31e032c54e3f06174b05ef03d7a45e). Merchant 300 to 0, both payers made whole, a second request returns 409 |
| A payer with no trustline blocks the refund before it is signed | The same run, 409 `not_ready` naming the account that cannot receive the asset |

`PPUSD` is a project test asset issued by the script, not Circle USDC. The payer keypairs in these
runs are generated locally and stand in for three independent browser wallets. The browser wallet
path uses [Varial](https://docs.varialwallet.com) and has not been recorded across three real
browser profiles yet.

## Interface

The payment room shows the amount you are signing larger than the group total, keeps the signature
count visually separate from the collected amount, shows how long each plan has left, and lists the
recipient, asset, issuer, network and validity before the wallet opens. The channel, sequence and
body hash are under Technical details. Screens are in Turkish and English.

![Join screen](docs/screenshots/join-1440.png)

![Payment room](docs/screenshots/room-1440.png)

The hero background is a WebGL field adapted from the Aurora component in
[ReactBits](https://reactbits.dev) (MIT), rewritten for the PactPay palette with no third party
dependency and a CSS gradient fallback when WebGL2 is unavailable. Motion is decorative only: the
field, the flowing wires, the card tilt and the counting amounts all stop under
`prefers-reduced-motion`, and no state is conveyed by animation alone.

Invite QR codes are drawn in the browser by [uqr](https://github.com/unjs/uqr) (MIT, no dependencies
of its own), loaded only when a code is opened. The invite link is never sent to a QR service.

`npm run shots` re-renders these at 360, 390, 768 and 1440 px and fails loudly on horizontal overflow.
It needs `npx playwright install chromium` once; it is deliberately not part of `npm run check` so
a clean checkout stays browser free.

## What the code does

- [Decision policy](src/domain/decision.ts) picks a plan from server-verified facts only. An
  unknown submission blocks every new attempt. It never authorizes or signs.
- [Order terms](src/domain/terms.ts) require both plans to deliver the identical merchant total in
  the same asset, to seven decimal places, as integer units.
- [Receipt verification](src/domain/receipt.ts) closes an order only on a successful ledger result
  with the exact credit to the merchant address in the agreed asset. A network fee is never a credit.
- [Plan building](src/adapters/stellar/plans.ts) freezes both variants onto one channel sequence
  with disjoint time bounds, the backup opening one ledger second after the main window closes.
- [Signature checks](src/adapters/stellar/signatures.ts) accept a signature only for the exact body
  hash the server froze, so an approval for plan A can never release plan B.
- [The publish worker](src/application/publish.ts) persists the expected hash before broadcast and
  reconciles by that hash after a disconnection.
- [The rate guard](src/application/quotes.ts) prices every converting leg against Horizon strict
  receive paths. A cap outside the band, or no route at all, refuses the attempt before a wallet
  sees it, and the reference is read again before the channel signs.
- [Refunds](src/application/refunds.ts) return the settled plan total to its actual payers as a
  separate transaction the merchant signs. One refund per order.
- [Readiness](src/application/readiness.ts) tells one payer whether each of their shares is covered,
  not counting the XLM reserve the network locks. Release checks every payer again.
- [The schema](db/schema.sql) enforces one live attempt per order, one busy channel, one settlement
  per order and one publication per attempt, including while an outcome is `UNKNOWN`.

## Layout

```
src/domain        Pure rules: amounts, assets, terms, windows, lifecycle, receipts, decisions
src/contracts     Zod boundary schemas and the view and wallet contracts the browser consumes
src/application   Use cases over ports: orders, invites, attempts, approvals, release, publish
src/adapters      Stellar, PostgreSQL, wallet and system implementations
src/bootstrap     Fastify server, routes, container, publish worker, browser entry
src/ui            Payment room and merchant console
src/brand         Logo component and asset preview
db, scripts, tests, design, docs, public
```

## Open work

A mainnet deployment, a merchant pilot and an observed three-person session are not done. The
browser wallet flow needs a recorded run across three real profiles. Multi-process PostgreSQL race
testing and a persistent encrypted envelope store are designed but not shipped. Partial refunds are
not supported. A refund arrives in the asset the merchant received.

## License

[MIT](LICENSE). Third party dependencies keep their own licenses.

## For developers

[Editing rules](AGENTS.md) · [Turkish code standards](docs/KOD-STANDARTLARI.md) ·
[Evidence map](docs/EVIDENCE.md) · [Payment boundaries](docs/ODEME.md) ·
[API contract](api.md) · [Brand assets](docs/MARKA.md) · [Product report](docs/PactPay-Rapor.pdf)

[Full Orbit rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) ·
[Submission details](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
