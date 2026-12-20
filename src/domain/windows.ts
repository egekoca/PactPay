export type PlanWindows = Readonly<{
  primaryStartSeconds: number
  primaryEndSeconds: number
  backupStartSeconds: number
  backupEndSeconds: number
}>

const isLedgerSecond = (value: number): boolean => Number.isSafeInteger(value) && value > 0

// PAY03: the backup opens one ledger second after the main window closes, so a single sequence
// number can never be valid for both bodies at the same ledger close.
export function buildWindows(
  openedAtSeconds: number,
  primaryHoldSeconds: number,
  backupHoldSeconds: number,
): PlanWindows {
  const positive = [openedAtSeconds, primaryHoldSeconds, backupHoldSeconds].every(isLedgerSecond)
  if (!positive) throw new Error('WINDOW')
  const primaryEndSeconds = openedAtSeconds + primaryHoldSeconds
  const backupStartSeconds = primaryEndSeconds + 1
  return {
    primaryStartSeconds: openedAtSeconds,
    primaryEndSeconds,
    backupStartSeconds,
    backupEndSeconds: backupStartSeconds + backupHoldSeconds,
  }
}

export function windowsDisjoint(windows: PlanWindows): boolean {
  const ordered =
    windows.primaryStartSeconds <= windows.primaryEndSeconds &&
    windows.primaryEndSeconds < windows.backupStartSeconds &&
    windows.backupStartSeconds <= windows.backupEndSeconds
  return ordered && windows.backupStartSeconds === windows.primaryEndSeconds + 1
}
