export function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex')
}
export function fromBase64(value: string): Buffer {
  return Buffer.from(value, 'base64')
}

export function signatureBytes(signature: Readonly<{ value?: unknown }>): Buffer | undefined {
  const raw = signature.value
  if (raw instanceof Uint8Array) return Buffer.from(raw)
  return undefined
}
