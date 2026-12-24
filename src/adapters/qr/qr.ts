import { encode } from 'uqr'
import type { QrDrawing } from '../../contracts/qr.ts'

export function drawQr(text: string): QrDrawing {
  const { data, size } = encode(text)
  const modules = data.flatMap((row, y) =>
    row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])),
  )
  return { size, path: modules.join('') }
}
