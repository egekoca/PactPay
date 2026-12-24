import { setTimeout as wait } from 'node:timers/promises'

async function caption(page, text) {
  await page.evaluate((line) => {
    let strip = document.querySelector('#walkthrough-caption')
    if (!strip) {
      document.body.style.paddingBottom = '104px'
      strip = document.createElement('div')
      strip.id = 'walkthrough-caption'
      strip.style.cssText =
        'position:fixed;bottom:0;left:0;right:0;z-index:99;background:#101012;color:white;border-top:4px solid #e62030;padding:28px;text-align:center;font:600 26px/36px system-ui'
      document.body.append(strip)
    }
    strip.textContent = line
  }, text)
}

export async function recordWalkthrough(browser, base, code, out) {
  const viewport = { width: 1600, height: 900 }
  const page = await browser.newPage({ viewport, recordVideo: { dir: out, size: viewport } })
  const video = page.video()
  const button = (name) => page.getByRole('button', { name })
  const english = () => button(/^EN$/).click()
  const top = () => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  const bottom = () =>
    page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }))
  await page.goto(base)
  await english()
  const start = Date.now()
  const until = (seconds) => wait(Math.max(0, start + seconds * 1000 - Date.now()))
  await caption(page, 'Three friends want one booking. Who should front the full 300?')
  await until(5)
  await page.goto(`${base}/#code=${encodeURIComponent(code)}`)
  await page.getByRole('heading', { name: 'LIZBON-DEMO' }).waitFor()
  await english()
  await caption(
    page,
    'Local example  /  Each guest reviews their share, the recipient and the asset issuer.',
  )
  await until(11)
  await bottom()
  await caption(
    page,
    'Plan B needs separate approval for 150. A signature for 100 cannot cover it.',
  )
  await until(17)
  await top()
  await caption(page, 'Collected stays at zero until the merchant receives the exact credit.')
  await until(22)
  await page.goto(`${base}/?view=records`)
  await english()
  await caption(
    page,
    'Two separate Stellar Testnet runs used script-generated wallets and a test asset.',
  )
  await until(27)
  await page.locator('summary').click()
  await bottom()
  await caption(page, 'Plan A  /  Three wallets paid 100 PPUSD each in one transaction.')
  await until(31)
  await button('Check with Horizon').click()
  await bottom()
  await caption(page, 'Check the transaction and its payments against the public Horizon records.')
  await until(38)
  await top()
  await button(/Plan B/).click()
  await caption(
    page,
    'On a different booking, Plan A expired. Two wallets paid 150 each. The third paid zero.',
  )
  await until(45)
  await page.locator('summary').click()
  await bottom()
  await button('Check with Horizon').click()
  await bottom()
  await caption(page, 'Both plans for a booking share a channel sequence. Only one can settle.')
  await until(54)
  await top()
  await caption(
    page,
    'PactPay  /  One booking. One merchant credit. Nobody fronts the full amount.',
  )
  await until(61)
  await page.close()
  await video.saveAs(`${out}/walkthrough.webm`)
  await video.delete()
}
