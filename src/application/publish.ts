import { verifySettlement } from '../domain/receipt.ts'
import type { OrderSnapshot, PublishJob, Services } from './ports.ts'
import { fail, type Outcome, succeed } from './result.ts'

export type PublishReport = Readonly<{
  attemptId: string
  stage: 'SETTLED' | 'FAILED' | 'UNKNOWN'
  transactionHash: string | undefined
  detail: string
}>

async function envelope(
  services: Services,
  snapshot: OrderSnapshot,
  job: PublishJob,
): Promise<Outcome<Readonly<{ signedXdr: string; expectedHash: string }>>> {
  const record = snapshot.plans.find((entry) => entry.variant === job.variant)
  if (!record) return fail('not_found', 'plan body is missing')
  const signatures = snapshot.approvals
    .filter((entry) => entry.variant === job.variant && entry.bodyHash === record.bodyHash)
    .map((entry) => entry.signatureBase64)
  // The channel signs last so an incomplete payer set can never reach the network.
  const signedXdr = await services.ledger.assemble(record.unsignedXdr, signatures, job.orderId)
  const expectedHash = await services.ledger.bodyHash(record.unsignedXdr)
  if (expectedHash !== record.bodyHash) return fail('conflict', 'stored body hash drifted')
  return succeed({ signedXdr, expectedHash })
}

async function holdForReconciliation(
  services: Services,
  attemptId: string,
  transactionHash: string,
  detail: string,
): Promise<PublishReport> {
  await services.store.markStage(attemptId, 'UNKNOWN')
  return { attemptId, stage: 'UNKNOWN', transactionHash, detail }
}

async function closeOut(
  services: Services,
  job: PublishJob,
  transactionHash: string,
  ledgerSequence: number,
): Promise<PublishReport> {
  const snapshot = await services.store.readSnapshot(job.orderId)
  if (!snapshot)
    return { attemptId: job.attemptId, stage: 'UNKNOWN', transactionHash, detail: 'order vanished' }
  const facts = await services.ledger.credits(transactionHash)
  if (!facts || facts.ledgerSequence !== ledgerSequence) {
    return holdForReconciliation(
      services,
      job.attemptId,
      transactionHash,
      'missing or conflicting ledger record',
    )
  }
  const check = verifySettlement(snapshot.order.terms, {
    network: services.ledger.network,
    variant: job.variant,
    succeeded: facts.succeeded,
    transactionHash,
    ledgerSequence,
    credits: facts.credits,
  })
  if (!check.ok)
    return holdForReconciliation(services, job.attemptId, transactionHash, check.reason)
  await services.store.settle({
    orderId: job.orderId,
    attemptId: job.attemptId,
    variant: job.variant,
    transactionHash: check.transactionHash,
    ledgerSequence: check.ledgerSequence,
    creditedAmount: snapshot.order.terms.targetTotalAmount,
  })
  services.notifier.publish(job.orderId, snapshot.order.version + 1)
  return { attemptId: job.attemptId, stage: 'SETTLED', transactionHash, detail: 'verified credit' }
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
  const prepared = await envelope(services, snapshot, job)
  if (!prepared.ok) {
    await services.store.markStage(job.attemptId, 'FAILED')
    return {
      attemptId: job.attemptId,
      stage: 'FAILED',
      transactionHash: undefined,
      detail: prepared.detail,
    }
  }
  // The expected hash is persisted before the first byte leaves, so a crash is reconcilable.
  await services.store.markSubmitting(job.attemptId, prepared.value.expectedHash)
  const outcome = await services.ledger.submit(prepared.value.signedXdr)
  if ('transactionHash' in outcome && outcome.transactionHash !== prepared.value.expectedHash)
    return holdForReconciliation(
      services,
      job.attemptId,
      prepared.value.expectedHash,
      'unexpected transaction hash',
    )
  if (outcome.kind === 'settled') {
    return closeOut(services, job, outcome.transactionHash, outcome.ledgerSequence)
  }
  if (outcome.kind === 'included_failure') {
    await services.store.markStage(job.attemptId, 'FAILED')
    return {
      attemptId: job.attemptId,
      stage: 'FAILED',
      transactionHash: outcome.transactionHash,
      detail: outcome.detail,
    }
  }
  if (outcome.kind === 'rejected') {
    await services.store.markStage(job.attemptId, 'FAILED')
    return {
      attemptId: job.attemptId,
      stage: 'FAILED',
      transactionHash: undefined,
      detail: outcome.detail,
    }
  }
  return holdForReconciliation(services, job.attemptId, prepared.value.expectedHash, outcome.detail)
}

export async function reconcile(
  services: Services,
  orderId: string,
): Promise<PublishReport | undefined> {
  const snapshot = await services.store.readSnapshot(orderId)
  const attempt = snapshot?.attempt
  if (!snapshot || !attempt?.expectedHash) return undefined
  if (attempt.stage !== 'UNKNOWN' && attempt.stage !== 'SUBMITTED') return undefined
  const found = await services.ledger.lookup(attempt.expectedHash)
  if ('transactionHash' in found && found.transactionHash !== attempt.expectedHash)
    return holdForReconciliation(
      services,
      attempt.id,
      attempt.expectedHash,
      'unexpected transaction hash',
    )
  const job: PublishJob = {
    attemptId: attempt.id,
    orderId,
    variant: snapshot.order.releasedVariant ?? 'A',
    dedupeKey: `reconcile:${attempt.id}`,
  }
  if (found.kind === 'settled')
    return closeOut(services, job, found.transactionHash, found.ledgerSequence)
  if (found.kind === 'included_failure') {
    await services.store.markStage(attempt.id, 'FAILED')
    return {
      attemptId: attempt.id,
      stage: 'FAILED',
      transactionHash: found.transactionHash,
      detail: found.detail,
    }
  }
  // Absence is not failure while the body can still be included, so the channel stays locked.
  return {
    attemptId: attempt.id,
    stage: 'UNKNOWN',
    transactionHash: attempt.expectedHash,
    detail: found.kind,
  }
}
