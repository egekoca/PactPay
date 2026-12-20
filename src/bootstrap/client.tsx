import { createRoot } from 'react-dom/client'
import { createVarialSigner } from '../adapters/wallet/varial.ts'
import { App } from '../ui/App.tsx'

const root = document.getElementById('root')
if (root) {
  const code = new URLSearchParams(window.location.search).get('code') ?? undefined
  createRoot(root).render(<App wallet={createVarialSigner()} initialCode={code} />)
}
