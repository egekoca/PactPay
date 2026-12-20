export type Plan = 'A' | 'B'
export type NetworkFact = 'unused' | 'unresolved' | 'included_failure' | 'paid'
export type PlanFacts = Readonly<{
  termsMatch: boolean
  signedByAllPayers: boolean
  quoteValid: boolean
  spendable: boolean
  recipientsReady: boolean
}>
export type Context = Readonly<{
  fact: NetworkFact
  cancelled: boolean
  ledgerTime: number
  primaryEnd: number
  backupEnd: number
  ledgerFresh: boolean
  sourceSequenceMatches: boolean
  backupEnabled: boolean
  backupReleasedByMerchant: boolean
  inventoryHeld: boolean
  A: PlanFacts
  B: PlanFacts
}>
export type Decision =
  | { action: 'prepare_channel_signature'; plan: Plan }
  | { action: 'stop'; reason: 'paid' | 'cancelled' | 'expired' | 'invalid_clock' | 'invalid_terms' }
  | { action: 'wait'; reason: 'reconcile' | 'payer_signatures' | 'merchant_release' | 'inventory' }
  | { action: 'rebuild'; reason: 'consumed' | 'stale_quote' | 'not_payable' }

function validWindow({ ledgerTime, primaryEnd, backupEnd }: Context): boolean {
  const valid = [ledgerTime, primaryEnd, backupEnd].every(
    (seconds) => Number.isSafeInteger(seconds) && seconds > 0,
  )
  return valid && primaryEnd < backupEnd
}

function selectPlan(context: Context): Plan | undefined {
  if (context.ledgerTime <= context.primaryEnd) return 'A'
  if (context.backupEnabled && context.ledgerTime <= context.backupEnd) return 'B'
  return undefined
}

function reviewPlan(context: Context, plan: Plan): Decision {
  const facts = context[plan]
  if (!facts.termsMatch) return { action: 'stop', reason: 'invalid_terms' }
  if (!facts.signedByAllPayers) return { action: 'wait', reason: 'payer_signatures' }
  if (!context.inventoryHeld) return { action: 'wait', reason: 'inventory' }
  if (plan === 'B' && !context.backupReleasedByMerchant) {
    return { action: 'wait', reason: 'merchant_release' }
  }
  if (!facts.quoteValid) return { action: 'rebuild', reason: 'stale_quote' }
  if (!facts.spendable || !facts.recipientsReady) {
    return { action: 'rebuild', reason: 'not_payable' }
  }
  return { action: 'prepare_channel_signature', plan }
}

export function decide(context: Context): Decision {
  if (context.fact === 'paid') return { action: 'stop', reason: 'paid' }
  // A timeout or a changed sequence cannot establish whether the merchant was paid.
  if (!context.ledgerFresh || context.fact === 'unresolved') {
    return { action: 'wait', reason: 'reconcile' }
  }
  if (
    context.fact !== 'included_failure' &&
    (context.fact !== 'unused' || !context.sourceSequenceMatches)
  ) {
    return { action: 'wait', reason: 'reconcile' }
  }
  if (context.cancelled) return { action: 'stop', reason: 'cancelled' }
  if (!validWindow(context)) return { action: 'stop', reason: 'invalid_clock' }
  const plan = selectPlan(context)
  if (!plan) return { action: 'stop', reason: 'expired' }
  if (context.fact === 'included_failure') return { action: 'rebuild', reason: 'consumed' }
  return reviewPlan(context, plan)
}
