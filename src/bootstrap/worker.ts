import { logLine } from '../adapters/system/log.ts'
import { type PublishReport, publishStep, reconcile } from '../application/publish.ts'
import type { Container } from './container.ts'

export type Worker = Readonly<{ stop: () => void; tick: () => Promise<void> }>

function describe(report: PublishReport): string {
  return logLine('info', {
    event: 'publish',
    attemptId: report.attemptId,
    stage: report.stage,
    reason: report.detail,
    ...(report.transactionHash ? { transactionHash: report.transactionHash } : {}),
  })
}

async function runOnce(container: Container, write: (line: string) => void): Promise<void> {
  const report = await publishStep(container.services)
  if (!report) return
  write(describe(report))
  // An unresolved submission is re-read rather than retried, so no second charge can start.
  if (report.stage === 'UNKNOWN') await reconcile(container.services, report.orderId)
}

export function startWorker(
  container: Container,
  intervalMs: number,
  write: (line: string) => void,
): Worker {
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      await runOnce(container, write)
    } catch (error) {
      write(
        logLine('error', {
          event: 'publish',
          reason: error instanceof Error ? error.name : 'unknown',
        }),
      )
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void tick(), intervalMs)
  timer.unref()
  return { stop: () => clearInterval(timer), tick }
}
