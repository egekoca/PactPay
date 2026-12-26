import type { AssetRef, StellarNetwork } from '../domain/asset.ts'
import type { AttemptStage, OrderStatus } from '../domain/lifecycle.ts'
import type { Credit } from '../domain/receipt.ts'
import type { OrderTerms, PaymentLeg, PlanVariant } from '../domain/terms.ts'
import type { PlanWindows } from '../domain/windows.ts'

export type OrderRecord = Readonly<{
  id: string
  merchantId: string
  bookingRef: string
  terms: OrderTerms
  status: OrderStatus
  version: number
  primaryHoldSeconds: number
  backupHoldSeconds: number
  releasedVariant: PlanVariant | undefined
  inventoryHeld: boolean
}>
export type ParticipantRecord = Readonly<{
  orderId: string
  participantId: string
  displayName: string
  address: string | undefined
}>
export type AttemptRecord = Readonly<{
  id: string
  orderId: string
  revision: number
  network: StellarNetwork
  channel: string
  sequence: string
  windows: PlanWindows
  stage: AttemptStage
  expectedHash: string | undefined
}>
export type PlanRecord = Readonly<{
  attemptId: string
  variant: PlanVariant
  bodyHash: string
  unsignedXdr: string
  quoteUntilSeconds: number | undefined
  legs: readonly PaymentLeg[]
  references: Readonly<Record<string, string>>
}>
export type ApprovalRecord = Readonly<{
  attemptId: string
  variant: PlanVariant
  bodyHash: string
  participantId: string
  signerAddress: string
  signatureBase64: string
}>
export type RefundRecord = Readonly<{
  orderId: string
  state: 'REQUESTED' | 'SUBMITTED' | 'UNKNOWN' | 'CONFIRMED' | 'FAILED'
  transactionHash: string | undefined
}>
export type SettlementRecord = Readonly<{
  orderId: string
  attemptId: string
  variant: PlanVariant
  transactionHash: string
  ledgerSequence: number
  creditedAmount: string
}>
export type RecordedSettlement = SettlementRecord & Readonly<{ confirmedAtSeconds: number }>
export type InviteRecord = Readonly<{
  orderId: string
  participantId: string
  codeDigest: string
  redeemedAtSeconds: number | undefined
}>
export type PublishJob = Readonly<{
  attemptId: string
  orderId: string
  variant: PlanVariant
  dedupeKey: string
}>

export type OrderSnapshot = Readonly<{
  order: OrderRecord
  participants: readonly ParticipantRecord[]
  attempt: AttemptRecord | undefined
  plans: readonly PlanRecord[]
  approvals: readonly ApprovalRecord[]
  settlement: RecordedSettlement | undefined
  refund: RefundRecord | undefined
}>

export type Clock = Readonly<{ nowSeconds: () => number }>
export type Ids = Readonly<{
  newId: () => string
  newInviteCode: () => string
  digest: (value: string) => string
}>

export type BuiltPlan = Readonly<{
  variant: PlanVariant
  bodyHash: string
  unsignedXdr: string
  quoteUntilSeconds: number | undefined
  legs: readonly PaymentLeg[]
}>
export type BuildRequest = Readonly<{
  terms: OrderTerms
  addresses: Readonly<Record<string, string>>
  channel: string
  sequence: string
  windows: PlanWindows
  memo: string
}>
export type ApprovalProbe = Readonly<{
  unsignedXdr: string
  signedXdr: string
  expectedBodyHash: string
  signerAddress: string
}>
export type ApprovalVerdict =
  | Readonly<{ ok: true; signatureBase64: string }>
  | Readonly<{ ok: false; reason: 'body_mismatch' | 'bad_signature' | 'malformed' }>
export type SubmitOutcome =
  | Readonly<{ kind: 'settled'; transactionHash: string; ledgerSequence: number }>
  | Readonly<{ kind: 'included_failure'; transactionHash: string; detail: string }>
  | Readonly<{ kind: 'rejected'; detail: string }>
  | Readonly<{ kind: 'unresolved'; detail: string }>
export type LookupOutcome =
  | Readonly<{ kind: 'settled'; transactionHash: string; ledgerSequence: number }>
  | Readonly<{ kind: 'included_failure'; transactionHash: string; detail: string }>
  | Readonly<{ kind: 'absent' }>
  | Readonly<{ kind: 'unresolved'; detail: string }>
export type CreditFacts = Readonly<{
  succeeded: boolean
  ledgerSequence: number
  credits: readonly Credit[]
}>
export type RefundVerdict =
  | Readonly<{ ok: true; bodyHash: string; credits: readonly Credit[] }>
  | Readonly<{ ok: false; reason: 'malformed' | 'not_a_refund' | 'bad_signature' }>

export type QuoteProbe = Readonly<{
  sourceAsset: AssetRef
  targetAsset: AssetRef
  targetAmount: string
  sourceAddress: string
}>
export type QuoteReading =
  | Readonly<{ kind: 'quoted'; sourceAmount: string }>
  | Readonly<{ kind: 'unavailable'; detail: string }>

export type ReadinessProbe = Readonly<{
  destination: string
  targetAsset: AssetRef
  legs: readonly PaymentLeg[]
  addresses: Readonly<Record<string, string>>
}>
export type Readiness = Readonly<{ spendable: boolean; recipientsReady: boolean }>

export type LedgerStatus = Readonly<{
  ledgerTimeSeconds: number
  ledgerFresh: boolean
  // Absent while the channel account does not exist on the ledger yet.
  channelSequence: string | undefined
}>

export type RefundBuild = Readonly<{
  merchant: string
  asset: AssetRef
  payouts: readonly Readonly<{ destination: string; amount: string }>[]
  memo: string
  validSeconds: number
}>
export type BuiltRefund = Readonly<{ bodyHash: string; unsignedXdr: string }>

export type LedgerPort = Readonly<{
  network: StellarNetwork
  networkPassphrase: string
  channelAddress: string
  orderChannel: (orderId: string) => string
  // Checks the checksum too, so a mistyped character is caught.
  validAddress: (address: string) => boolean
  status: (channel: string) => Promise<LedgerStatus>
  buildPlans: (request: BuildRequest) => Promise<readonly BuiltPlan[]>
  verifyApproval: (probe: ApprovalProbe) => Promise<ApprovalVerdict>
  assemble: (unsignedXdr: string, signatures: readonly string[], orderId: string) => Promise<string>
  bodyHash: (unsignedXdr: string) => Promise<string>
  submit: (signedXdr: string) => Promise<SubmitOutcome>
  lookup: (transactionHash: string) => Promise<LookupOutcome>
  credits: (transactionHash: string) => Promise<CreditFacts | undefined>
  readiness: (probe: ReadinessProbe) => Promise<Readiness>
  quote: (probe: QuoteProbe) => Promise<QuoteReading>
  buildRefund: (request: RefundBuild) => Promise<BuiltRefund>
  verifyRefund: (signedXdr: string, merchant: string) => Promise<RefundVerdict>
  canReceive: (address: string, asset: AssetRef) => Promise<boolean>
}>

export type Store = Readonly<{
  createOrder: (
    order: OrderRecord,
    participants: readonly ParticipantRecord[],
    invites: readonly InviteRecord[],
  ) => Promise<'created' | 'conflict'>
  // Replaces the code of every seat nobody took yet and names those seats.
  reissueInvites: (
    orderId: string,
    invites: readonly Pick<InviteRecord, 'participantId' | 'codeDigest'>[],
  ) => Promise<readonly string[]>
  readSnapshot: (orderId: string) => Promise<OrderSnapshot | undefined>
  findOrderByBooking: (merchantId: string, bookingRef: string) => Promise<OrderRecord | undefined>
  findInvite: (codeDigest: string) => Promise<InviteRecord | undefined>
  redeemInvite: (codeDigest: string, atSeconds: number) => Promise<InviteRecord | undefined>
  // False once an attempt is live, because its plans already name the previous address.
  setParticipantAddress: (
    orderId: string,
    participantId: string,
    address: string,
  ) => Promise<boolean>
  expireLapsedAttempts: (channel: string, ledgerTimeSeconds: number) => Promise<void>
  openAttempt: (
    attempt: AttemptRecord,
    plans: readonly PlanRecord[],
    expectedVersion: number,
  ) => Promise<'opened' | 'conflict' | 'stale'>
  saveApproval: (approval: ApprovalRecord) => Promise<'stored' | 'duplicate'>
  releaseForPublish: (
    attemptId: string,
    expectedVersion: number,
    job: PublishJob,
  ) => Promise<'queued' | 'conflict'>
  claimPublishJob: (orderId?: string) => Promise<PublishJob | undefined>
  // False when another publisher already moved this attempt towards the network.
  markSubmitting: (attemptId: string, expectedHash: string) => Promise<boolean>
  markStage: (attemptId: string, stage: AttemptStage) => Promise<void>
  settle: (settlement: SettlementRecord) => Promise<'settled' | 'duplicate'>
  readRefund: (orderId: string) => Promise<RefundRecord | undefined>
  openRefund: (orderId: string) => Promise<'opened' | 'exists'>
  // False when this order already has a refund on its way, or the hash belongs to another order.
  startRefund: (orderId: string, transactionHash: string) => Promise<boolean>
  markRefund: (
    orderId: string,
    state: RefundRecord['state'],
    transactionHash: string | undefined,
  ) => Promise<void>
  recordIdempotency: (
    actorId: string,
    operation: string,
    key: string,
    digest: string,
    resultRef: string,
  ) => Promise<Readonly<{ kind: 'fresh' | 'replay'; resultRef: string }> | 'conflict'>
}>

export type Notifier = Readonly<{ publish: (orderId: string, version: number) => void }>

// The band is a team decision, not a protocol rule, so it travels with the services.
export type Policy = Readonly<{ quoteToleranceBps: number }>

export type Services = Readonly<{
  policy: Policy
  clock: Clock
  ids: Ids
  ledger: LedgerPort
  store: Store
  notifier: Notifier
}>
