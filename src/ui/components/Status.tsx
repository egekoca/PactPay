import type { Phrases } from '../copy.ts'

export type StatusKind = 'signed' | 'waiting' | 'paid' | 'failed'

export function StatusBadge({ kind, label }: { kind: StatusKind; label: string }) {
  return (
    <span className="status" data-kind={kind}>
      {label}
    </span>
  )
}

export function stageLabel(
  phrases: Phrases,
  stage: string | undefined,
  paid: boolean,
): { kind: StatusKind; label: string } {
  if (paid) return { kind: 'paid', label: phrases.paid }
  if (stage === 'SUBMITTED' || stage === 'UNKNOWN') {
    return { kind: 'waiting', label: phrases.checking }
  }
  if (stage === 'FAILED' || stage === 'EXPIRED' || stage === 'VOID') {
    return { kind: 'failed', label: phrases.stopped }
  }
  return { kind: 'waiting', label: phrases.waiting }
}
