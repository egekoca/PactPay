// One SVG path of dark modules on a square of the given size.
export type QrDrawing = Readonly<{ size: number; path: string }>
export type DrawQr = (text: string) => Promise<QrDrawing>
