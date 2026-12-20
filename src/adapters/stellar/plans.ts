import { Account, Asset, Memo, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
import type { BuildRequest, BuiltPlan, RefundBuild } from '../../application/ports.ts'

type BuildRefundRequest = RefundBuild

import type { AssetRef } from '../../domain/asset.ts'
import { isNativeAsset, sameAsset } from '../../domain/asset.ts'
import type { PaymentLeg, PlanTerms } from '../../domain/terms.ts'
import type { StellarConfig } from './config.ts'
import { toHex } from './hex.ts'

export function toAsset(ref: AssetRef): Asset {
  return isNativeAsset(ref) ? Asset.native() : new Asset(ref.code, ref.issuer ?? '')
}

function legOperation(leg: PaymentLeg, request: BuildRequest, target: AssetRef) {
  const source = request.addresses[leg.payerId]
  if (!source) throw new Error('MISSING_ADDRESS')
  const destination = request.terms.destination
  if (sameAsset(leg.sourceAsset, target)) {
    return Operation.payment({
      source,
      destination,
      asset: toAsset(target),
      amount: leg.targetAmount,
    })
  }
  return Operation.pathPaymentStrictReceive({
    source,
    destination,
    sendAsset: toAsset(leg.sourceAsset),
    // sendMax is the only cap the network enforces once the payer has signed.
    sendMax: leg.sourceMaxAmount ?? '0',
    destAsset: toAsset(target),
    destAmount: leg.targetAmount,
    path: [],
  })
}

function buildOne(
  plan: PlanTerms,
  request: BuildRequest,
  config: StellarConfig,
  bounds: Readonly<{ minTime: number; maxTime: number }>,
): BuiltPlan {
  const previous = (BigInt(request.sequence) - 1n).toString()
  const builder = new TransactionBuilder(new Account(request.channel, previous), {
    networkPassphrase: config.networkPassphrase,
    fee: config.baseFeeStroops,
    timebounds: { minTime: String(bounds.minTime), maxTime: String(bounds.maxTime) },
  })
  for (const leg of plan.legs)
    builder.addOperation(legOperation(leg, request, request.terms.targetAsset))
  const transaction = builder.addMemo(Memo.text(request.memo.slice(0, 28))).build()
  return {
    variant: plan.variant,
    bodyHash: toHex(transaction.hash()),
    unsignedXdr: transaction.toXDR(),
    quoteUntilSeconds: plan.legs.some((leg) => leg.sourceMaxAmount) ? bounds.maxTime : undefined,
    legs: plan.legs,
  }
}

export function buildRefundBody(
  request: BuildRefundRequest,
  config: StellarConfig,
  sequence: string,
): Readonly<{ bodyHash: string; unsignedXdr: string }> {
  const previous = (BigInt(sequence) - 1n).toString()
  const builder = new TransactionBuilder(new Account(request.merchant, previous), {
    networkPassphrase: config.networkPassphrase,
    fee: config.baseFeeStroops,
    timebounds: { minTime: '0', maxTime: String(request.validSeconds) },
  })
  for (const payout of request.payouts) {
    builder.addOperation(
      Operation.payment({
        source: request.merchant,
        destination: payout.destination,
        asset: toAsset(request.asset),
        amount: payout.amount,
      }),
    )
  }
  const transaction = builder.addMemo(Memo.text(request.memo.slice(0, 28))).build()
  return { bodyHash: toHex(transaction.hash()), unsignedXdr: transaction.toXDR() }
}

export function buildPlans(request: BuildRequest, config: StellarConfig): readonly BuiltPlan[] {
  const { windows } = request
  return request.terms.plans.map((plan) =>
    buildOne(
      plan,
      request,
      config,
      plan.variant === 'A'
        ? { minTime: windows.primaryStartSeconds, maxTime: windows.primaryEndSeconds }
        : { minTime: windows.backupStartSeconds, maxTime: windows.backupEndSeconds },
    ),
  )
}
