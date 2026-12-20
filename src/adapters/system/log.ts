const permittedFields = new Set([
  'event',
  'orderId',
  'attemptId',
  'variant',
  'stage',
  'status',
  'reason',
  'transactionHash',
  'ledgerSequence',
  'network',
  'durationMs',
])

export type LogFields = Readonly<Record<string, string | number | boolean | undefined>>

function scrub(fields: LogFields): Record<string, string | number | boolean> {
  const safe: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || !permittedFields.has(key)) continue
    safe[key] = value
  }
  return safe
}

// Logs carry an allow list only. Addresses, invite codes and envelopes are never written out.
export function logLine(level: 'info' | 'warn' | 'error', fields: LogFields): string {
  return JSON.stringify({ level, at: new Date().toISOString(), ...scrub(fields) })
}
