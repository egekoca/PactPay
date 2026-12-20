const unitsPerToken = 10_000_000n
const maxUnits = 9_223_372_036_854_775_807n

export function parseUnits(input: string): bigint {
  if (typeof input !== 'string' || !/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,7})?$/.test(input)) {
    throw new Error('FORMAT')
  }
  const [whole = '', fraction = ''] = input.split('.')
  const units = BigInt(whole) * unitsPerToken + BigInt(fraction.padEnd(7, '0'))
  if (units === 0n || units > maxUnits) throw new Error('RANGE')
  return units
}

export function exactSplit(total: string, shares: readonly string[]): boolean {
  const expected = parseUnits(total)
  const received = shares.reduce((sum, share) => sum + parseUnits(share), 0n)
  return received === expected
}

export function formatUnits(units: bigint): string {
  if (units < 0n) throw new Error('RANGE')
  const whole = units / unitsPerToken
  const fraction = (units % unitsPerToken).toString().padStart(7, '0')
  return `${whole}.${fraction}`
}

export function sumUnits(shares: readonly string[]): bigint {
  return shares.reduce((total, share) => total + parseUnits(share), 0n)
}
