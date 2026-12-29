import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { readFile } from 'node:fs/promises'

test('Pages build opens offline with the current assets and interactive manual controls', { timeout: 45000 }, async t => {
  let url = process.env.METER_URL
  if (!url) {
    const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
    t.after(() => server.close())
    url = server.resolvedUrls.local[0]
  }
  const html = await readFile('dist/index.html', 'utf8')
  const assets = [...html.matchAll(/(?:src|href)="([^"]+\/assets\/[^"]+\.(?:css|js))"/g)].map(m => m[1])
  assert.ok(assets.length >= 2)
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined })
  t.after(() => browser.close())
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 320, height: 568 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const response = await page.goto(url)
  assert.equal(response.status(), 200)
  for (const file of assets) assert.ok((await response.text()).includes(file), 'Missing deployed asset ' + file)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope), url)
  await context.setOffline(true)
  const reload = await page.reload()
  assert.ok(reload.fromServiceWorker())
  await page.getByRole('button', {name: /^Film speed/}).click()
  await page.getByRole('group', { name: 'Film speed' }).getByRole('button', { name: '400', exact: true }).click()
  await page.getByRole('button', { name: 'Apply ISO 400' }).click()
  const output = page.locator('main output')
  const before = await output.innerText()
  await page.getByRole('slider', { name: 'Manual EV', exact: false }).press('ArrowRight')
  assert.notEqual(await output.innerText(), before)
  await page.getByRole('tab', { name: 'Settings' }).click()
  await page.locator('summary').getByText('Presets').click()
  await page.getByRole('button', { name: 'Save', exact: true }).waitFor()
  await page.locator('summary').getByText('App settings').click()
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ja')
  await page.getByRole('button', { name: 'Apply & view exposure' }).click()
  await page.getByRole('tab', { name: '設定', exact: true }).click()
  await page.locator('summary').getByText('アプリ設定').click()
  await page.getByRole('combobox', { name: '言語' }).selectOption('ko')
  await page.getByRole('button', { name: '適用' }).click()
  assert.ok((await page.reload()).fromServiceWorker())
  await page.getByRole('button', {name: /^필름 감도/}).click()
  assert.equal(await page.getByRole('slider', { name: 'ISO 감도' }).getAttribute('aria-valuenow'), '400')
  assert.equal(await page.locator('html').getAttribute('lang'), 'ko')
  assert.deepEqual(errors, [])
})
