import { Account, Asset, Memo, Operation, TransactionBuilder } from '@stellar/stellar-sdk'
import type { BuildRequest, BuiltPlan, BuiltRefund, RefundBuild } from '../../application/ports.ts'
import { type AssetRef, isNativeAsset, sameAsset } from '../../domain/asset.ts'
import type { PaymentLeg, PlanTerms } from '../../domain/terms.ts'
import type { StellarConfig } from './config.ts'
import { toHex } from './hex.ts'

type TimeBounds = Readonly<{ minTime: number; maxTime: number }>

const memoByteLimit = 28

export function fromAsset(asset: Asset, network: AssetRef['network']): AssetRef {
  return asset.isNative()
    ? { network, code: 'XLM', issuer: undefined }
    : { network, code: asset.getCode(), issuer: asset.getIssuer() }
}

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

// The SDK increments the account sequence while building, so the account starts one step below.
function openTransaction(
  source: string,
  sequence: string,
  bounds: TimeBounds,
  config: StellarConfig,
): TransactionBuilder {
  const previous = (BigInt(sequence) - 1n).toString()
  return new TransactionBuilder(new Account(source, previous), {
    networkPassphrase: config.networkPassphrase,
    fee: config.baseFeeStroops,
    timebounds: { minTime: String(bounds.minTime), maxTime: String(bounds.maxTime) },
  })
}

function freeze(
  builder: TransactionBuilder,
  memo: string,
): Readonly<{ bodyHash: string; unsignedXdr: string }> {
  const transaction = builder.addMemo(Memo.text(memo.slice(0, memoByteLimit))).build()
  return { bodyHash: toHex(transaction.hash()), unsignedXdr: transaction.toXDR() }
}

function buildPlan(
  plan: PlanTerms,
  request: BuildRequest,
  config: StellarConfig,
  bounds: TimeBounds,
): BuiltPlan {
  const builder = openTransaction(request.channel, request.sequence, bounds, config)
  for (const leg of plan.legs)
    builder.addOperation(legOperation(leg, request, request.terms.targetAsset))
  return {
    variant: plan.variant,
    ...freeze(builder, request.memo),
    quoteUntilSeconds: plan.legs.some((leg) => leg.sourceMaxAmount) ? bounds.maxTime : undefined,
    legs: plan.legs,
  }
}

export function buildPlans(request: BuildRequest, config: StellarConfig): readonly BuiltPlan[] {
  const { windows } = request
  return request.terms.plans.map((plan) =>
    buildPlan(
      plan,
      request,
      config,
      plan.variant === 'A'
        ? { minTime: windows.primaryStartSeconds, maxTime: windows.primaryEndSeconds }
        : { minTime: windows.backupStartSeconds, maxTime: windows.backupEndSeconds },
    ),
  )
}

export function buildRefundBody(
  request: RefundBuild,
  config: StellarConfig,
  sequence: string,
): BuiltRefund {
  const bounds = { minTime: 0, maxTime: request.validSeconds }
  const builder = openTransaction(request.merchant, sequence, bounds, config)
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
  return freeze(builder, request.memo)
}
