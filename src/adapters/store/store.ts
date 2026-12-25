import type {
  ApprovalRecord,
  AttemptRecord,
  InviteRecord,
  OrderRecord,
  OrderSnapshot,
  ParticipantRecord,
  PlanRecord,
  PublishJob,
  RefundRecord,
  SettlementRecord,
  Store,
} from '../../application/ports.ts'
import { attemptStageSchema } from '../../contracts/view.ts'
import { parseUnits } from '../../domain/amount.ts'
import { isNativeAsset } from '../../domain/asset.ts'
import { type AttemptStage, attemptMoveAllowed } from '../../domain/lifecycle.ts'
import {
  toApproval,
  toAttempt,
  toInvite,
  toOrder,
  toParticipant,
  toPlan,
  toPublishJob,
  toRefund,
  toSettlement,
} from './rows.ts'
import { isUniqueViolation, type Sql } from './sql.ts'

async function insertOrder(tx: Sql, order: OrderRecord): Promise<void> {
  const asset = order.terms.targetAsset
  await tx.query(
    `INSERT INTO orders (id,merchant_id,booking_ref,destination,target_code,target_issuer,
       total_units,terms,status,version,primary_hold_seconds,backup_hold_seconds,
       released_variant,inventory_held)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NULL,$13)`,
    [
      order.id,
      order.merchantId,
      order.bookingRef,
      order.terms.destination,
      asset.code,
      isNativeAsset(asset) ? 'native' : (asset.issuer ?? ''),
      parseUnits(order.terms.targetTotalAmount).toString(),
      JSON.stringify(order.terms),
      order.status,
      order.version,
      order.primaryHoldSeconds,
      order.backupHoldSeconds,
      order.inventoryHeld,
    ],
  )
}

async function readParts(sql: Sql, orderId: string) {
  const [participants, attempts, settlement, refund] = await Promise.all([
    sql.query('SELECT * FROM participants WHERE order_id=$1 ORDER BY participant_id', [orderId]),
    sql.query('SELECT * FROM attempts WHERE order_id=$1 ORDER BY revision DESC LIMIT 1', [orderId]),
    sql.query('SELECT * FROM settlements WHERE order_id=$1', [orderId]),
    sql.query('SELECT * FROM refunds WHERE order_id=$1', [orderId]),
  ])
  return { participants, attempts, settlement, refund }
}

async function loadSnapshot(sql: Sql, orderId: string): Promise<OrderSnapshot | undefined> {
  const orders = await sql.query('SELECT * FROM orders WHERE id=$1', [orderId])
  const orderRow = orders.rows[0]
  if (!orderRow) return undefined
  const { participants, attempts, settlement, refund } = await readParts(sql, orderId)
  const attemptRow = attempts.rows[0]
  const attempt = attemptRow ? toAttempt(attemptRow) : undefined
  const [plans, approvals] = attempt
    ? await Promise.all([
        sql.query('SELECT * FROM plans WHERE attempt_id=$1 ORDER BY variant', [attempt.id]),
        sql.query('SELECT * FROM approvals WHERE attempt_id=$1', [attempt.id]),
      ])
    : [{ rows: [] }, { rows: [] }]
  const settlementRow = settlement.rows[0]
  const refundRow = refund.rows[0]
  return {
    order: toOrder(orderRow),
    participants: participants.rows.map(toParticipant),
    attempt,
    plans: plans.rows.map(toPlan),
    approvals: approvals.rows.map(toApproval),
    settlement: settlementRow ? toSettlement(settlementRow) : undefined,
    refund: refundRow ? toRefund(refundRow) : undefined,
  }
}

const raiseVersion = (tx: Sql, orderId: string) =>
  tx.query('UPDATE orders SET version=version+1 WHERE id=$1', [orderId])

async function findOrder(
  sql: Sql,
  merchantId: string,
  bookingRef: string,
): Promise<OrderRecord | undefined> {
  const found = await sql.query('SELECT * FROM orders WHERE merchant_id=$1 AND booking_ref=$2', [
    merchantId,
    bookingRef,
  ])
  const row = found.rows[0]
  return row ? toOrder(row) : undefined
}

async function findInvite(sql: Sql, codeDigest: string): Promise<InviteRecord | undefined> {
  const found = await sql.query('SELECT * FROM invites WHERE code_digest=$1', [codeDigest])
  const row = found.rows[0]
  return row ? toInvite(row) : undefined
}

// A conditional update is the single-use gate; two parallel redemptions cannot both win.
async function claimInvite(
  sql: Sql,
  codeDigest: string,
  atSeconds: number,
): Promise<InviteRecord | undefined> {
  const claimed = await sql.query(
    `UPDATE invites SET redeemed_at_seconds=$2
     WHERE code_digest=$1 AND redeemed_at_seconds IS NULL RETURNING *`,
    [codeDigest, atSeconds],
  )
  const row = claimed.rows[0]
  return row ? toInvite(row) : undefined
}

export function createStore(sql: Sql): Store {
  return {
    readSnapshot: (orderId) => loadSnapshot(sql, orderId),
    createOrder: (order, participants, invites) => storeOrder(sql, order, participants, invites),
    reissueInvites: (orderId, invites) =>
      sql.transaction((tx) => replaceCodes(tx, orderId, invites)),
    findOrderByBooking: (merchantId, bookingRef) => findOrder(sql, merchantId, bookingRef),
    findInvite: (codeDigest) => findInvite(sql, codeDigest),
    redeemInvite: (codeDigest, atSeconds) => claimInvite(sql, codeDigest, atSeconds),
    setParticipantAddress: (orderId, participantId, address) =>
      sql.transaction((tx) => writeAddress(tx, orderId, participantId, address)),
    expireLapsedAttempts: (channel, ledgerTimeSeconds) =>
      expireLapsed(sql, channel, ledgerTimeSeconds),
    openAttempt: (attempt, plans, expectedVersion) =>
      storeAttempt(sql, attempt, plans, expectedVersion),
    saveApproval: (approval) => storeApproval(sql, approval),
    releaseForPublish: (attemptId, expectedVersion, job) =>
      sql.transaction((tx) => queuePublish(tx, attemptId, expectedVersion, job)),
    claimPublishJob: (orderId) => claimJob(sql, orderId),
    markSubmitting: async (attemptId, expectedHash) => {
      const moved = await sql.query(
        `UPDATE attempts SET expected_hash=$2, stage='SUBMITTED'
         WHERE id=$1 AND stage='SIGNING' RETURNING id`,
        [attemptId, expectedHash],
      )
      return moved.rows.length === 1
    },
    markStage: (attemptId, stage) => moveStage(sql, attemptId, stage),
    settle: (settlement) => recordSettlement(sql, settlement),
    readRefund: (orderId) => readRefund(sql, orderId),
    openRefund: (orderId) => openRefund(sql, orderId),
    startRefund: (orderId, transactionHash) => startRefund(sql, orderId, transactionHash),
    markRefund: (orderId, state, transactionHash) =>
      markRefund(sql, orderId, state, transactionHash),
    recordIdempotency: (actorId, operation, key, digest, resultRef) =>
      rememberRequest(sql, actorId, operation, key, digest, resultRef),
  }
}

async function storeOrder(
  sql: Sql,
  order: OrderRecord,
  participants: readonly ParticipantRecord[],
  invites: readonly InviteRecord[],
): Promise<'created' | 'conflict'> {
  try {
    return await sql.transaction(async (tx) => {
      await insertOrder(tx, order)
      await insertMembers(tx, participants, invites)
      return 'created' as const
    })
  } catch (error) {
    if (isUniqueViolation(error)) return 'conflict'
    throw error
  }
}

async function replaceCodes(
  tx: Sql,
  orderId: string,
  invites: Parameters<Store['reissueInvites']>[1],
): Promise<readonly string[]> {
  const reissued: string[] = []
  for (const { participantId, codeDigest } of invites) {
    const replaced = await tx.query(
      `UPDATE invites SET code_digest=$3
       WHERE order_id=$1 AND participant_id=$2 AND redeemed_at_seconds IS NULL
       RETURNING participant_id`,
      [orderId, participantId, codeDigest],
    )
    if (replaced.rows.length === 1) reissued.push(participantId)
  }
  return reissued
}

// Opening an attempt takes the same row lock, so an address and the plans that name it never cross.
async function lockVersion(tx: Sql, orderId: string): Promise<number | undefined> {
  const locked = await tx.query('SELECT version FROM orders WHERE id=$1 FOR UPDATE', [orderId])
  const row = locked.rows[0]
  return row && Number(row.version)
}

async function writeAddress(
  tx: Sql,
  orderId: string,
  participantId: string,
  address: string,
): Promise<boolean> {
  await lockVersion(tx, orderId)
  const written = await tx.query(
    `UPDATE participants SET address=$3 WHERE order_id=$1 AND participant_id=$2
       AND NOT EXISTS (SELECT 1 FROM attempts WHERE order_id=$1
         AND stage IN ('COLLECTING','SIGNING','SUBMITTED','UNKNOWN'))
     RETURNING participant_id`,
    [orderId, participantId, address],
  )
  if (written.rows.length !== 1) return false
  await raiseVersion(tx, orderId)
  return true
}

async function insertMembers(
  tx: Sql,
  participants: readonly ParticipantRecord[],
  invites: readonly InviteRecord[],
): Promise<void> {
  for (const participant of participants) {
    await tx.query('INSERT INTO participants VALUES ($1,$2,$3,$4)', [
      participant.orderId,
      participant.participantId,
      participant.displayName,
      participant.address ?? null,
    ])
  }
  for (const invite of invites) {
    await tx.query('INSERT INTO invites VALUES ($1,$2,$3,NULL)', [
      invite.codeDigest,
      invite.orderId,
      invite.participantId,
    ])
  }
}

// A COLLECTING attempt never received the channel signature. Past its last time bound the network
// can no longer include any body it offered, so its channel is free for the next booking.
async function expireLapsed(sql: Sql, channel: string, ledgerTimeSeconds: number): Promise<void> {
  await sql.query(
    `UPDATE attempts SET stage='EXPIRED' WHERE channel=$1 AND stage='COLLECTING' AND $2 >
       CASE WHEN EXISTS (SELECT 1 FROM plans WHERE attempt_id=attempts.id AND variant='B')
         THEN end_b ELSE end_a END`,
    [channel, ledgerTimeSeconds],
  )
}

async function storeAttempt(
  sql: Sql,
  attempt: AttemptRecord,
  plans: readonly PlanRecord[],
  expectedVersion: number,
): Promise<'opened' | 'conflict' | 'stale'> {
  try {
    return await sql.transaction(async (tx) => {
      if ((await lockVersion(tx, attempt.orderId)) !== expectedVersion) return 'stale' as const
      await insertAttempt(tx, attempt, plans)
      await raiseVersion(tx, attempt.orderId)
      return 'opened' as const
    })
  } catch (error) {
    if (isUniqueViolation(error)) return 'conflict'
    throw error
  }
}

async function insertAttempt(
  tx: Sql,
  attempt: AttemptRecord,
  plans: readonly PlanRecord[],
): Promise<void> {
  await tx.query(
    `INSERT INTO attempts (id,order_id,revision,network,channel,tx_seq,start_a,end_a,start_b,end_b,
       expected_hash,stage)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULL,$11)`,
    [
      attempt.id,
      attempt.orderId,
      attempt.revision,
      attempt.network,
      attempt.channel,
      attempt.sequence,
      attempt.windows.primaryStartSeconds,
      attempt.windows.primaryEndSeconds,
      attempt.windows.backupStartSeconds,
      attempt.windows.backupEndSeconds,
      attempt.stage,
    ],
  )
  for (const plan of plans) {
    await tx.query('INSERT INTO plans VALUES ($1,$2,$3,$4,$5,$6,$7)', [
      plan.attemptId,
      plan.variant,
      plan.bodyHash,
      plan.unsignedXdr,
      JSON.stringify(plan.legs),
      JSON.stringify(plan.references),
      plan.quoteUntilSeconds ?? null,
    ])
  }
}

async function storeApproval(sql: Sql, approval: ApprovalRecord): Promise<'stored' | 'duplicate'> {
  try {
    return await sql.transaction((tx) => writeApproval(tx, approval))
  } catch (error) {
    if (isUniqueViolation(error)) return 'duplicate'
    throw error
  }
}

async function writeApproval(tx: Sql, approval: ApprovalRecord): Promise<'stored' | 'duplicate'> {
  const written = await tx.query(
    `INSERT INTO approvals VALUES ($1,$2,$3,$4,$5,$6,now())
     ON CONFLICT (attempt_id,variant,participant_id) DO NOTHING RETURNING participant_id`,
    [
      approval.attemptId,
      approval.variant,
      approval.bodyHash,
      approval.participantId,
      approval.signerAddress,
      Buffer.from(approval.signatureBase64, 'utf8'),
    ],
  )
  if (written.rows.length !== 1) return 'duplicate'
  // Readers compare the order version, so a signature that left it unchanged would stay invisible.
  await tx.query(
    'UPDATE orders SET version=version+1 WHERE id=(SELECT order_id FROM attempts WHERE id=$1)',
    [approval.attemptId],
  )
  return 'stored'
}

async function queuePublish(
  tx: Sql,
  attemptId: string,
  expectedVersion: number,
  job: PublishJob,
): Promise<'queued' | 'conflict'> {
  if ((await lockVersion(tx, job.orderId)) !== expectedVersion) return 'conflict'
  const moved = await tx.query(
    "UPDATE attempts SET stage='SIGNING' WHERE id=$1 AND stage='COLLECTING' RETURNING id",
    [attemptId],
  )
  if (moved.rows.length !== 1) return 'conflict'
  const queued = await tx.query(
    `INSERT INTO publish_jobs VALUES ($1,$2,$3,$4,NULL,now())
     ON CONFLICT (dedupe_key) DO NOTHING RETURNING dedupe_key`,
    [job.dedupeKey, job.attemptId, job.orderId, job.variant],
  )
  if (queued.rows.length !== 1) return 'conflict'
  await tx.query('UPDATE orders SET released_variant=$2, version=version+1 WHERE id=$1', [
    job.orderId,
    job.variant,
  ])
  await tx.query(
    `INSERT INTO outbox (order_id,kind,dedupe_key,body)
     VALUES ($1,'order.released',$2,$3) ON CONFLICT (dedupe_key) DO NOTHING`,
    [
      job.orderId,
      `released:${job.attemptId}:${job.variant}`,
      JSON.stringify({ variant: job.variant }),
    ],
  )
  return 'queued'
}

// A host can stop between the claim and the broadcast. Such a claim lapses, and markSubmitting
// still lets only one publisher through.
async function claimJob(sql: Sql, orderId: string | undefined): Promise<PublishJob | undefined> {
  const claimed = await sql.query(
    `UPDATE publish_jobs SET claimed_at=now()
     WHERE dedupe_key = (
       SELECT job.dedupe_key FROM publish_jobs job JOIN attempts ON attempts.id=job.attempt_id
       WHERE (job.claimed_at IS NULL OR
              (attempts.stage='SIGNING' AND job.claimed_at < now() - interval '90 seconds'))
         AND ($1::uuid IS NULL OR job.order_id=$1::uuid)
       ORDER BY job.created_at LIMIT 1 FOR UPDATE OF job SKIP LOCKED)
     RETURNING *`,
    [orderId ?? null],
  )
  const row = claimed.rows[0]
  return row ? toPublishJob(row) : undefined
}

async function moveStage(sql: Sql, attemptId: string, stage: AttemptStage): Promise<void> {
  const found = await sql.query('SELECT stage FROM attempts WHERE id=$1', [attemptId])
  const row = found.rows[0]
  if (!row) return
  const from = attemptStageSchema.parse(row.stage)
  // The allowed move table lives in the domain so a worker cannot invent a transition.
  if (!attemptMoveAllowed(from, stage)) return
  await sql.query('UPDATE attempts SET stage=$2 WHERE id=$1 AND stage=$3', [attemptId, stage, from])
}

async function recordSettlement(
  sql: Sql,
  settlement: SettlementRecord,
): Promise<'settled' | 'duplicate'> {
  try {
    return await sql.transaction(async (tx) => {
      await tx.query("UPDATE attempts SET stage='SETTLED' WHERE id=$1", [settlement.attemptId])
      await tx.query('INSERT INTO settlements VALUES ($1,$2,$3,$4,$5,$6,now())', [
        settlement.orderId,
        settlement.attemptId,
        settlement.variant,
        settlement.transactionHash,
        settlement.ledgerSequence,
        parseUnits(settlement.creditedAmount).toString(),
      ])
      await tx.query("UPDATE orders SET status='PAID', version=version+1 WHERE id=$1", [
        settlement.orderId,
      ])
      await tx.query(
        `INSERT INTO outbox (order_id,kind,dedupe_key,body)
         VALUES ($1,'order.settled',$2,$3) ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          settlement.orderId,
          `settled:${settlement.orderId}`,
          JSON.stringify({ transactionHash: settlement.transactionHash }),
        ],
      )
      await tx.query('DELETE FROM publish_jobs WHERE attempt_id=$1', [settlement.attemptId])
      return 'settled' as const
    })
  } catch (error) {
    if (isUniqueViolation(error)) return 'duplicate'
    throw error
  }
}

async function readRefund(sql: Sql, orderId: string): Promise<RefundRecord | undefined> {
  const found = await sql.query('SELECT * FROM refunds WHERE order_id=$1', [orderId])
  const row = found.rows[0]
  return row ? toRefund(row) : undefined
}

// One refund row per order. A repeated request never opens a second payout.
async function openRefund(sql: Sql, orderId: string): Promise<'opened' | 'exists'> {
  const written = await sql.query(
    `INSERT INTO refunds VALUES ($1,NULL,'REQUESTED')
     ON CONFLICT (order_id) DO NOTHING RETURNING order_id`,
    [orderId],
  )
  return written.rows.length === 1 ? 'opened' : 'exists'
}

async function startRefund(sql: Sql, orderId: string, transactionHash: string): Promise<boolean> {
  try {
    const started = await sql.query(
      `UPDATE refunds SET state='SUBMITTED', tx_hash=$2
       WHERE order_id=$1 AND state IN ('REQUESTED','FAILED') RETURNING order_id`,
      [orderId, transactionHash],
    )
    return started.rows.length === 1
  } catch (error) {
    if (isUniqueViolation(error)) return false
    throw error
  }
}

async function markRefund(
  sql: Sql,
  orderId: string,
  state: RefundRecord['state'],
  transactionHash: string | undefined,
): Promise<void> {
  await sql.query('UPDATE refunds SET state=$2, tx_hash=COALESCE($3,tx_hash) WHERE order_id=$1', [
    orderId,
    state,
    transactionHash ?? null,
  ])
}

async function rememberRequest(
  sql: Sql,
  actorId: string,
  operation: string,
  key: string,
  digest: string,
  resultRef: string,
): Promise<Readonly<{ kind: 'fresh' | 'replay'; resultRef: string }> | 'conflict'> {
  const written = await sql.query(
    `INSERT INTO requests VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (actor_id,operation,idempotency_key) DO NOTHING RETURNING result_ref`,
    [actorId, operation, key, digest, resultRef],
  )
  if (written.rows.length === 1) return { kind: 'fresh', resultRef }
  const existing = await sql.query(
    'SELECT request_digest,result_ref FROM requests WHERE actor_id=$1 AND operation=$2 AND idempotency_key=$3',
    [actorId, operation, key],
  )
  const row = existing.rows[0]
  if (!row) return 'conflict'
  // Same key with a different body is a conflict, never a silent replay of the old answer.
  if (String(row.request_digest) !== digest) return 'conflict'
  return { kind: 'replay', resultRef: String(row.result_ref ?? '') }
}
