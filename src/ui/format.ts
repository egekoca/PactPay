export function trimAmount(decimal: string): string {
  if (!decimal.includes('.')) return decimal
  const trimmed = decimal.replace(/0+$/, '').replace(/\.$/, '')
  return trimmed === '' ? '0' : trimmed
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
