import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { webkit } from 'playwright'
import { createServer } from 'vite'

const browser = await webkit.launch()
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })

before(() => server.listen())
after(async () => {
  await browser.close()
  await server.close()
})

async function meter(t) {
  const context = await browser.newContext({ viewport: { width: 375, height: 667 } })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  t.after(async () => {
    await context.close()
    assert.deepEqual(errors, [])
  })

  // 실제 장치 없이 거부 → 허용 → 영상 밝기 변경을 재현한다.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        async getUserMedia() {
          window.cameraRequests = (window.cameraRequests || 0) + 1
          if (!window.allowed) throw new DOMException('blocked', 'NotAllowedError')
          const canvas = document.createElement('canvas')
          canvas.width = 640
          canvas.height = 480
          const context = canvas.getContext('2d')
          const paint = () => {
            context.fillStyle = window.light || '#777'
            context.fillRect(0, 0, 640, 480)
            if (window.right) {
              context.fillStyle = window.right
              context.fillRect(430, 0, 210, 480)
            }
          }
          paint()
          const stream = canvas.captureStream(12)
          const timer = setInterval(() => stream.active ? paint() : clearInterval(timer), 50)
          window.lastTrack = stream.getVideoTracks()[0]
          return stream
        },
      },
    })
  })
  await page.goto(server.resolvedUrls.local[0])
  const button = name => page.getByRole('button', { name })
  const click = name => button(name).click()
  const calibrate = async () => {
    await click('Set reference')
    await page.getByRole('spinbutton').fill('12')
    await page.keyboard.press('Enter')
    await page.locator('main li').first().waitFor()
  }
  const retry = async (reference = false) => {
    await click(/^Camera Average$/)
    await button('Retry camera').waitFor()
    assert.equal(await page.evaluate(() => window.cameraRequests), 1)
    await page.evaluate(() => { window.allowed = true })
    await click('Retry camera')
    await click(/^Measure$/)
    await page.getByText(/^Held /).waitFor()
    if (reference) await calibrate()
  }
  const ev = async () => Number((await page.locator('main').getByText(/^EV /).innerText()).slice(3))
  const values = () => page.getByRole('slider').evaluateAll(items => items.map(el => el.getAttribute('aria-valuenow')))

  const result = page.locator('main output')
  const activePair = page.getByRole('radiogroup').getByRole('radio', { checked: true })
  const iso = page.getByRole('slider', { name: 'ISO sensitivity' })
  return { page, button, click, retry, calibrate, ev, values, result, activePair, iso }
}

test('manual EV limits, fallback selection and keyboard navigation', async t => {
  const { page, button, activePair, result } = await meter(t)
  await activePair.press('ArrowRight')
  assert.match(await result.innerText(), /f\/9/)
  await activePair.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'ISO sensitivity')
  const manual = page.getByRole('slider', { name: /Manual EV/ })
  await manual.press('Home')
  assert(await button(/Decrease by/).isDisabled())
  await page.getByText('f/9 out of range').waitFor()
  await activePair.click()
  await page.getByText('2 pairs').waitFor()
  assert.match(await page.locator('main li').last().innerText(), /f\/1\.4\s*30"/)
  await manual.press('End')
  assert(await button(/Increase by/).isDisabled())
  await page.getByText('f/1.2 out of range').waitFor()
  await manual.press('Home')
  assert.match(await result.innerText(), /f\/1\.2/)
  const compensation = page.getByRole('slider', { name: 'Exposure compensation' })
  await compensation.press('ArrowRight')
  await page.getByText('1 pair').waitFor()
  await compensation.press('ArrowRight')
  await page.getByText(/Too dark\. Raise ISO/).waitFor()
  await compensation.press('ArrowLeft')
  assert.match(await result.innerText(), /f\/1\.2/)
})

test('theme and priority changes preserve or reset the aperture independently', async t => {
  const { page, click, result } = await meter(t)
  const choose = async aperture => page.locator('main li label')
    .filter({ has: page.getByText(aperture, { exact: true }) }).click()
  await choose('f/1.6')
  const chosen = await result.innerText()
  await click(/^Settings$/)
  await page.getByRole('radio', { name: 'DARK' }).check()
  await click('APPLY')
  assert.equal(await result.innerText(), chosen)

  await click(/^Settings$/)
  await page.getByRole('radio', { name: 'SYSTEM' }).check()
  await page.getByRole('checkbox', { name: 'APERTURE PRIORITY', exact: true }).check()
  assert(await page.getByRole('combobox').evaluateAll(items => items.every(el => el.offsetHeight >= 44)))
  await page.getByRole('combobox').first().selectOption('4')
  await click('APPLY')
  assert.match(await result.innerText(), /f\/4\n/)
  await choose('f/5.6')
  await click(/^Settings$/)
  await click('APPLY')
  assert.match(await result.innerText(), /f\/5\.6/)
  await click(/^Settings$/)
  await page.getByRole('checkbox', { name: 'APERTURE PRIORITY', exact: true }).uncheck()
  await click('APPLY')
  assert.match(await result.innerText(), /f\/8/)
})

test('camera permission, reference validation, reset and interrupted video', async t => {
  const { page, retry, button, click, ev, result, iso } = await meter(t)
  await retry()
  assert.equal(await result.count(), 0)
  const reference = button('Set reference')
  const referenceInput = page.getByRole('spinbutton')
  await reference.press('Enter')
  assert(await referenceInput.evaluate(el => el === document.activeElement))
  await referenceInput.fill('26')
  await page.keyboard.press('Enter')
  assert(await referenceInput.evaluate(el => !el.validity.valid))
  await referenceInput.fill('15')
  await page.keyboard.press('Enter')
  assert.equal(await ev(), 15)
  assert(await button(/^Offset/).evaluate(el => el === document.activeElement))
  await click(/^Offset/)
  await referenceInput.fill('12')
  await click(/^Cancel$/i)
  assert.equal(await ev(), 15)
  await click(/^Offset/)
  await click(/^Reset$/i)
  assert.equal(await result.count(), 0)

  await click('Set reference')
  await referenceInput.fill('13')
  await page.keyboard.press('Enter')
  await page.locator('video').evaluate(video => video.pause())
  await button('Retry camera').waitFor()
  assert.equal(await result.count(), 0)
  assert.equal(await page.evaluate(() => window.lastTrack.readyState), 'ended')
  await click('Retry camera')
  await click(/^Measure$/)
  assert.equal(await result.count(), 0)
  await page.getByText(/^Held /).waitFor()
  assert(await reference.isEnabled())
  await click('Set reference')
  await referenceInput.fill('12')
  await page.keyboard.press('Enter')

  await iso.press('ArrowRight')
  assert.equal(await iso.getAttribute('aria-valuenow'), '125')
  await iso.press('ArrowLeft')
  assert.equal(await ev(), 12)
})

test('zone placement, failed spot recovery and disconnect', async t => {
  const { page, retry, button, click, ev, result, calibrate } = await meter(t)
  await retry(true)
  const normal = await ev()
  await click('Zone System')
  await button('Meter center').waitFor()
  await click('Select Zone III')
  await page.locator('video').locator('..').click()
  await button('Remeasure spot').waitFor()
  assert.equal(await ev(), normal + 2)
  await click('Select Zone VII')
  assert.equal(await ev(), normal - 2)
  const scene = async (light, right) => {
    await page.locator('video').evaluate(async (video, colors) => {
      Object.assign(window, colors)
      for (let i = 0; i < 3; i++) await new Promise(resolve => video.requestVideoFrameCallback(resolve))
    }, { light, right })
  }
  await scene('#eee')
  assert.equal(await ev(), normal - 2)
  await click('Remeasure spot')
  await button('Remeasure spot').waitFor()
  const bright = await ev()
  assert(bright > normal - 2)

  // A rejected spot retains the target, never the previous exposure.
  await scene('#777', '#000')
  const preview = page.locator('video').locator('..')
  const box = await preview.boundingBox()
  await preview.click({ position: { x: box.width * 0.85, y: box.height * 0.55 } })
  await page.getByText('Too dark to read').waitFor()
  assert.equal(await result.count(), 0)
  assert(await button('Remeasure spot').isVisible())
  await scene('#777', '#eee')
  await click('Remeasure spot')
  assert.equal(await ev(), bright)
  await scene('#777', '#fff')
  await click('Remeasure spot')
  await page.getByText('Highlights clipped').waitFor()
  await page.locator('video').evaluate(video => {
    video.srcObject.getVideoTracks()[0].dispatchEvent(new Event('ended'))
  })
  await click('Retry camera')
  await button('Meter center').waitFor()
  assert.equal(await page.getByText('Highlights clipped').count(), 0)
  await click('Meter center')
  assert.equal(await result.count(), 0)
  await calibrate()
  assert.equal(await ev(), normal - 2)
  await click(/^Camera Average$/)
  assert.equal(await page.locator('main li').count(), 0)
})

test('preset restore, modal focus and rotation across portrait and landscape sizes', async t => {
  const { page, retry, button, click, values, activePair, iso } = await meter(t)
  await click(/^Save$/)
  await page.getByRole('textbox').fill('Film test')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.reload()
  await retry(true)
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

  for (const [width, height] of [[320, 568], [375, 667], [390, 741], [700, 741], [390, 844], [480, 320], [568, 320], [844, 390], [768, 1024]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.deepEqual(await values(), original, 'rotation changed dial values')
    assert(await activePair.evaluate(input => {
      const list = input.closest('ul').getBoundingClientRect()
      const item = input.getBoundingClientRect()
      return item.left >= list.left - 1 && item.right <= list.right + 1 &&
        item.top >= list.top - 1 && item.bottom <= list.bottom + 1 &&
        item.width >= 44 && item.height >= 44
    }), `selected pair clipped at ${width}×${height}`)
    const bottom = await page.locator('footer').evaluate(el => el.getBoundingClientRect().bottom)
    assert(bottom <= height + 1, `dial overflow at ${width}×${height}`)
    assert(await page.locator('main header').evaluate(el => el.scrollWidth <= el.clientWidth), `toolbar overflow at ${width}×${height}`)
    await click(/^Settings$/)
    await page.getByRole('dialog').waitFor()
    assert(await page.getByRole('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    await page.keyboard.press('Escape')
    await click(/^Load/)
    await click('Film test ISO')
  }
})

test('preset quota failure keeps a temporary copy and preserves saved data', async t => {
  const { page, button, click } = await meter(t)
  await click(/^Save$/)
  await page.getByRole('textbox').fill('Film test')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'analog-meter:presets') throw new DOMException('Full', 'QuotaExceededError')
      write.call(this, key, value)
    }
  })
  await click(/^Save$/)
  await page.getByRole('textbox').fill('Session only')
  await page.keyboard.press('Enter')
  await page.getByRole('alert').waitFor()
  await page.keyboard.press('Escape')
  await click(/^Load/)
  await click('Session only ISO')
  await page.reload()
  await click(/^Load/)
  assert.equal(await button('Session only ISO').count(), 0)
  assert(await button('Film test ISO').isVisible())
})

test('legacy frame stops stay centered and accessible after scrolling', async t => {
  const { page, click, retry, result, values } = await meter(t)
  await page.evaluate(() => {
    localStorage.setItem('analog-meter:presets', JSON.stringify([
      { id: 'legacy', name: 'Legacy', iso: 150, ec: 2 / 3, focalZoom: 2 },
    ]))
  })
  await page.reload()
  await retry()
  await click(/^Load/)
  await click('Legacy ISO 160, EC +0.7, 48mm')
  const frame = page.getByRole('slider', { name: /Focal length/ })
  assert.deepEqual(await values(), ['48', '160', '0.7'])
  assert.equal(await result.count(), 0)
  await frame.evaluate(el => { el.scrollLeft += el.querySelector('button').offsetWidth })
  await page.locator('[role="slider"][aria-valuetext="50mm"]').waitFor()
  assert(await frame.evaluate(el => {
    const selected = el.querySelector('[aria-pressed=true]').getBoundingClientRect()
    const scale = el.getBoundingClientRect()
    return Math.abs(selected.left + selected.width / 2 - scale.left - scale.width / 2) < 1
  }))
  await frame.press('ArrowLeft')
  assert.equal(await frame.getAttribute('aria-valuenow'), '48')
})

test('late camera permission cannot revive a closed session', async t => {
  const { page, click, ev } = await meter(t)
  await page.evaluate(() => {
    window.allowed = true
    const open = navigator.mediaDevices.getUserMedia
    navigator.mediaDevices.getUserMedia = async () => {
      await new Promise(resolve => { window.grant = resolve })
      return open()
    }
  })
  await click(/^Camera Average$/)
  await page.waitForFunction(() => !!window.grant)
  await click('Manual EV')
  await page.evaluate(() => window.grant())
  await page.waitForFunction(() => window.lastTrack?.readyState === 'ended')
  assert.equal(await ev(), 12)
  assert.equal(await page.locator('video').count(), 0)
})

test('closing a full preset panel keeps all ten until replacement is submitted', async t => {
  const { page, click } = await meter(t)
  await page.setViewportSize({ width: 320, height: 568 })
  await page.evaluate(() => {
    const all = Array.from({ length: 10 }, (_, index) => ({
      id: String(index), name: 'Film ' + index, iso: 200, ec: 0, savedAt: index,
    }))
    localStorage.setItem('analog-meter:presets', JSON.stringify(all))
  })
  await page.reload()
  const names = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('analog-meter:presets')).map(p => p.name))
  await click(/^Save$/)
  await page.getByText(/Replace oldest preset “Film 0”/).waitFor()
  await page.keyboard.press('Escape')
  assert.equal((await names())[0], 'Film 0')
  await click(/^Save$/)
  await page.getByRole('textbox').fill('Replacement')
  await click(/^Replace$/i)
  const saved = await names()
  assert.equal(saved.length, 10)
  assert.equal(saved[0], 'Film 1')
  assert.equal(saved.at(-1), 'Replacement')
})

test('backgrounding during calibration closes the dialog and camera', async t => {
  const { page, click, button, retry, result } = await meter(t)
  await retry()
  await click('Set reference')
  await page.getByRole('spinbutton').fill('13')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await button('Retry camera').waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.equal(await result.count(), 0)
  assert.equal(await page.evaluate(() => window.lastTrack.readyState), 'ended')
  await page.evaluate(() => { delete document.hidden })
  await click('Retry camera')
  await click(/^Measure$/)
  await page.getByText(/^Held /).waitFor()
  assert.equal(await result.count(), 0)
  assert(await button('Set reference').isEnabled())
})

test('a temporary read failure cannot replace saved settings on launch', async t => {
  const { page, button } = await meter(t)
  await page.evaluate(() => {
    localStorage.setItem('analog-meter:theme', 'dark')
    localStorage.setItem('analog-meter:last-zone', '7')
    localStorage.setItem('analog-meter:priority', '{"f":[4,8],"ss":null}')
  })
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new DOMException('Unavailable', 'SecurityError') }
  })
  await page.reload()
  await button('Settings').waitFor()
  await page.locator('html[data-theme]').waitFor()
  assert.deepEqual(await page.evaluate(() => [
    localStorage['analog-meter:theme'],
    localStorage['analog-meter:last-zone'],
    localStorage['analog-meter:priority'],
  ]), ['dark', '7', '{"f":[4,8],"ss":null}'])
})

test('worker fallback agrees with the meter and a late average cannot become a spot', async t => {
  const { page, retry, ev, click, result } = await meter(t)
  await retry(true)
  const expected = await ev()
  await page.evaluate(() => {
    window.Worker = class {
      constructor() { throw new Error('Workers disabled') }
    }
  })
  await click(/^Measure$/)
  assert.equal(await ev(), expected)
  await page.evaluate(() => {
    window.Worker = class {
      postMessage() { window.finishFrame = () => this.onmessage({ data: 0.6 }) }
      terminate() { window.finished = true }
    }
  })
  await click(/^Measure$/)
  await page.waitForFunction(() => !!window.finishFrame)
  await click('Zone System')
  await page.evaluate(() => window.finishFrame())
  await page.waitForFunction(() => window.finished)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
  assert.equal(await result.count(), 0)
})

test('landscape menus keep close and submit reachable while browsing settings', async t => {
  const { page, button, click, retry, ev } = await meter(t)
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
  await retry()
  await click('Set reference')
  await checkControls()
  await click(/^Close$/)
  assert.equal(await dialog.count(), 0)
  assert.equal(await page.locator('main output').count(), 0)
  await click('Set reference')
  await page.getByRole('spinbutton').fill('12')
  await page.keyboard.press('Enter')
  assert.equal(await ev(), 12)
  await click(/^Offset/)
  await checkControls()
  await click(/^Reset$/i)
  assert.equal(await page.locator('main output').count(), 0)
})

test('mode switches keep shared controls in place', async t => {
  const { page, click, button } = await meter(t)
  const positions = () => page.evaluate(() =>
    ['nav', 'main header', 'main header button', 'main header + *', 'footer', 'footer [role=slider]'].map(selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect()
      return [x, y, width, height]
    }))
  for (const [width, height] of [[375, 667], [320, 500], [320, 568], [390, 741], [390, 844], [480, 320], [568, 320], [844, 390]]) {
    await page.setViewportSize({ width, height })
    assert(await page.locator('nav button, main header button').evaluateAll(buttons =>
      buttons.every(button => {
        const box = button.getBoundingClientRect()
        return box.width >= 44 && box.height >= 44 && button.scrollWidth <= button.clientWidth
      })
    ), `toolbar at ${width}×${height}`)
    const manual = await positions()
    await page.evaluate(() => { window.allowed = false })
    await click(/^Camera Average$/)
    await button('Retry camera').waitFor()
    assert.deepEqual(await positions(), manual, `permission denied at ${width}×${height}`)
    await page.evaluate(() => { window.allowed = true })
    await click('Retry camera')
    await button(/^Measure$/).waitFor()
    assert.deepEqual(await positions(), manual, `preview at ${width}×${height}`)
    assert(await page.locator('section > small').evaluate(el =>
      el.getBoundingClientRect().bottom <= document.querySelector('main').getBoundingClientRect().top ||
      el.getBoundingClientRect().right <= document.querySelector('main').getBoundingClientRect().left
    ), `camera controls overlap exposure at ${width}×${height}`)
    const video = page.locator('video')
    const preview = await video.boundingBox()
    const measure = await button(/^Measure$/).boundingBox()
    await click('Zone System')
    assert.deepEqual(await positions(), manual, `zone at ${width}×${height}`)
    assert.deepEqual(await video.boundingBox(), preview)
    assert.deepEqual(await button('Meter center').boundingBox(), measure)
    assert(await page.getByRole('group', { name: 'Target zone' }).evaluate(el =>
      el.scrollWidth <= el.clientWidth && [...el.children].every(button => {
        const box = button.getBoundingClientRect()
        return box.width >= 44 && box.height >= 44
      })
    ))
    await click(/^Camera Average$/)
    assert.deepEqual(await video.boundingBox(), preview)
    await click(/^Manual EV$/)
    assert.deepEqual(await positions(), manual)
  }
})

test('preview and metering frame keep square corners when zooming', async t => {
  const { page, retry } = await meter(t)
  await retry()
  const dial = page.getByRole('slider', { name: /Focal length/ })
  const guide = page.locator('video + div')
  const radius = el => getComputedStyle(el).borderRadius
  const video = await page.locator('video').boundingBox()
  for (const key of ['Home', 'ArrowRight', 'End', 'ArrowLeft', 'Home']) {
    await dial.press(key)
    assert.equal(await guide.locator('..').evaluate(radius), '0px', key)
    assert.equal(await guide.evaluate(radius), '0px', key)
    const frame = await guide.boundingBox()
    if (key === 'Home') assert.deepEqual(frame, video)
    else assert(frame.width < video.width)
  }
})

test('preset changes and repeated menu visits keep toolbar and close targets stable', async t => {
  const { page, click, button } = await meter(t)
  const toolbar = () => page.locator('main > section > header button').evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().toJSON()))
  const initial = await toolbar()
  await click(/^Save$/)
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual(await toolbar(), initial)

  for (const [width, height] of [[375, 667], [320, 568], [480, 320]]) {
    await page.setViewportSize({ width, height })
    const before = await toolbar()
    let close
    for (const menu of ['Settings', 'Load', 'Save', 'Settings', 'Save', 'Load']) {
      await click(new RegExp('^' + menu + '$'))
      const target = await button(/^Close$/).boundingBox()
      close ??= target
      assert.deepEqual(target, close, menu)
      assert.deepEqual(await toolbar(), before)
      await click(/^Close$/)
      assert.deepEqual(await toolbar(), before)
    }
  }
})

test('live preview requires a reference, holds a reading and keeps a log', async t => {
  const { page, click, result, ev, button } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera Average$/)
  const live = page.getByText(/^Live /)
  await live.waitFor()
  const before = await live.innerText()
  await page.evaluate(() => { window.light = '#bbb' })
  await page.waitForFunction(text => !document.body.innerText.includes(text), before)
  await click(/^Measure$/)
  await page.getByText(/^Held /).waitFor()
  assert.equal(await result.count(), 0)
  await click('Set reference')
  await page.getByRole('spinbutton').fill('15')
  await page.keyboard.press('Enter')
  assert.equal(await ev(), 15)
  await click('Resume live')
  await live.waitFor()
  assert.equal(await result.count(), 0)
  await click(/^Measure$/)
  await result.waitFor()
  await page.reload()
  await click(/^Log/)
  const rows = page.getByRole('dialog').locator('li')
  assert.equal(await rows.count(), 2)
  assert.match(await rows.first().innerText(), /15.0 EV.*ISO 100/s)
  await button('Close').press('Enter')
})

test('compare a frozen highlight with Zone III without changing exposure', async t => {
  const { page, click, retry, ev, button } = await meter(t)
  await page.evaluate(() => { window.right = '#eee' })
  await retry(true)
  await click('Zone System')
  await click('Select Zone III')
  await click('Meter center')
  const locked = await ev()
  await click(/^Compare$/)
  await page.evaluate(() => { window.right = '#000' })
  await page.waitForTimeout(300)
  const preview = page.locator('video').locator('..')
  const box = await preview.boundingBox()
  await preview.click({ position: { x: box.width * 0.85, y: box.height * 0.55 } })
  await page.getByText(/^Zone V \(\+2/).waitFor()
  assert.equal(await ev(), locked)
  await click('Select Zone IV')
  await page.getByText(/^Zone VI \(\+2/).waitFor()
  assert.equal(await ev(), locked - 1)
  assert((await button('Resume live').boundingBox()).height >= 44)
  await click('Resume live')
  assert.equal(await page.locator('main output').count(), 0)
})

test('a reported automatic exposure change invalidates the reference', async t => {
  const { page, retry, click, result } = await meter(t)
  await retry()
  await page.evaluate(() => { window.lastTrack.getSettings = () => ({ iso: 100, exposureTime: 10 }) })
  await click(/^Measure$/)
  await click('Set reference')
  await page.getByRole('spinbutton').fill('13')
  await page.keyboard.press('Enter')
  await result.waitFor()
  await page.evaluate(() => { window.lastTrack.getSettings = () => ({ iso: 200, exposureTime: 10 }) })
  await click(/^Measure$/)
  await page.getByText(/^Held .*stops/).waitFor()
  await page.getByText(/Camera exposure changed/).waitFor()
  assert.equal(await result.count(), 0)
})

async function clearMeterLog(page) {
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Clear log' }).click()
  await page.getByRole('dialog').locator('li').first().waitFor({ state: 'hidden' })
}

test('reference edits preserve ISO at capture time', async t => {
  const { page, click, retry, iso, calibrate } = await meter(t)
  await retry()
  await iso.press('ArrowRight')
  assert.equal(await iso.getAttribute('aria-valuenow'), '125')
  await calibrate()
  await click(/^Log$/)
  const row = page.getByRole('dialog').locator('li')
  assert.match(await row.innerText(), /12\.0 EV.*ISO 100/s)
})

test('resetting a reference does not revive a cleared reading', async t => {
  const { page, click, retry } = await meter(t)
  await retry(true)
  await click(/^Log$/)
  const row = page.getByRole('dialog').locator('li')
  await clearMeterLog(page)
  await click(/^Close$/)
  await click(/^Offset/)
  await click(/^Reset$/i)
  await click(/^Log$/)
  assert.equal(await row.count(), 0)
  await page.reload()
  await click(/^Log$/)
  assert.equal(await row.count(), 0)
})

test('a second tab clearing the meter log cannot be undone by a stale tab', async t => {
  const { page, click, retry } = await meter(t)
  await retry()
  await click(/^Log$/)
  const rows = page.getByRole('dialog').locator('li')
  await rows.first().waitFor()
  const second = await page.context().newPage()
  await second.goto(page.url())
  await second.getByRole('button', { name: 'Log', exact: true }).click()
  await clearMeterLog(second)
  await rows.first().waitFor({ state: 'hidden' })
  await click(/^Close$/)
  await click(/^Measure$/)
  await page.getByText(/^Held /).waitFor()
  const remote = second.getByRole('dialog').locator('li')
  await remote.first().waitFor()
  assert.equal(await remote.count(), 1)
  await page.reload()
  await click(/^Log$/)
  assert.equal(await rows.count(), 1)
})

test('dark and clipped measurements resume live sampling without logging a reading', async t => {
  const { page, click, retry, result } = await meter(t)
  await retry(true)
  for (const [light, message] of [['#000', 'Too dark to read'], ['#fff', 'Highlights clipped']]) {
    await page.locator('video').evaluate(async (video, color) => {
      window.light = color
      for (let i = 0; i < 3; i++) await new Promise(resolve => video.requestVideoFrameCallback(resolve))
    }, light)
    await click(/^Measure$/)
    await page.getByText(message).waitFor()
    await page.evaluate(() => { window.light = '#777' })
    await page.getByText(/^Live .*12\.0 EV/).waitFor()
    assert.equal(await result.count(), 0)
  }
  await click(/^Log$/)
  assert.equal(await page.getByRole('dialog').locator('li').count(), 1)
})

test('rotating a comparison keeps the frozen frame proportional and taps inside the image', async t => {
  const { page, click, retry } = await meter(t)
  await page.evaluate(() => { window.right = '#eee' })
  await retry()
  await click('Zone System')
  await click('Select Zone III')
  await click('Meter center')
  await click(/^Compare$/)
  const frame = page.locator('canvas')
  await frame.waitFor()
  await page.setViewportSize({ width: 667, height: 375 })
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas')
    const bounds = canvas.getBoundingClientRect()
    return matchMedia('(orientation: landscape)').matches &&
      Math.abs(bounds.width - bounds.height * canvas.width / canvas.height) < 2
  })
  const preview = page.locator('video').locator('..')
  const outer = await preview.boundingBox()
  const image = await frame.boundingBox()
  assert(image.width < outer.width - 10 || image.height < outer.height - 10)
  const bar = image.width < outer.width - 10
    ? { x: 4, y: outer.height * 0.6 }
    : { x: outer.width * 0.5, y: outer.height - 4 }
  await preview.click({ position: bar })
  await page.getByText('Tap to compare').waitFor()
  const tap = x => page.mouse.click(image.x + image.width * x, image.y + image.height * 0.55)
  await tap(0.85)
  await page.getByText(/^Zone V \(\+2/).waitFor()
  await tap(0.2)
  await page.getByText(/3 spots, span 2\./).waitFor()
})

test('camera limits, hold shutter, ND and preset restore', async t => {
  const {page, click, result, iso, ev} = await meter(t)
  const choose = (name, value) => page.getByRole('combobox', {name, exact:true}).selectOption(String(value))
  await click(/^Settings$/)
  await choose('HOLD', 'shutter')
  await choose('STEPS', 1)
  await choose('WIDEST', 4)
  await choose('NARROWEST', 11)
  await choose('SHORTEST', 1/125)
  await click('APPLY')
  assert.equal(await page.locator('main li').count(), 3)
  assert.match(await result.innerText(), /1\/60/)
  await iso.press('ArrowRight')
  await iso.press('ArrowRight')
  await iso.press('ArrowRight')
  assert.match(await result.innerText(), /f\/11.*1\/60/s)
  await click(/^Save$/)
  await page.getByRole('textbox').fill('Body')
  await page.keyboard.press('Enter')
  await click(/^Settings$/)
  await choose('ND FILTER', 3)
  await click('APPLY')
  assert.equal(await ev(), 10)
  await page.reload()
  assert.equal(await ev(), 9)
  await click(/^Load/)
  assert.match(await page.getByRole('dialog').innerText(), /f\/4 to f\/11/)
  await click(/^Body ISO/)
  assert.equal(await ev(), 13)
  await click(/^Settings$/)
  assert.equal(await page.getByRole('combobox', {name:'ND FILTER'}).inputValue(), '0')
  assert.equal(await page.getByRole('combobox', {name:'SHORTEST'}).inputValue(), String(1/125))
})

test('Bulb shutter opens a manual timer with optional film correction', async t => {
  const {page, click, result} = await meter(t)
  await click(/^Settings$/)
  await page.getByRole('checkbox', {name:/Bulb/}).check()
  await page.getByRole('combobox', {name:'ND FILTER'}).selectOption('12')
  await click('APPLY')
  assert.match(await result.innerText(), /B 64"/)
  await click(/Shutter Timer/)
  const power = page.getByRole('spinbutton', {name:'Film exponent'})
  await power.fill('1.5')
  const timer = page.getByRole('timer')
  assert.equal(await timer.innerText(), '512.0 s')
  await power.fill('1')
  await click(/^Start$/i)
  page.once('dialog', prompt => prompt.dismiss())
  await page.keyboard.press('Escape')
  assert(await timer.isVisible())
  await click(/^Reset$/i)
  assert.equal(await timer.innerText(), '64.0 s')
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('dialog').count(), 0)
})

test('long Bulb times fit on a single line at 320px', async t => {
  const {page, click} = await meter(t)
  await page.setViewportSize({width:320, height:568})
  await click(/^Settings$/)
  await page.getByLabel('ND FILTER').selectOption('20')
  await page.getByLabel(/Bulb/).check()
  await click('APPLY')
  await page.getByRole('button', {name:/Timer/}).waitFor()
  assert(await page.locator('main li label span + span').evaluateAll(labels =>
    labels.length > 0 && labels.every(el => {
      const text = document.createRange()
      text.selectNodeContents(el)
      return text.getClientRects().length === 1 && el.scrollWidth <= el.closest('li').clientWidth
    })))
})

test('camera preview tap holds an average and accepts a metered camera exposure', async t => {
  const { page, click, ev, result } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera/)
  await page.getByText(/^Live .*stops/).waitFor()
  await page.locator('video').locator('..').click()
  await page.getByText(/^Held .*stops/).waitFor()
  await page.locator('main').getByText(/stops vs 18%/).waitFor()
  assert.equal(await result.count(), 0)
  await click('Set reference')
  await page.getByLabel('Reference source').selectOption('camera')
  await page.getByLabel('Reference aperture').selectOption('16')
  await page.getByLabel('Reference shutter').selectOption(String(1/125))
  await page.getByLabel('Reference ISO').selectOption('400')
  await click(/^Apply$/i)
  assert.equal(await ev(), 13)
  await click('Zone System')
  assert.equal(await result.count(), 0)
  await click('Meter center')
  assert.equal(await ev(), 13)
  await click(/^Camera/)
  assert.equal(await result.count(), 0)
  await click(/^Measure$/)
  await result.waitFor()
  assert.equal(await ev(), 13)
  assert.equal(await page.evaluate(() => window.cameraRequests), 1)
})

test('mode picker separates average and zone spot from the shared tools', async t => {
  const { page } = await meter(t)
  const modes = page.locator('nav')
  assert.equal(await modes.getByRole('button').count(), 3)
  for (const name of ['Manual EV', 'Camera Average', 'Zone System Spot']) {
    assert(await modes.getByRole('button', { name, exact: true }).isVisible())
  }
  assert.deepEqual(await page.locator('main header button').allTextContents(), ['Save', 'Load', 'Log', 'Settings'])
})

test('older log entries use the current display format without rewriting storage', async t => {
  const { page, click } = await meter(t)
  const key = 'analog-meter:readings'
  const saved = JSON.stringify([{ id: 1, value: '12 EV \u00b7 ISO 100', detail: '24 mm \u00b7 EC 0 \u00b7 f/8 \u00b7 1/60' }])
  await page.evaluate(([key, saved]) => localStorage.setItem(key, saved), [key, saved])
  await page.reload()
  await click(/^Log$/)
  const row = await page.getByRole('dialog').locator('li').innerText()
  assert.match(row, /12 EV, ISO 100/)
  assert.match(row, /24 mm, EC 0, f\/8, 1\/60/)
  assert.equal(await page.evaluate(key => localStorage.getItem(key), key), saved)
})
