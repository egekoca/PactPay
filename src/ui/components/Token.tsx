import { knownToken } from '../../contracts/tokens.ts'
import type { OrderView } from '../../contracts/view.ts'
import type { Language } from '../copy.ts'
import { formatAmount, unitOf } from '../format.ts'

type TokenProps = { asset: string; network: OrderView['network'] }

// An asset nobody vouches for gets a plain coin with its first letter, never a borrowed logo.
export function TokenIcon({ asset, network }: TokenProps) {
  const token = knownToken(asset, network)
  return token ? (
    <img className="token" src={`/tokens/${token}.svg`} alt="" width={32} height={32} />
  ) : (
    <span className="token plainToken" aria-hidden="true">
      {unitOf(asset).slice(0, 1)}
    </span>
  )
}

export function Money({
  amount,
  of,
  asset,
  network,
  language,
  size = 'small',
}: TokenProps & {
  amount: string
  of?: string
  language: Language
  size?: 'small' | 'large'
}) {
  const shown = formatAmount(amount, language)
  const whole = of === undefined ? '' : ` / ${formatAmount(of, language)}`
  const large = of === undefined ? 'money total' : 'money total ofWhole'
  return (
    <span className={size === 'large' ? large : 'money'}>
      <TokenIcon asset={asset} network={network} />
      <span>{`${shown}${whole} ${unitOf(asset)}`}</span>
    </span>
  )
}
