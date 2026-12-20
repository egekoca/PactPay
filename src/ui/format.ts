function groupDigits(whole: string, separator: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, separator)
}

// Amounts stay strings end to end. Grouping and the decimal mark are applied to the digits
// themselves so no value ever passes through a float on its way to the screen.
export function formatAmount(decimal: string, language: string): string {
  const turkish = language === 'tr'
  const [whole = '0', fraction = ''] = decimal.split('.')
  const trimmed = fraction.replace(/0+$/, '')
  const shown = trimmed.length < 2 ? trimmed.padEnd(2, '0') : trimmed
  return `${groupDigits(whole, turkish ? '.' : ',')}${turkish ? ',' : '.'}${shown}`
}

export function shortAddress(address: string): string {
  return address.length <= 12 ? address : `${address.slice(0, 6)}...${address.slice(-6)}`
}

export function windowLabel(startSeconds: number, endSeconds: number, language: string): string {
  if (!startSeconds || !endSeconds) return '-'
  const format = new Intl.DateTimeFormat(language === 'tr' ? 'tr-TR' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  })
  return `${format.format(new Date(startSeconds * 1000))} - ${format.format(new Date(endSeconds * 1000))}`
}

export function countdownSeconds(endSeconds: number, nowSeconds: number): number {
  return Math.max(0, endSeconds - nowSeconds)
}
