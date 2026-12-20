import type { CSSProperties } from 'react'

export type PactPayLogoProps = {
  variant?: 'logo' | 'mark'
  surface?: 'light' | 'dark' | 'mono'
  width?: number
  decorative?: boolean
  className?: string
  basePath?: string
  style?: CSSProperties
}

export function brandName(variant: 'logo' | 'mark', surface: 'light' | 'dark' | 'mono') {
  const suffix = surface === 'light' ? '' : `-${surface}`
  return `pactpay-${variant}${suffix}`
}
export function PactPayLogo({
  variant = 'logo',
  surface = 'light',
  width,
  decorative = false,
  basePath = '/brand',
  className,
  style,
}: PactPayLogoProps) {
  const mark = variant === 'mark'
  const src = `${basePath.replace(/\/+$/, '')}/${brandName(variant, surface)}.svg`
  const px = width ?? (mark ? 40 : 161)
  return (
    <img
      className={className}
      src={src}
      alt={decorative ? '' : 'PactPay'}
      aria-hidden={decorative ? true : undefined}
      width={mark ? 512 : 1840}
      height={mark ? 512 : 480}
      style={{ display: 'block', width: px, maxWidth: '100%', height: 'auto', ...style }}
    />
  )
}
