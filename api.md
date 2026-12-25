# HTTP API

Implemented in `src/bootstrap/app.ts` and `src/bootstrap/routes/`. Every mutation except the ones
that open a session checks the caller's role and order scope. The merchant identity comes from the
session. Errors carry `status`, `code` and `detail`.

## Endpoints

| Method and path | Caller | Purpose |
| --- | --- | --- |
| POST /v1/merchant/session | Merchant | Exchange the merchant key for a short session. |
| POST /v1/merchant/test-session | Anyone, Testnet only | Open a merchant session with a new identity and no key. A caller that already holds one keeps its identity. It reaches only the orders it creates. The order response includes the `channel` address the visitor funds. |
| POST /v1/orders | Merchant | Create the order and its participant invites. |
| POST /v1/invites/redeem | Invited guest | Exchange a single use code for a short session bound to that participant. |
| POST /v1/orders/{id}/participants | Participant | Bind a Stellar address to the seat. Format and uniqueness are checked. Ownership is proven only by the signature. |
| POST /v1/orders/{id}/attempts | Merchant | Create the rate quotes and the frozen signing plans. |
| GET /v1/orders/{id} | Room member. The example order is public | Current state scoped to the caller, the `refund` record if any, an ETag and the event version. |
| GET /v1/orders/{id}/readiness | Participant | Whether the balance covers the caller's own shares, per plan. Informational. Release checks everyone again. |
| GET /v1/orders/{id}/plans/{variant} | Participant with a share in the plan | The transaction body to sign, its hash and the caller's amounts. |
| POST /v1/plans/{hash}/approvals | Participant | Add the caller's signature to the expected body only. |
| POST /v1/orders/{id}/release | Merchant | Name the variant, check eligibility and queue publication. The same request attempts to publish. |
| POST /v1/orders/{id}/reconcile | Merchant | Read an unknown submission again by its expected hash. Completes a release that never reached the network after at least 90 seconds. If a refund is in progress it reads that and returns `detail: refund`. |
| GET /v1/orders/{id}/events | Room member | SSE state stream. Send Last-Event-ID when reconnecting and read the current state again after a version gap. |
| GET /v1/orders/{id}/receipt | Authorized party | Network, successful hash, ledger number and total credited to the merchant. |
| POST /v1/orders/{id}/refunds | Merchant | Without a body, returns the refund transaction to sign and its `networkPassphrase`. With `signedXdr`, publishes it only if the payments match the original payers exactly. After a lost response the same call reads the result again. One refund per order. |
| GET /v1/demo | Anyone | Id of the example order readable without a session, or `null`. |
| GET /v1/health | Anyone | Network, signing state, channel address and store type. |

## Order example

```json
{
  "bookingRef": "ROOM-K7",
  "destination": "G...",
  "targetAsset": {"network": "TESTNET", "code": "PPUSD", "issuer": "G..."},
  "targetTotalAmount": "300",
  "participants": [
    {"id": "ege", "displayName": "Ege"},
    {"id": "emir", "displayName": "Emir"}
  ],
  "plans": [
    {
      "variant": "A",
      "legs": [
        {
          "payerId": "ege",
          "sourceAsset": {"network": "TESTNET", "code": "PPUSD", "issuer": "G..."},
          "targetAmount": "150"
        },
        {
          "payerId": "emir",
          "sourceAsset": {"network": "TESTNET", "code": "XLM"},
          "sourceMaxAmount": "303",
          "targetAmount": "150"
        }
      ]
    }
  ],
  "primaryHoldSeconds": 600,
  "backupHoldSeconds": 600
}
```

The full schema is `createOrderSchema` in `src/contracts/order.ts`. Replace `G...` with a complete
Stellar address. The merchant supplies the recipient in the request; there is no separate merchant
profile. `bookingRef` is unique per merchant and must not contain personal information.
`sourceMaxAmount` is given only for a share paid from a different asset. Every plan total must equal
`targetTotalAmount` exactly. Listing plan B is not a signature or an acceptance.

## Retries and errors

- `Idempotency-Key` is read on order creation and release, and is optional. The same actor and key
  with a different body returns 409. A repeated order request with the same body returns the same
  order with new codes for the seats nobody took yet, and the earlier codes of those seats stop
  working. A repeated release runs the usual checks again and never publishes twice.
- `If-Match` is read on attempts, approvals and release, and is optional. A stale version returns 412.
- Malformed JSON returns 400. An invalid body, wrong signature, issuer or amount returns 422. A role
  mismatch returns 403. Too many requests return 429.
- An accepted release returns 202. A receipt exists only after the on-chain result, recipient, asset
  and amount are verified.
- The server never signs for a participant and never receives a private key. Signed envelopes, invite
  codes and credentials stay out of URL queries, analytics and the event stream.
- Session cookies are signed, HttpOnly and SameSite=Strict. Secure is added on the `PUBLIC`
  network and whenever the request arrived over HTTPS. The browser reads an invite code from the URL fragment, exchanges it by POST and then
  clears the address.
- When one browser holds several roles, the `X-Pactpay-Seat` header selects which HttpOnly cookie to
  use. The event stream cannot send headers, so it carries the same value in the `seat` query. The
  value grants nothing; the role is read from the signed cookie.
