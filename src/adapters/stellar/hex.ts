export function toHex(bytes: Uint8Array): string {
  // The browser trial shares this module and has no Buffer global.
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
export function fromBase64(value: string): Buffer {
  return Buffer.from(value, 'base64')
}

export function signatureBytes(signature: Readonly<{ value?: unknown }>): Buffer | undefined {
  const raw = signature.value
  if (raw instanceof Uint8Array) return Buffer.from(raw)
  return undefined
}
