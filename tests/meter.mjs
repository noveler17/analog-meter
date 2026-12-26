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
    await click(/^Camera$/)
    await button('Retry camera').waitFor()
    await page.evaluate(() => { window.allowed = true })
    await click('Retry camera')
    await click(/^Measure$/)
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
  await button('Meter center').waitFor()
  await click('Select Zone III')
  await page.locator('video').locator('..').click()
  await button('Remeasure spot').waitFor()
  assert.equal(await ev(), normal + 2)
  await click('Select Zone VII')
  assert.equal(await ev(), normal - 2)
  await page.evaluate(() => { window.light = '#eee' })
  await page.locator('video').evaluate(async video => {
    for (let i = 0; i < 3; i++) await new Promise(resolve => video.requestVideoFrameCallback(resolve))
  })
  assert.equal(await ev(), normal - 2)
  await click('Remeasure spot')
  await button('Remeasure spot').waitFor()
  assert(await ev() > normal - 2)
  await click('Toggle Zone System')
  await page.getByText('Measure to see exposure pairs').waitFor()

  await click(/^Save$/)
  await page.getByRole('textbox').fill('Film test')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.reload()
  await retry()
  await page.emulateMedia({ colorScheme: 'dark' })
  await button(/^Settings$/).press('Enter')
  await page.getByRole('radio', { name: 'LIGHT' }).check()
  await click('CANCEL')
  assert(await button(/^Settings$/).evaluate(el => document.activeElement === el))
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await click(/^Settings$/)
  await page.getByRole('radio', { name: 'LIGHT' }).check()
  await click('APPLY')
  await page.locator('html[data-theme=light]').waitFor()
  const original = await values()
  await iso.press('ArrowRight')
  assert.notDeepEqual(await values(), original)
  await click(/^Load/)
  await click('Film test ISO')
  assert.deepEqual(await values(), original)

  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [568, 320], [844, 390], [768, 1024]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.deepEqual(await values(), original, 'rotation changed dial values')
    const bottom = await page.locator('footer').evaluate(el => el.getBoundingClientRect().bottom)
    assert(bottom <= height + 1, `dial overflow at ${width}×${height}`)
    assert(await page.locator('main header').evaluate(el => el.scrollWidth <= el.clientWidth))
    await click(/^Settings$/)
    await page.getByRole('dialog').waitFor()
    assert(await page.getByRole('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    await page.keyboard.press('Escape')
    await click(/^Load/)
    await click('Film test ISO')
  }
  await page.setViewportSize({ width: 568, height: 320 })
  const dialog = page.getByRole('dialog')
  async function checkControls() {
    await dialog.waitFor()
    const bounds = await dialog.boundingBox()
    for (const control of await dialog.getByRole('button').all()) {
      const box = await control.boundingBox()
      assert(box.width >= 44 && box.height >= 44)
      assert(box.y >= bounds.y && box.y + box.height <= bounds.y + bounds.height + 1,
        'dialog control clipped: ' + await control.innerText())
    }
  }
  await button(/^Settings$/).press('Enter')
  await checkControls()
  const fastest = Number(await dialog.getByLabel('FASTEST').inputValue())
  const slowest = Number(await dialog.getByLabel('SLOWEST').inputValue())
  assert(fastest < slowest)
  await dialog.getByRole('link').scrollIntoViewIfNeeded()
  await checkControls()
  await click(/^Cancel$/i)
  await click(/^Save$/)
  await checkControls()
  await page.getByRole('textbox').fill('Test')
  await page.keyboard.press('Enter')
  await click(/^Load/)
  await checkControls()
  page.once('dialog', prompt => prompt.dismiss())
  await click('Delete preset Test')
  await click(/^Test ISO/)
  await click('Set reference')
  await checkControls()
  await click(/^Close$/)
  assert.equal(await dialog.count(), 0)
  const originalEV = await ev()
  await click('Set reference')
  await page.getByRole('spinbutton').fill('12')
  await page.keyboard.press('Enter')
  assert.equal(await ev(), 12)
  await click(/^Offset/)
  await checkControls()
  await click(/^Reset$/i)
  assert.equal(await ev(), originalEV)
  assert.deepEqual(errors, [])
  console.log('WebKit passed: camera recovery, zone readings, presets, six viewport sizes')
} finally {
  await browser.close()
  await server.close()
}
