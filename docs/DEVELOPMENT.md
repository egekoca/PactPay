# Development

Setup is in the [root README](../README.md#run-it-locally). This page covers configuration, commands
and the hosted deployment.

## Configuration

The API starts with an in-memory PostgreSQL (PGlite) and no fee channel. Order creation and the
payment room work immediately, and publication is refused with `no_channel`. To build and publish
real Testnet transactions, supply a funded channel account:

```sh
PACTPAY_CHANNEL_SECRET=S... PACTPAY_NETWORK=TESTNET npm run dev:api
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `PACTPAY_NETWORK` | `TESTNET` | `TESTNET`, `PUBLIC` or `LOCAL` |
| `PACTPAY_CHANNEL_SECRET` | unset | Fee channel seed. Without it the server refuses to publish. |
| `PACTPAY_DATABASE_URL` | unset | PostgreSQL connection string. `POSTGRES_URL` is read when it is unset. With neither, the server uses in-memory PGlite. |
| `PACTPAY_MERCHANT_KEY` | `pactpay-dev-merchant` | Sign-in key for the house merchant. Open Testnet sessions do not use it. With a channel secret or on `PUBLIC` the default is refused, so set your own key or that sign-in stays closed. |
| `PACTPAY_MERCHANT_ID` | fixed demo id | Merchant id of the house merchant |
| `PACTPAY_SESSION_SECRET` | random per process | Signs session cookies. Set it when more than one instance answers requests. |
| `PACTPAY_DEMO_ORDER_ID` | unset | One order anyone may read without a session |
| `PACTPAY_HORIZON_URL` | network default | Horizon endpoint |
| `PACTPAY_NETWORK_PASSPHRASE` | `Local Lab` | Passphrase for `LOCAL`. The public networks use their own. |
| `PACTPAY_BASE_FEE` | `10000` | Fee in stroops offered per operation |
| `PACTPAY_QUOTE_TOLERANCE_BPS` | `300` | Allowed drift between a signed conversion cap and the live reference |
| `PORT` | `8787` | API port |

## Commands

| Command | Result |
| --- | --- |
| `npm run check` | Policy, Biome, strict TypeScript, Node tests, SQL constraints, worksheet, Vite build |
| `npm run dev:api` / `npm run dev` | API and web client |
| `npm run demo` | Offline Stellar evidence replay |
| `npm run testnet` | Provisions fresh Testnet accounts and records the three protocol scenarios |
| `npm run testnet:fx` | Builds a Testnet market, settles a mixed asset plan under a signed cap and refunds it |
| `node scripts/live-demo.mjs` | Drives the shipped API and publish worker through one three wallet booking |
| `npm run shots` | Renders the app in headless Chromium at 360, 390, 768 and 1440 px and fails on horizontal overflow |
| `npm run policy` | Layer boundaries, unsafe patterns and text rules |
| `npm run format` | Apply formatting and safe fixes |
| `npm run review` | Internal evidence worksheet. Empty entries have no score. |

The three Testnet scripts create new accounts through friendbot, send real Testnet transactions and
take a few minutes. They overwrite the JSON records in this folder.

`npm run shots` needs `npx playwright install chromium` once. It is not part of `npm run check`, so a
clean checkout stays browser free.

## Hosted deployment

https://pactpay-gamma.vercel.app runs the API as a serverless function with a managed Postgres.
The host has no long running process, which changes three things. The payment rules stay the same.

- Publication happens inside the release request, because no background worker runs there.
- An unresolved outcome is read again when the merchant asks for it.
- The event stream is cut at the function time limit, so the room also polls.

The merchant console is open on Testnet. An empty merchant key creates a merchant identity that
reaches only its own orders. Each such order gets its own fee channel, funded on Testnet by the
visitor's browser, so visitors cannot block each other. The key of a test recipient stays in the tab
that created it, so a reload ends its ability to sign a refund.

The house channel secret belongs to a throwaway Testnet account with no value.

## Interface behavior

Decorative motion stops under `prefers-reduced-motion`, and no state is conveyed by animation alone.
The start screen background falls back to a CSS gradient when WebGL2 is unavailable. Invite QR codes
are drawn in the browser, and the invite link is never sent to a QR service.
