import type { OrderView, PlanView } from '../../contracts/view.ts'
import type { Language, Phrases } from '../copy.ts'
import { windowLabel } from '../format.ts'

export function FactRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd className={mono ? 'address' : undefined}>{value}</dd>
    </div>
  )
}

// What a guest must check before signing stays in view. The rest of what the signature commits to
// is one click away.
export function SigningFacts({
  order,
  plan,
  phrases,
  language,
}: {
  order: OrderView
  plan: PlanView
  phrases: Phrases
  language: Language
}) {
  return (
    <>
      <dl className="facts">
        <FactRow label={phrases.recipient} value={order.destination} mono />
        <FactRow label={phrases.asset} value={order.targetAssetLabel} mono />
        <FactRow label={phrases.network} value={order.network} />
        {plan.startSeconds && plan.endSeconds ? (
          <FactRow
            label={phrases.window}
            value={windowLabel(plan.startSeconds, plan.endSeconds, language)}
          />
        ) : null}
      </dl>
      {order.channel && order.sequence && plan.bodyHash ? (
        <details className="technical">
          <summary>{phrases.technical}</summary>
          <dl className="facts">
            <FactRow label={phrases.channel} value={order.channel} mono />
            <FactRow label={phrases.sequence} value={order.sequence} />
            <FactRow label={phrases.bodyHash} value={plan.bodyHash} mono />
          </dl>
        </details>
      ) : null}
    </>
  )
}
