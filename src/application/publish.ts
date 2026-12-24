import { verifySettlement } from '../domain/receipt.ts'
import type { OrderSnapshot, PublishJob, Services } from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'
import { approvalsOf, planRecordOf } from './snapshot.ts'

export type PublishReport = Readonly<{
  orderId: string
  attemptId: string
  stage: 'SETTLED' | 'FAILED' | 'UNKNOWN'
  transactionHash: string | undefined
  detail: string
}>

async function prepareEnvelope(
  services: Services,
  snapshot: OrderSnapshot,
  job: PublishJob,
): Promise<Outcome<Readonly<{ signedXdr: string; expectedHash: string }>>> {
  const record = planRecordOf(snapshot, job.variant)
  if (!record) return fail('not_found', 'plan body is missing')
  const { channelAddress, orderChannel } = services.ledger
  const channel = snapshot.attempt?.channel
  if (channel !== channelAddress && channel !== orderChannel(job.orderId))
    return fail('not_ready', 'this server does not hold the fee channel key')
  const signatures = approvalsOf(snapshot, record).map((entry) => entry.signatureBase64)
  // The channel signs last so an incomplete payer set can never reach the network.
  const signedXdr = await services.ledger.assemble(record.unsignedXdr, signatures, job.orderId)
  const expectedHash = await services.ledger.bodyHash(record.unsignedXdr)
  if (expectedHash !== record.bodyHash) return fail('conflict', 'stored body hash drifted')
  return succeed({ signedXdr, expectedHash })
}

async function recordStage(
  services: Services,
  { orderId, attemptId }: PublishJob,
  stage: 'FAILED' | 'UNKNOWN',
  detail: string,
  transactionHash?: string,
): Promise<PublishReport> {
  await services.store.markStage(attemptId, stage)
  return { orderId, attemptId, stage, transactionHash, detail }
}

async function closeOut(
  services: Services,
  job: PublishJob,
  transactionHash: string,
  ledgerSequence: number,
): Promise<PublishReport> {
  const { orderId, attemptId, variant } = job
  const snapshot = await services.store.readSnapshot(orderId)
  if (!snapshot)
    return { orderId, attemptId, stage: 'UNKNOWN', transactionHash, detail: 'order vanished' }
  const hold = (detail: string) => recordStage(services, job, 'UNKNOWN', detail, transactionHash)
  const facts = await services.ledger.credits(transactionHash)
  if (!facts || facts.ledgerSequence !== ledgerSequence)
    return hold('missing or conflicting ledger record')
  const check = verifySettlement(snapshot.order.terms, {
    network: services.ledger.network,
    variant,
    succeeded: facts.succeeded,
    transactionHash,
    ledgerSequence,
    credits: facts.credits,
  })
  if (!check.ok) return hold(check.reason)
  await services.store.settle({
    orderId,
    attemptId,
    variant,
    transactionHash: check.transactionHash,
    ledgerSequence: check.ledgerSequence,
    creditedAmount: snapshot.order.terms.targetTotalAmount,
  })
  services.notifier.publish(orderId, snapshot.order.version + 1)
  return { orderId, attemptId, stage: 'SETTLED', transactionHash, detail: 'verified credit' }
}

// A release request names its own order, so it never spends its turn on another merchant's job.
export async function publishStep(
  services: Services,
  orderId?: string,
): Promise<PublishReport | undefined> {
  const job = await services.store.claimPublishJob(orderId)
  if (!job) return undefined
  const snapshot = await services.store.readSnapshot(job.orderId)
  if (!snapshot?.attempt) return undefined
  const prepared = await prepareEnvelope(services, snapshot, job)
  if (!prepared.ok) return recordStage(services, job, 'FAILED', prepared.detail)
  const { expectedHash, signedXdr } = prepared.value
  // The expected hash is persisted before the first byte leaves, so a crash is reconcilable.
  if (!(await services.store.markSubmitting(job.attemptId, expectedHash))) return undefined
  const outcome = await services.ledger.submit(signedXdr)
  if ('transactionHash' in outcome && outcome.transactionHash !== expectedHash)
    return recordStage(services, job, 'UNKNOWN', 'unexpected transaction hash', expectedHash)
  switch (outcome.kind) {
    case 'settled':
      return closeOut(services, job, outcome.transactionHash, outcome.ledgerSequence)
    case 'included_failure':
      return recordStage(services, job, 'FAILED', outcome.detail, outcome.transactionHash)
    case 'rejected':
      return recordStage(services, job, 'FAILED', outcome.detail)
    case 'unresolved':
      return recordStage(services, job, 'UNKNOWN', outcome.detail, expectedHash)
  }
}

export async function reconcile(
  services: Services,
  orderId: string,
): Promise<PublishReport | undefined> {
  const snapshot = await services.store.readSnapshot(orderId)
  const attempt = snapshot?.attempt
  if (!snapshot || !attempt?.expectedHash) return undefined
  if (attempt.stage !== 'UNKNOWN' && attempt.stage !== 'SUBMITTED') return undefined
  const { expectedHash, id: attemptId } = attempt
  const job: PublishJob = {
    attemptId,
    orderId,
    variant: snapshot.order.releasedVariant ?? 'A',
    dedupeKey: `reconcile:${attemptId}`,
  }
  const found = await services.ledger.lookup(expectedHash)
  if ('transactionHash' in found && found.transactionHash !== expectedHash)
    return recordStage(services, job, 'UNKNOWN', 'unexpected transaction hash', expectedHash)
  if (found.kind === 'settled')
    return closeOut(services, job, found.transactionHash, found.ledgerSequence)
  if (found.kind === 'included_failure')
    return recordStage(services, job, 'FAILED', found.detail, found.transactionHash)
  // Absence is not failure while the body can still be included, so the channel stays locked.
  return {
    orderId,
    attemptId,
    stage: 'UNKNOWN',
    transactionHash: expectedHash,
    detail: found.kind,
  }
}

// Finishes a release the host interrupted, or re-reads one that already reached the network.
export async function recover(
  services: Services,
  orderId: string,
): Promise<PublishReport | undefined> {
  const snapshot = await services.store.readSnapshot(orderId)
  return snapshot?.attempt?.stage === 'SIGNING'
    ? publishStep(services, orderId)
    : reconcile(services, orderId)
}
