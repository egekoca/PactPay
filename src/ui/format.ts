import type { Language } from './copy.ts'

function groupDigits(whole: string, separator: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, separator)
}

// Amounts stay strings end to end. Grouping and the decimal mark are applied to the digits
// themselves so no value ever passes through a float on its way to the screen.
export function formatAmount(decimal: string, language: Language): string {
  const turkish = language === 'tr'
  const [whole = '0', fraction = ''] = decimal.split('.')
  const trimmed = fraction.replace(/0+$/, '')
  const shown = trimmed.length < 2 ? trimmed.padEnd(2, '0') : trimmed
  return `${groupDigits(whole, turkish ? '.' : ',')}${turkish ? ',' : '.'}${shown}`
}

// Asset labels read CODE:ISSUER, or just the code for the native asset.
export function unitOf(assetLabel: string): string {
  return assetLabel.split(':')[0] ?? assetLabel
}

export function shortAddress(address: string): string {
  return address.length <= 12 ? address : `${address.slice(0, 6)}...${address.slice(-6)}`
}

export function clockLabel(seconds: number): string {
  const pad = (value: number) => value.toString().padStart(2, '0')
  const hours = Math.floor(seconds / 3600)
  const rest = `${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`
  return hours > 0 ? `${hours}:${rest}` : rest
}

export function windowLabel(startSeconds: number, endSeconds: number, language: Language): string {
  if (!startSeconds || !endSeconds) return '-'
  const format = new Intl.DateTimeFormat(language === 'tr' ? 'tr-TR' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  })
  return `${format.format(new Date(startSeconds * 1000))} - ${format.format(new Date(endSeconds * 1000))}`
}

export function momentLabel(seconds: number, language: Language): string {
  return new Intl.DateTimeFormat(language === 'tr' ? 'tr-TR' : 'en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date(seconds * 1000))
}
