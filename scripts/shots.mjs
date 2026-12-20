import { mkdirSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'
import { createApp } from '../src/bootstrap/app.ts'
import { readConfig } from '../src/bootstrap/config.ts'
import { createContainer } from '../src/bootstrap/container.ts'

const out = process.argv[2] ?? 'shots'
const widths = [390, 768, 1440]
mkdirSync(out, { recursive: true })

const config = readConfig({ PACTPAY_NETWORK: 'TESTNET', PACTPAY_MERCHANT_KEY: 'shot-key' })
const container = await createContainer(config)
const { app } = createApp(container)
await app.listen({ port: 0, host: '127.0.0.1' })
const apiPort = app.server.address().port

const vite = await import('vite')
const server = await vite.createServer({
  configFile: 'vite.config.ts',
  server: { port: 0, proxy: { '/v1': `http://127.0.0.1:${apiPort}` } },
})
await server.listen()
const webPort = server.config.server.port ?? server.httpServer.address().port
const base = `http://localhost:${webPort}`

// Seed a real order through the API so the payment room can be photographed with content.
const { Keypair } = await import('@stellar/stellar-sdk')
const api = async (method, path, body, cookie) => {
  const response = await fetch(`http://127.0.0.1:${apiPort}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const raw = await response.text()
  return {
    status: response.status,
    body: raw ? JSON.parse(raw) : {},
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  }
}
const session = await api('POST', '/v1/merchant/session', { key: 'shot-key' })

async function seedOrder(tag) {
  const issuer = Keypair.random().publicKey()
  const asset = { network: 'TESTNET', code: 'PPUSD', issuer }
  const direct = (payerId, targetAmount) => ({ payerId, sourceAsset: asset, targetAmount })
  const order = await api(
    'POST',
    '/v1/orders',
    {
      bookingRef: `LIZBON-${tag}`,
      destination: Keypair.random().publicKey(),
      targetAsset: asset,
      targetTotalAmount: '300',
      participants: [
        { id: 'ege', displayName: 'Ege' },
        { id: 'emir', displayName: 'Emir' },
        { id: 'deniz', displayName: 'Deniz' },
      ],
      plans: [
        {
          variant: 'A',
          legs: [direct('ege', '100'), direct('emir', '100'), direct('deniz', '100')],
        },
        { variant: 'B', legs: [direct('ege', '150'), direct('emir', '150')] },
      ],
      primaryHoldSeconds: 600,
      backupHoldSeconds: 600,
    },
    session.cookie,
  )
  const invites = order.body.invites ?? []
  // Everyone but the first participant joins, so the browser session can redeem a fresh code.
  for (const invite of invites.slice(1)) {
    const joined = await api('POST', '/v1/invites/redeem', { code: invite.code })
    await api(
      'POST',
      `/v1/orders/${order.body.orderId}/participants`,
      { address: Keypair.random().publicKey() },
      joined.cookie,
    )
  }
  return invites[0]?.code
}

const browser = await chromium.launch()
const errors = []
for (const width of widths) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${width}: ${message.text()}`)
  })
  page.on('pageerror', (error) => errors.push(`${width}: ${error.message}`))
  await page.goto(base, { waitUntil: 'networkidle' })
  await wait(600)
  await page.screenshot({ path: `${out}/join-${width}.png`, fullPage: true })
  const toggle = page.getByRole('button', { name: /paneli|console|odas|room/i }).first()
  if (await toggle.count()) await toggle.click()
  await wait(400)
  await page.screenshot({ path: `${out}/merchant-${width}.png`, fullPage: true })
  const roomCode = await seedOrder(String(width))
  if (roomCode) {
    // The room holds an open server sent events stream, so the network never goes idle.
    await page.goto(`${base}/?code=${roomCode}`, { waitUntil: 'domcontentloaded' })
    await wait(2000)
    await page.screenshot({ path: `${out}/room-${width}.png`, fullPage: true })
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  console.log(`${width}px horizontal overflow: ${overflow}px`)
  await page.close()
}
await browser.close()
await server.close()
await app.close()
console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors')
process.exit(0)
