import { createRoot } from 'react-dom/client'
import { checkEvidence } from '../adapters/stellar/evidence.ts'
import { fundTestAccount } from '../adapters/wallet/friendbot.ts'
import { createVarialSigner } from '../adapters/wallet/varial.ts'
import { App } from '../ui/App.tsx'

window.addEventListener('hashchange', () => {
  if (new URLSearchParams(window.location.hash.slice(1)).has('code')) window.location.reload()
})

const root = document.getElementById('root')
if (root) {
  const url = new URL(window.location.href)
  const fragment = new URLSearchParams(url.hash.slice(1))
  const code = fragment.get('code') ?? url.searchParams.get('code') ?? undefined
  if (code !== undefined) {
    fragment.delete('code')
    url.hash = fragment.toString()
    url.searchParams.delete('code')
    window.history.replaceState(null, '', url)
  }
  createRoot(root).render(
    <App
      check={checkEvidence}
      wallet={createVarialSigner()}
      initialCode={code}
      fundTestAccount={fundTestAccount}
      drawQr={async (text) => (await import('../adapters/qr/qr.ts')).drawQr(text)}
      openTestMerchant={async () =>
        (await import('../adapters/wallet/testWallet.ts')).openTestMerchant()
      }
      openTrialWallets={async () =>
        (await import('../adapters/wallet/trial.ts')).createTrialWallets()
      }
    />,
  )
}
