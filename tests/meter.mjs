import assert from 'node:assert/strict'
import { webkit } from 'playwright'
import { createServer } from 'vite'

const browser = await webkit.launch()
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
try {
  await server.listen()
  const page = await browser.newPage({ viewport: { width: 375, height: 667 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  // 실제 장치 없이 거부 → 허용 → 영상 밝기 변경을 재현한다.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        async getUserMedia() {
          if (!window.allowed) throw new DOMException('blocked', 'NotAllowedError')
          const canvas = document.createElement('canvas')
          canvas.width = 640
          canvas.height = 480
          const context = canvas.getContext('2d')
          const paint = () => {
            context.fillStyle = window.light || '#777'
            context.fillRect(0, 0, 640, 480)
          }
          paint()
          setInterval(paint, 50)
          return canvas.captureStream(12)
        },
      },
    })
  })
  await page.goto(server.resolvedUrls.local[0])
  const button = name => page.getByRole('button', { name })
  const click = name => button(name).click()
  const retry = async () => {
    await button('RETRY CAMERA').waitFor()
    await page.evaluate(() => { window.allowed = true })
    await click('RETRY CAMERA')
    await click(/^MEASURE/)
    await page.locator('main li').first().waitFor()
  }
  const ev = async () => Number((await page.getByText(/^EV /).innerText()).slice(3))
  const values = () => page.getByRole('slider').evaluateAll(items => items.map(el => el.getAttribute('aria-valuenow')))

  await retry()
  const normal = await ev()
  const iso = page.getByRole('slider', { name: 'ISO sensitivity' })
  await iso.press('ArrowRight')
  assert.equal(await iso.getAttribute('aria-valuenow'), '125')
  await iso.press('ArrowLeft')
  assert.equal(await ev(), normal)

  await click('Toggle Zone System')
  assert(await button('TAP PREVIEW').isDisabled())
  await click('Select Zone III')
  await page.mouse.click(180, 120)
  await button('REMEASURE SPOT').waitFor()
  assert.equal(await ev(), normal + 2)
  await click('Select Zone VII')
  assert.equal(await ev(), normal - 2)
  await page.evaluate(() => { window.light = '#eee' })
  await page.locator('video').evaluate(async video => {
    for (let i = 0; i < 3; i++) await new Promise(resolve => video.requestVideoFrameCallback(resolve))
  })
  assert.equal(await ev(), normal - 2)
  await click('REMEASURE SPOT')
  await page.waitForFunction(old => Number(document.querySelector('output span:last-child').textContent) > old, normal - 2)
  await click('Toggle Zone System')
  assert(Number.isNaN(await ev()))

  await click('Save current')
  await page.getByRole('textbox').fill('Film test')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.reload()
  await retry()
  await page.emulateMedia({ colorScheme: 'dark' })
  await button('Open settings').press('Enter')
  await page.getByRole('radio', { name: 'LIGHT' }).check()
  await click('CANCEL')
  assert(await button('Open settings').evaluate(el => document.activeElement === el))
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await click('Open settings')
  await page.getByRole('radio', { name: 'LIGHT' }).check()
  await click('APPLY')
  await page.locator('html[data-theme=light]').waitFor()
  const original = await values()
  await iso.press('ArrowRight')
  assert.notDeepEqual(await values(), original)
  await click('Load presets')
  await click('Film test ISO')
  assert.deepEqual(await values(), original)

  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [568, 320], [844, 390], [768, 1024]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.deepEqual(await values(), original, 'rotation changed dial values')
    assert(await page.locator('footer').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight + 1))
    assert(await page.locator('main header').evaluate(el => el.scrollWidth <= el.clientWidth))
    await click('Open settings')
    await page.getByRole('dialog').waitFor()
    assert(await page.getByRole('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    await page.keyboard.press('Escape')
    await click('Load presets')
    await click('Film test ISO')
  }
  assert.deepEqual(errors, [])
  console.log('WebKit passed: camera recovery, zone readings, presets, six viewport sizes')
} finally {
  await browser.close()
  await server.close()
}
