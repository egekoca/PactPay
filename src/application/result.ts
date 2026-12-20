export type UseCaseError =
  | 'not_found'
  | 'forbidden'
  | 'conflict'
  | 'invalid_terms'
  | 'invalid_state'
  | 'invalid_signature'
  | 'not_ready'
  | 'ledger_unavailable'
export type Outcome<T> =
  Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: UseCaseError; detail: string }>

export const succeed = <T>(value: T): Outcome<T> => ({ ok: true, value })
export const fail = <T>(error: UseCaseError, detail: string): Outcome<T> => ({
  ok: false,
  error,
  detail,
})
