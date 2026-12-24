import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { createApp } from '../src/bootstrap/app.ts'
import { readConfig } from '../src/bootstrap/config.ts'
import { createContainer } from '../src/bootstrap/container.ts'

const out = process.argv[2] ?? 'shots'
const widths = [360, 390, 768, 1440]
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

async function capture(page, name, width) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  assert.equal(overflow, 0, `${name} at ${width}px overflows by ${overflow}px`)
  await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true })
}

async function checkScreens(browser, width, errors) {
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    reducedMotion: 'reduce',
    locale: 'tr-TR',
  })
  page.on('pageerror', (error) => errors.push(`${width}: ${error.name}`))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${width}: browser console error`)
  })
  page.setDefaultTimeout(5000)
  await page.goto(base, { waitUntil: 'networkidle' })
  await capture(page, 'join', width)
  const proof = page.getByRole('region', { name: 'Testnet kayıtları' })
  await proof.getByRole('button', { name: /Plan B/ }).click()
  assert.equal(await page.locator('.flowNode').count(), 2)
  await proof.locator('summary').focus()
  await page.keyboard.press('Enter')
  assert.equal(
    await proof.locator('summary').evaluate((node) => getComputedStyle(node).outlineStyle),
    'solid',
  )
  await proof.getByText('6351813').waitFor()
  await page.getByRole('button', { name: 'EN', exact: true }).click()
  await page.getByText('Recipient', { exact: true }).waitFor()
  await capture(page, 'evidence', width)
  await page.getByRole('button', { name: /Merchant console/i }).click()
  await capture(page, 'merchant', width)
  const code = await seedOrder(String(width))
  assert.ok(code, 'A fresh participant invite is required')
  let exchanges = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/v1/invites/redeem')) exchanges++
  })
  await page.goto(`${base}/#code=${encodeURIComponent(code)}`, { waitUntil: 'domcontentloaded' })
  const booking = page.getByRole('heading', { name: `LIZBON-${width}` })
  await booking.waitFor()
  assert.ok(!page.url().includes(code), 'Remove the invite from the address bar')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await booking.waitFor()
  assert.equal(exchanges, 1, 'Reload must reuse the session')
  await capture(page, 'room', width)
  await page.close()
  console.log(`${width}px passed`)
}

const browser = await chromium.launch()
const errors = []
try {
  for (const width of widths) await checkScreens(browser, width, errors)
  assert.deepEqual(errors, [])
  if (process.argv.includes('--video')) {
    const { recordWalkthrough } = await import('./walkthrough.mjs')
    const code = await seedOrder('DEMO')
    assert.ok(code, 'Demo requires a fresh invite')
    await recordWalkthrough(browser, base, code, out)
  }
} finally {
  await browser.close()
  await server.close()
  await app.close()
  await container.sql.close()
}
