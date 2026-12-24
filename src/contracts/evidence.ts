export type TestnetRecord = Readonly<{
  hash: string
  ledger: number
  channel: string
  recipient: string
  issuer: string
  payers: number
  share: string
}>
export type EvidenceResult = 'matched' | 'mismatch' | 'unavailable'
export type EvidenceCheck = (record: TestnetRecord) => Promise<EvidenceResult>
