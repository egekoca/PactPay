import { parseUnits } from './amount.ts'

export type QuoteGuard = Readonly<{
  sourceMaxUnits: bigint
  referenceUnits: bigint
  toleranceBps: number
}>

const basisPointScale = 10_000n

export function readQuoteGuard(
  sourceMax: string,
  reference: string,
  toleranceBps: number,
): QuoteGuard {
  if (!Number.isInteger(toleranceBps) || toleranceBps < 0 || toleranceBps >= 10_000) {
    throw new Error('TOLERANCE')
  }
  return {
    sourceMaxUnits: parseUnits(sourceMax),
    referenceUnits: parseUnits(reference),
    toleranceBps,
  }
}

// A signed sendMax is the only cap the network enforces, so the offer is checked against an
// independent reference before the payer sees it rather than after submission.
export function withinTolerance(guard: QuoteGuard): boolean {
  const { sourceMaxUnits, referenceUnits, toleranceBps } = guard
  const drift =
    sourceMaxUnits > referenceUnits
      ? sourceMaxUnits - referenceUnits
      : referenceUnits - sourceMaxUnits
  return drift * basisPointScale <= BigInt(toleranceBps) * referenceUnits
}

export function quoteAccepted(sourceMax: string, reference: string, toleranceBps: number): boolean {
  return withinTolerance(readQuoteGuard(sourceMax, reference, toleranceBps))
}
