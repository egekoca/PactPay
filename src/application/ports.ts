import type { AssetRef, StellarNetwork } from '../domain/asset.ts'
import type { AttemptStage, OrderStatus } from '../domain/lifecycle.ts'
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
}>
export type ApprovalRecord = Readonly<{
  attemptId: string
  variant: PlanVariant
  bodyHash: string
  participantId: string
  signerAddress: string
  signatureBase64: string
}>
export type SettlementRecord = Readonly<{
  orderId: string
  attemptId: string
  variant: PlanVariant
  transactionHash: string
  ledgerSequence: number
  creditedAmount: string
}>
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
  settlement: SettlementRecord | undefined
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
  credits: readonly Readonly<{ destination: string; asset: AssetRef; amount: string }>[]
}>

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
  channelSequence: string
}>

export type LedgerPort = Readonly<{
  network: StellarNetwork
  networkPassphrase: string
  channelAddress: string
  status: () => Promise<LedgerStatus>
  buildPlans: (request: BuildRequest) => Promise<readonly BuiltPlan[]>
  verifyApproval: (probe: ApprovalProbe) => Promise<ApprovalVerdict>
  assemble: (unsignedXdr: string, signatures: readonly string[]) => Promise<string>
  bodyHash: (unsignedXdr: string) => Promise<string>
  submit: (signedXdr: string) => Promise<SubmitOutcome>
  lookup: (transactionHash: string) => Promise<LookupOutcome>
  credits: (transactionHash: string) => Promise<CreditFacts | undefined>
  readiness: (probe: ReadinessProbe) => Promise<Readiness>
}>

export type Store = Readonly<{
  createOrder: (
    order: OrderRecord,
    participants: readonly ParticipantRecord[],
    invites: readonly InviteRecord[],
  ) => Promise<void>
  readSnapshot: (orderId: string) => Promise<OrderSnapshot | undefined>
  findOrderByBooking: (merchantId: string, bookingRef: string) => Promise<OrderRecord | undefined>
  findInvite: (codeDigest: string) => Promise<InviteRecord | undefined>
  redeemInvite: (codeDigest: string, atSeconds: number) => Promise<InviteRecord | undefined>
  setParticipantAddress: (orderId: string, participantId: string, address: string) => Promise<void>
  openAttempt: (attempt: AttemptRecord, plans: readonly PlanRecord[]) => Promise<void>
  saveApproval: (approval: ApprovalRecord) => Promise<'stored' | 'duplicate'>
  releaseForPublish: (
    attemptId: string,
    expectedVersion: number,
    job: PublishJob,
  ) => Promise<'queued' | 'conflict'>
  claimPublishJob: () => Promise<PublishJob | undefined>
  markSubmitting: (attemptId: string, expectedHash: string) => Promise<void>
  markStage: (attemptId: string, stage: AttemptStage) => Promise<void>
  settle: (settlement: SettlementRecord) => Promise<'settled' | 'duplicate'>
  recordIdempotency: (
    actorId: string,
    operation: string,
    key: string,
    digest: string,
    resultRef: string,
  ) => Promise<Readonly<{ kind: 'fresh' | 'replay'; resultRef: string }> | 'conflict'>
}>

export type Notifier = Readonly<{ publish: (orderId: string, version: number) => void }>

export type Services = Readonly<{
  clock: Clock
  ids: Ids
  ledger: LedgerPort
  store: Store
  notifier: Notifier
}>
