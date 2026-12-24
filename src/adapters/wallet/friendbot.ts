const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))

const attempts = 3

export async function fundTestAccount(address: string): Promise<boolean> {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(
        `https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`,
        { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20_000) },
      )
      if (response.ok) return true
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof DOMException)) throw error
    }
    if (attempt < attempts) await pause(attempt * 1500)
  }
  return false
}
