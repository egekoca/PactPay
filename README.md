<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/pactpay-logo-dark.svg">
    <img src="public/brand/pactpay-logo.svg" alt="PactPay" width="300">
  </picture>
</p>

<p align="center"><strong>Split a fixed-price booking across several Stellar wallets, with a backup plan that can never charge twice.</strong></p>

<p align="center">
  <a href="https://github.com/egekoca/PactPay/actions/workflows/quality.yml"><img src="https://github.com/egekoca/PactPay/actions/workflows/quality.yml/badge.svg?branch=main" alt="Quality checks"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-101012" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/network-Stellar%20Testnet-e62030" alt="Stellar Testnet">
</p>

<p align="center">
  <a href="https://pactpay-gamma.vercel.app"><strong>Open the app</strong></a> ·
  <a href="https://pactpay-gamma.vercel.app/#try"><strong>Make a Testnet payment in your browser</strong></a> ·
  <a href="#verified-on-stellar-testnet">Transactions</a> ·
  <a href="docs/EVIDENCE.md">Evidence and limits</a>
</p>

![PactPay start screen: three wallets, two plans, one collection](docs/screenshots/join-1440.png)

## The problem

Three friends book a house for 300. The price is fixed, so one person usually pays all of it and
chases the others. If the host collects from each guest instead, one missing share leaves the host
holding partial payments for a booking that is not covered.

PactPay turns the booking into a single transaction that every guest signs from their own wallet.
Either everyone's share arrives together or nothing moves. If one guest drops out, the remaining two
can cover the same total under a backup plan they approved separately.

| | Plan A | Plan B |
| --- | --- | --- |
| Who pays | Three guests, 100 each | Two guests, 150 each |
| Merchant receives | 300 | 300 |
| When it can settle | Until time T | Only after T, once the merchant confirms availability |
| Consent | Its own signatures | Its own signatures, never inferred from plan A |

**At most one of the two plans can ever settle.** The Stellar ledger enforces that, not a promise in
our database.

## How it works

```mermaid
sequenceDiagram
    participant M as Merchant
    participant P as PactPay
    participant G as Guests' wallets
    participant S as Stellar
    M->>P: Create order, share one invite per guest
    P->>P: Freeze plan A and plan B on one channel sequence
    G->>P: Each guest signs the exact plan body
    M->>P: Release
    P->>P: Recheck balances, signatures, time and sequence
    P->>S: Channel signs last, one atomic transaction
    S-->>P: Ledger result
    P-->>M: Receipt, only after the exact credit is verified
```

Four Stellar features carry the design, with no smart contract and no pooled funds:

1. **A source account per operation.** One transaction holds one payment from each guest, so the
   ledger applies all of them or none.
2. **One shared sequence number.** Both plans use the same next sequence of the same fee channel.
   Settling one makes the other invalid with `tx_bad_seq`.
3. **Disjoint time bounds.** Plan A expires at T and plan B opens at T + 1, so they are never valid
   at the same moment.
4. **Path payments with a signed cap.** A guest can fund a share from another asset. The merchant
   still receives the exact amount, and the guest never spends more than the cap they signed.

Funds stay in each guest's wallet until settlement. The fee channel pays the network fee, so a guest
does not pay one.

## Try it

**[Make a payment without installing a wallet](https://pactpay-gamma.vercel.app/#try).** The page
creates temporary Testnet wallets in your browser. Sign for each guest, collect as the merchant, open
the receipt on Stellar Expert, then press *Collect again* and watch the server refuse. Plan A takes
about a minute. Plan B first waits for plan A's 60 second window to close.

**[Run a real order](https://pactpay-gamma.vercel.app).** Open the merchant console, create a test
recipient, choose what the group pays for, the asset (XLM, Circle's test USDC or another one), the
amount and the guests, and share each guest's link or QR code. Guests sign with
the [Varial](https://docs.varialwallet.com) extension on Testnet. The merchant collects and can
refund everyone from the same screen.

| Payment room, before anyone signs | Settled order, second collection refused |
| --- | --- |
| ![Payment room with both plans](docs/screenshots/room-1440.png) | ![Receipt and refused second collection](docs/screenshots/settled-1440.png) |

The right-hand screen is a local server after
[this Testnet payment](https://stellar.expert/explorer/testnet/tx/2bb36786069ad0d15131cae10274f5290bf5115214f9c8d761e327f1354f40d8).
The receipt prints to a single PDF page. Guest portraits are drawn characters given out by seat.
Screens are available in English and Turkish.

## Verified on Stellar Testnet

Every row can be opened on a public explorer or reproduced with a script in this repository.

| Claim | Evidence |
| --- | --- |
| Three wallets fund one booking in one transaction | [`ddd10448...fba9`](https://stellar.expert/explorer/testnet/tx/ddd104487896e462840a2a77970f753b9607ceea8344e6300cee40a4d14dfba9) at ledger 6352563, merchant 0 to 300 PPUSD |
| A second collection is refused | The API returns 409 `stop:paid` after settlement |
| Plan B cannot follow a settled plan A | The network refuses plan B with `tx_bad_seq` |
| Plan B settles alone when plan A expires | [`af9c7e35...bcda`](https://stellar.expert/explorer/testnet/tx/af9c7e35a1e9c7c3d34177ff2e626ff4314d965eed1e2b7a2a3d4574452cbcda) at ledger 6351813, third guest's balance unchanged |
| An expired plan A is rejected | The network refuses it with `tx_too_late` |
| Changing the recipient voids every signature | Server `body_mismatch`, network `op_bad_auth`, no balance moves |
| A share can be paid from another asset | [`516cdd70...b20e`](https://stellar.expert/explorer/testnet/tx/516cdd70d1e32017f93c7eacae42f2bc3093490bb2f0118ddb90b39d4b1ab20e) at ledger 6352687, cap 303 XLM, spent 300, merchant received exactly 300 PPUSD |
| Circle's Testnet USDC settles too | [`96acf73c...7eec`](https://stellar.expert/explorer/testnet/tx/96acf73c7e5753d941d707d35842bd5501ce97a9f034a6ca381fc1ec8fa07eec), two wallets, 5 USDC, [refunded](https://stellar.expert/explorer/testnet/tx/92597539a10e1edf2d5744eb5c5aea503579eec2b62e93a321bcef633a73f5fa) |
| A refund reaches the original payers once | [`89f1f2cc...a45e`](https://stellar.expert/explorer/testnet/tx/89f1f2ccaeff6428c6e131f405d8e6b96d31e032c54e3f06174b05ef03d7a45e), a second request returns 409 |
| The deployed site settles | [`a749a217...6b8d`](https://stellar.expert/explorer/testnet/tx/a749a217173b8872587ce373bd6a31b3a3f70712290c3cea00d68cc3d5d76b8d), three wallets, 300 PPUSD |

Raw records: [booking](docs/live-demo-evidence.json), [plan scenarios](docs/testnet-evidence.json),
[conversion and refund](docs/testnet-fx-refund-evidence.json). `PPUSD` is a test asset with no value,
not Circle USDC. The [evidence map](docs/EVIDENCE.md) states the limit of every claim.

## How it compares

| Approach | Where the money waits | What happens when one guest drops out |
| --- | --- | --- |
| One guest pays, others repay | With the merchant | The payer absorbs the missing share |
| Separate payment per guest | With the merchant, in parts | The merchant holds a partial booking and refunds |
| Escrow contract | In a contract | Depends on the contract, funds are locked until it resolves |
| **PactPay** | **In each guest's own wallet** | **The remaining guests settle the backup they already approved** |

The tradeoff: because nothing is locked, a guest can spend the money before collection. PactPay
checks balances again at release, and if a share is short the whole transaction does not go through.
The first intended user is a small accommodation business that sells at a fixed price per booking.
That is a hypothesis; no merchant pilot has run yet.

## Architecture

```mermaid
flowchart LR
    UI["src/ui<br/>payment room, merchant console"] --> API["src/bootstrap<br/>Fastify API, publish worker"]
    API --> APP["src/application<br/>use cases over ports"]
    APP --> DOM["src/domain<br/>pure payment rules"]
    AD["src/adapters<br/>Stellar, PostgreSQL, wallet"] -. implements ports .-> APP
    AD --> NET[(Stellar)]
    AD --> DB[(PostgreSQL)]
```

`npm run policy` fails the build when a layer imports something it should not. Places to start:

| Rule | Code |
| --- | --- |
| Which plan may proceed, from server-verified facts only | [`domain/decision.ts`](src/domain/decision.ts) |
| Both plans deliver the identical total, in exact integer units | [`domain/terms.ts`](src/domain/terms.ts) |
| Both plans share one sequence with disjoint windows | [`adapters/stellar/plans.ts`](src/adapters/stellar/plans.ts) |
| A signature counts only for the exact body that was frozen | [`adapters/stellar/signatures.ts`](src/adapters/stellar/signatures.ts) |
| The hash is stored before broadcast and reconciled after a lost response | [`application/publish.ts`](src/application/publish.ts) |
| A receipt needs a successful ledger result and the exact credit | [`domain/receipt.ts`](src/domain/receipt.ts) |
| One live attempt per order and one settlement, as database constraints | [`db/schema.sql`](db/schema.sql) |

An unknown network outcome locks the order until it is read back by hash. It is never treated as a
failure, because retrying it could charge a group twice.

## Run it locally

Node.js 24 is the only requirement. No database, wallet or environment variable is needed.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check     # layer policy, lint, strict types, 151 tests, 13 SQL constraint cases, build
npm run demo      # offline replay of recorded Stellar Core transactions
```

Start the app in two terminals:

```sh
npm run dev:api   # http://127.0.0.1:8787
npm run dev       # http://127.0.0.1:5173
```

Without a fee channel secret the server refuses to publish instead of pretending to. Configuration,
all commands, Testnet scripts and deployment notes are in
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Current limits

- Testnet only. A mainnet release needs a real key custody design for the fee channel.
- Payer keys in the recorded runs above were generated by scripts. One real Varial extension wallet
  has signed both plans on a local server and plan A on the deployed site. Three independent people have not been observed yet.
- Refunds are full, not partial, and arrive in the asset the merchant received.
- Multi-signature accounts and multi-process PostgreSQL races are untested.

## Documentation

[Development](docs/DEVELOPMENT.md) · [HTTP API](api.md) · [Evidence map](docs/EVIDENCE.md) ·
[Contributor rules](AGENTS.md)

In Turkish: [payment boundaries](docs/ODEME.md) · [code standards](docs/KOD-STANDARTLARI.md) ·
[brand guide](docs/MARKA.md) · [product report](docs/PactPay-Rapor.pdf)

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail).
The start screen background adapts the Aurora component from [ReactBits](https://reactbits.dev), and
invite QR codes are drawn locally by [uqr](https://github.com/unjs/uqr). Both are MIT licensed.
The XLM and USDC marks come from [cryptocurrency-icons](https://github.com/spothq/cryptocurrency-icons)
(CC0). The USDC mark appears only next to the asset Circle itself issues.

## License

[MIT](LICENSE). Third party dependencies keep their own licenses.
