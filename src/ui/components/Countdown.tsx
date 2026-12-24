import type { PlanView } from '../../contracts/view.ts'
import type { Phrases } from '../copy.ts'
import { clockLabel } from '../format.ts'
import { useNowSeconds } from '../useNowSeconds.ts'

export function countdownText(plan: PlanView, now: number, phrases: Phrases): string {
  if (now < plan.startSeconds) return `${phrases.opensIn} ${clockLabel(plan.startSeconds - now)}`
  if (now <= plan.endSeconds) return `${phrases.timeLeft} ${clockLabel(plan.endSeconds - now)}`
  return phrases.windowClosed
}

// Shown only while signatures are collected. After that the ledger decides, not the clock.
export function Countdown({ plan, phrases }: { plan: PlanView; phrases: Phrases }) {
  const now = useNowSeconds()
  if (!plan.open) return null
  return <p className="countdown">{countdownText(plan, now, phrases)}</p>
}
