import type { ApiFailure } from './api.ts'
import type { Phrases } from './copy.ts'

const byDetail: Readonly<Record<string, keyof Phrases>> = {
  'wait:payer_signatures': 'needSignatures',
  'wait:reconcile': 'networkBusy',
  'wait:inventory': 'notYetPlanB',
  'wait:merchant_release': 'notYetPlanB',
  'only plan A is eligible right now': 'notYetPlanB',
  'only plan B is eligible right now': 'planAClosed',
  'stop:expired': 'plansExpired',
  'stop:paid': 'alreadyPaid',
  'rebuild:not_payable': 'notPayable',
  'rebuild:stale_quote': 'staleQuote',
  total_amount: 'checkFields',
  destination: 'checkFields',
  issuer: 'checkFields',
  'the order changed while plans were built': 'orderChanged',
  leg_amount: 'checkFields',
  'fee channel is not funded yet': 'networkBusy',
}
const byCode: Readonly<Record<string, keyof Phrases>> = {
  offline: 'offline',
  too_many_requests: 'slowDown',
  internal: 'serverFault',
  unknown: 'serverFault',
  invalid_body: 'checkFields',
  bad_key: 'badKey',
}

// The server answers in stable codes. A reader gets a sentence, or the raw detail when none fits.
export function failureText({ code, detail }: ApiFailure, phrases: Phrases): string {
  if (/^participant .+ has no address$/.test(detail)) return phrases.guestsMissing
  const key = byDetail[detail] ?? byCode[code]
  return key ? phrases[key] : detail
}
