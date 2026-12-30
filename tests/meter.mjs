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

async function showPairs(page) {
  const toggle = page.locator('button[data-pairs][aria-expanded=false]')
  if (await toggle.isVisible()) await toggle.click()
}

async function openGroup(page, title) {
  const heading = page.locator('dialog summary, #panel-settings:visible summary').getByText(title, { exact: true })
  await heading.click()
}

async function openCalibration(page, label = 'Optional calibration') {
  const title = page.locator('#panel-settings summary').getByText(label, { exact: true })
  if (!await title.evaluate(el => el.closest('details').open)) await title.click()
  await page.waitForFunction(() => {
    const video = document.querySelector('video')
    return video?.srcObject && video.readyState >= 2 && !video.paused
  })
}

async function meter(t, locale = 'en-US', size = [640, 480]) {
  const context = await browser.newContext({ locale, viewport: { width: 375, height: 667 } })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  t.after(async () => {
    await context.close()
    assert.deepEqual(errors, [])
  })

  // 실제 장치 없이 거부 → 허용 → 영상 밝기 변경을 재현한다.
  await page.addInitScript(([w, h]) => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        async getUserMedia() {
          window.cameraRequests = (window.cameraRequests || 0) + 1
          if (!window.allowed) throw new DOMException('blocked', 'NotAllowedError')
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const context = canvas.getContext('2d')
          const paint = () => {
            context.fillStyle = window.light || '#777'
            context.fillRect(0, 0, w, h)
            if (window.brightEdges) {
              context.fillStyle = '#fff'
              context.fillRect(0, 0, w / 5, h)
              context.fillRect(w * 4 / 5, 0, w / 5, h)
            }
            if (window.right) {
              context.fillStyle = window.right
              context.fillRect(w * 2 / 3, 0, w / 3, h)
            }
          }
          paint()
          const stream = canvas.captureStream(12)
          const track = stream.getVideoTracks()[0]
          const timer = setInterval(() => {
            if (!stream.active) return clearInterval(timer)
            paint()
            track.requestFrame?.()
          }, 50)
          window.lastTrack = track
          if (window.metadata) window.lastTrack.getSettings = () => window.metadata
          return stream
        },
      },
    })
  }, size)
  await page.goto(server.resolvedUrls.local[0])
  const button = name => page.getByRole('button', { name }).or(page.getByRole('tab', { name }))
  const click = async name => {
    await button(name).click()
  }
  const preset = async action => {
    await click(/^Settings$/)
    if (await page.locator('#panel-settings').isVisible()) await openGroup(page, 'Presets')
    await page.locator('dialog, #panel-settings:visible').getByRole('button', { name: action, exact: true }).click()
  }
  const calibrate = async () => {
    await click('Set reference')
    await page.getByRole('spinbutton').fill('12')
    await page.keyboard.press('Enter')
    await page.locator('main output').waitFor()
  }
  const retry = async (reference = false) => {
    await click(/^Camera$/)
    await button('Retry camera').waitFor()
    assert.equal(await page.evaluate(() => window.cameraRequests), 1)
    await page.evaluate(() => { window.allowed = true })
    await click('Retry camera')
    await page.getByText(/^Live /).waitFor()
    await click(/^Exposure$/)
    await click(/^Meter$/)
    await page.getByText(/^Held /).waitFor()
    if (reference) await calibrate()
  }
  const ev = async () => Number((await page.locator('main output[aria-description]').getAttribute('aria-description')).split(' EV ')[1])
  const values = () => page.evaluate(() => [
    document.querySelector('button[aria-haspopup=dialog] strong')?.textContent,
    ...[...document.querySelectorAll('[role=slider]')].map(el => el.getAttribute('aria-valuenow')),
  ])

  const result = page.locator('main output')
  const activePair = page.getByRole('radiogroup').getByRole('radio', { checked: true })
  const iso = async value => {
    await click(/^Film speed/)
    const dial = page.getByRole('dialog').getByRole('slider')
    const start = Number(await dial.getAttribute('aria-valuenow'))
    if (value === 125 || start === 125) await dial.press(value === 125 ? 'ArrowRight' : 'ArrowLeft')
    else await page.getByRole('group', { name: 'Film speed' }).getByRole('button', { name: String(value), exact: true }).click()
    await click('Apply ISO ' + value)
    await button(new RegExp('^Film speed ISO ' + value)).waitFor()
  }
  return { page, button, click, retry, preset, calibrate, ev, values, result, activePair, iso }
}

// Wait for the requested scene itself, even when WebKit skips frame callbacks.
async function setScene(page, { light = '#777', right, brightEdges = false }) {
  await page.evaluate(scene => { Object.assign(window, scene) }, { light, right: right ?? null, brightEdges })
  await page.waitForFunction(([center, edge]) => {
    const video = document.querySelector('video')
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(video, 0, 0, 10, 1)
    const pixels = ctx.getImageData(0, 0, 10, 1).data
    return Math.abs(pixels[5 * 4] - center) < 5 && Math.abs(pixels[9 * 4] - edge) < 5
  }, [light, brightEdges ? '#fff' : right ?? light].map(gray => parseInt(gray[1], 16) * 17), { polling: 50, timeout: 10000 })
}

test('manual EV limits, fallback selection and keyboard navigation', async t => {
  const { page, button, activePair, result } = await meter(t)
  await page.getByRole('button', { name: 'Manual EV' }).click()
  await activePair.press('ArrowRight')
  assert.match(await result.innerText(), /f\/9/)
  await page.getByRole('tab', { selected: true }).press('Shift+Tab')
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Exposure compensation')
  const manual = page.getByRole('slider', { name: /Manual EV/ })
  await manual.press('Home')
  assert(await button(/Decrease by/).isDisabled())
  await page.getByText('f/9 out of range').waitFor()
  await activePair.click()
  assert.equal(await page.locator('main li').count(), 2)
  assert.match(await page.locator('main li').last().innerText(), /f\/1\.4\s*30"/)
  await manual.press('End')
  assert(await button(/Increase by/).isDisabled())
  await page.getByText('f/1.2 out of range').waitFor()
  await manual.press('Home')
  assert.match(await result.innerText(), /f\/1\.2/)
  const compensation = page.getByRole('slider', { name: 'Exposure compensation' })
  await compensation.press('ArrowRight')
  assert.equal(await page.locator('main li').count(), 1)
  await compensation.press('ArrowRight')
  await page.getByText(/Too dark\. Raise ISO/).waitFor()
  await compensation.press('ArrowLeft')
  assert.match(await result.innerText(), /f\/1\.2/)
})

test('theme and priority changes preserve or reset the aperture independently', async t => {
  const { page, click, result } = await meter(t)
  await page.getByRole('button', { name: 'Manual EV' }).click()
  const choose = async aperture => page.locator('main li label')
    .filter({ has: page.getByText(aperture, { exact: true }) }).click()
  await choose('f/1.6')
  const chosen = await result.innerText()
  await click(/^Settings$/)
  await openGroup(page, 'App settings')
  await page.getByRole('radio', { name: 'DARK' }).check()
  await click('Apply & view exposure')
  assert.equal(await result.innerText(), chosen)

  await click(/^Settings$/)
  await openGroup(page, 'App settings')
  await page.getByRole('radio', { name: 'SYSTEM' }).check()
  await openGroup(page, 'Preferred ranges')
  await page.getByRole('checkbox', { name: 'PREFERRED APERTURE RANGE', exact: true }).check()
  assert(await page.getByRole('combobox').evaluateAll(items => items.every(el => el.offsetHeight >= 44)))
  await page.getByRole('combobox', { name: 'MIN', exact: true }).selectOption('4')
  await click('Apply & view exposure')
  assert.match(await result.innerText(), /f\/4\n/)
  await choose('f/5.6')
  await click(/^Settings$/)
  await click(/^Exposure$/)
  assert.match(await result.innerText(), /f\/5\.6/)
  await click(/^Settings$/)
  await openGroup(page, 'Preferred ranges')
  await page.getByRole('checkbox', { name: 'PREFERRED APERTURE RANGE', exact: true }).uncheck()
  await click('Apply & view exposure')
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
  assert(await page.getByRole('tab', { name: 'Exposure' }).evaluate(el => el === document.activeElement))
  await click(/^Edit reference/)
  await referenceInput.fill('12')
  await click(/^Cancel$/i)
  assert.equal(await ev(), 15)
  await click(/^Edit reference/)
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
  await page.getByText(/^Live /).waitFor()
  await click(/^Exposure$/)
  await click(/^Meter$/)
  assert.equal(await result.count(), 0)
  await page.getByText(/^Held /).waitFor()
  assert(await reference.isEnabled())
  await click('Set reference')
  await referenceInput.fill('12')
  await page.keyboard.press('Enter')

  await iso(125)
  await iso(100)
  assert.equal(await ev(), 12)
})

test('zone placement, failed spot recovery and disconnect', async t => {
  const { page, retry, button, click, ev, result, calibrate } = await meter(t)
  await retry(true)
  const normal = await ev()
  await click(/^Spot$/)
  await button(/^Meter$/).waitFor()
  await click('Select Zone III')
  await page.locator('video').locator('..').click()
  await button(/^Remeasure$/).waitFor()
  assert.equal(await ev(), normal + 2)
  await click('Select Zone VII')
  assert.equal(await ev(), normal - 2)
  const scene = (light, right) => setScene(page, { light, right })
  await scene('#eee')
  assert.equal(await ev(), normal - 2)
  await click(/^Remeasure$/)
  await button(/^Remeasure$/).waitFor()
  const bright = await ev()
  assert(bright > normal - 2)

  // A rejected spot retains the target, never the previous exposure.
  await scene('#777', '#000')
  const preview = page.locator('video').locator('..')
  const box = await preview.boundingBox()
  await preview.click({ position: { x: box.width * 0.85, y: box.height * 0.55 } })
  await page.getByText('Too dark to read').waitFor()
  assert.equal(await result.count(), 0)
  assert(await button(/^Remeasure$/).isVisible())
  assert.equal(await page.locator('main small[aria-live]').innerText(), 'Tap a different spot or try again in more light')
  await scene('#777', '#eee')
  await click(/^Remeasure$/)
  assert.equal(await ev(), bright)
  await scene('#777', '#fff')
  await click(/^Remeasure$/)
  await page.getByText('Highlights clipped').waitFor()
  await page.locator('video').evaluate(video => {
    video.srcObject.getVideoTracks()[0].dispatchEvent(new Event('ended'))
  })
  await click('Retry camera')
  await click(/^Exposure$/)
  await button(/^Meter$/).waitFor()
  assert.equal(await page.getByText('Highlights clipped').count(), 0)
  await click(/^Meter$/)
  assert.equal(await result.count(), 0)
  await calibrate()
  assert.equal(await ev(), normal - 2)
  await scene('#777')
  await click(/^Average$/)
  await page.getByText(/^Live .*EV/).waitFor()
  assert.equal(await ev(), normal)
})

test('preset restore, modal focus and rotation across portrait and landscape sizes', async t => {
  const { page, preset, retry, button, click, values, activePair, iso } = await meter(t)
  await preset('Save')
  await page.getByRole('textbox').fill('Film test')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.reload()
  await retry(true)
  await page.emulateMedia({ colorScheme: 'dark' })
  await button(/^Settings$/).press('Enter')
  await openGroup(page, 'App settings')
  await page.getByRole('radio', { name: 'LIGHT' }).check()
  await click('CANCEL')
  assert(await button(/^Exposure$/).evaluate(el => document.activeElement === el))
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await click(/^Settings$/)
  await openGroup(page, 'App settings')
  await page.getByRole('radio', { name: 'LIGHT' }).check()
  await click('Apply & view exposure')
  await page.locator('html[data-theme=light]').waitFor()
  const original = await values()
  await iso(125)
  assert.notDeepEqual(await values(), original)
  await preset('Load')
  await click('Film test ISO')
  assert.deepEqual(await values(), original)

  for (const [width, height] of [[320, 568], [375, 667], [390, 741], [700, 741], [390, 844], [480, 320], [568, 320], [844, 390], [768, 1024]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.deepEqual(await values(), original, 'rotation changed dial values')
    await showPairs(page)
    assert(await activePair.evaluate(input => {
      const list = input.closest('ul').getBoundingClientRect()
      const item = input.getBoundingClientRect()
      return item.left >= list.left - 1 && item.right <= list.right + 1 &&
        item.top >= list.top - 1 && item.bottom <= list.bottom + 1 &&
        item.width >= 44 && item.height >= 44
    }), `selected pair clipped at ${width}×${height}`)
    const bottom = await page.getByRole('slider', { name: 'Exposure compensation' }).evaluate(el => el.getBoundingClientRect().bottom)
    assert(bottom <= height + 1, `dial overflow at ${width}×${height}`)
    assert(await page.getByRole('tablist').evaluate(el => el.scrollWidth <= el.clientWidth), `toolbar overflow at ${width}×${height}`)
    await click(/^Settings$/)
    await page.getByRole('tabpanel').waitFor()
    assert(await page.getByRole('tabpanel').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    await click(/^Exposure$/)
    await preset('Load')
    await click('Film test ISO')
  }
})

test('preset quota failure keeps a temporary copy and preserves saved data', async t => {
  const { page, preset, button, click } = await meter(t)
  await preset('Save')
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
  await preset('Save')
  await page.getByRole('textbox').fill('Session only')
  await page.keyboard.press('Enter')
  await page.getByRole('alert').waitFor()
  await page.keyboard.press('Escape')
  await preset('Load')
  await click('Session only ISO')
  await page.reload()
  await preset('Load')
  assert.equal(await button('Session only ISO').count(), 0)
  assert(await button('Film test ISO').isVisible())
})

test('legacy frame stops stay centered and accessible after scrolling', async t => {
  const { page, preset, click, retry, result, values } = await meter(t)
  await page.evaluate(() => {
    localStorage.setItem('analog-meter:presets', JSON.stringify([
      { id: 'legacy', name: 'Legacy', iso: 150, ec: 2 / 3, focalZoom: 2 },
    ]))
  })
  await page.reload()
  await retry()
  await preset('Load')
  await click('Legacy ISO 160, EC +0.7, 48mm')
  await click(/^Exposure$/)
  const frame = page.getByRole('slider', { name: /Focal length/ })
  await frame.waitFor()
  assert.deepEqual(await values(), ['ISO 160 ▾', '48', '0.7'])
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
  await click(/^Camera$/)
  await page.waitForFunction(() => !!window.grant)
  await click('Manual EV')
  await page.evaluate(() => window.grant())
  await page.waitForFunction(() => window.lastTrack?.readyState === 'ended')
  assert.equal(await ev(), 12)
  assert.equal(await page.locator('video').count(), 0)
})

test('closing a full preset panel keeps all ten until replacement is submitted', async t => {
  const { page, preset, click } = await meter(t)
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
  await preset('Save')
  await page.getByText(/Replace the oldest preset, “Film 0”/).waitFor()
  await page.keyboard.press('Escape')
  assert.equal((await names())[0], 'Film 0')
  await preset('Save')
  await page.getByRole('textbox').fill('Replacement')
  await click(/^Replace$/i)
  const saved = await names()
  assert.equal(saved.length, 10)
  assert.equal(saved[0], 'Film 1')
  assert.equal(saved.at(-1), 'Replacement')
})

async function setHidden(page, hidden) {
  await page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { value, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
}

test('backgrounding preserves the reference draft and reuses a live camera', async t => {
  const { page, click, button, retry, ev } = await meter(t)
  await retry()
  await click('Set reference')
  const input = page.getByRole('spinbutton')
  await input.fill('13')
  await setHidden(page, true)
  assert.equal(await input.inputValue(), '13')
  assert.equal(await page.evaluate(() => window.lastTrack.enabled), false)
  await page.locator('video').evaluate(video => video.pause())
  await setHidden(page, false)
  await page.waitForFunction(() => !document.querySelector('video').paused && window.lastTrack.enabled)
  assert.equal(await page.evaluate(() => window.cameraRequests), 2)
  await input.press('Enter')
  assert.equal(await ev(), 13)
  await setHidden(page, true)
  await setHidden(page, false)
  await button('Resume live').waitFor()
  assert.equal(await ev(), 13)
  await click('Resume live')
  await page.getByText(/^Live .*13\.0 EV/).waitFor()
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 1)
})

test('return after track loss reconnects once without losing the held reading or gear draft', async t => {
  const { page, click, retry, ev } = await meter(t)
  await retry(true)
  await click(/^Settings$/)
  const nd = page.getByLabel('ND FILTER')
  await nd.selectOption('3')
  await setHidden(page, true)
  await page.evaluate(() => window.lastTrack.stop())
  await setHidden(page, false)
  await setHidden(page, false)
  assert.equal(await page.evaluate(() => window.cameraRequests), 2)
  assert.equal(await nd.inputValue(), '3')
  await click('Apply & view exposure')
  await page.waitForFunction(() => window.cameraRequests === 3)
  assert.equal(await ev(), 9)
  await page.getByText(/^Held .*12\.0 EV/).waitFor()
})

test('a failed reconnect can be retried without discarding held EV or writing another reading', async t => {
  const {page, click, retry, ev, button} = await meter(t)
  await retry(true)
  await setHidden(page, true)
  await page.evaluate(() => {
    window.allowed = false
    window.lastTrack.stop()
  })
  await setHidden(page, false)
  await button('Retry camera').waitFor()
  assert.equal(await ev(), 12)
  await page.evaluate(() => { window.allowed = true })
  await click('Retry camera')
  await page.getByText(/^Held .*12\.0 EV/).waitFor()
  assert.equal(await ev(), 12)
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 1)
})

test('ending a track during resume recovers without resetting the current tab', async t => {
  const {page, click, retry} = await meter(t)
  await retry(true)
  await click(/^Log$/)
  await setHidden(page, true)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', {value:false, configurable:true})
    document.dispatchEvent(new Event('visibilitychange'))
    window.lastTrack.stop()
    window.lastTrack.dispatchEvent(new Event('ended'))
  })
  assert.equal(await page.evaluate(() => window.cameraRequests), 2)
  assert.equal(await page.getByRole('tab', {name:'Log', selected:true}).count(), 1)
  assert.equal(await page.locator('video').isVisible(), false)
  await click(/^Exposure$/)
  await page.waitForFunction(() => window.cameraRequests === 3)
  await page.getByText(/^Held .*12\.0 EV/).waitFor()
})

test('live metering updates after app switching without recording a new shot', async t => {
  const {page, click, ev} = await meter(t)
  await page.evaluate(() => { window.allowed = true; window.metadata = {iso:100, exposureTime:100, fNumber:2} })
  await click(/^Camera$/)
  await page.getByText(/^Live .*8\.6 EV/).waitFor()
  await setHidden(page, true)
  await page.evaluate(() => { window.metadata.iso = 400 })
  await setHidden(page, false)
  await page.getByText(/^Live .*6\.6 EV/).waitFor()
  assert.equal(await ev(), 6.6)
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 0)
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
  await click(/^Remeasure$/)
  assert.equal(await ev(), expected)
  await page.evaluate(() => {
    window.Worker = class {
      postMessage() { window.finishFrame = () => this.onmessage({ data: 0.6 }) }
      terminate() { window.finished = true }
    }
  })
  await click(/^Remeasure$/)
  await page.waitForFunction(() => !!window.finishFrame)
  await click(/^Spot$/)
  await page.evaluate(() => window.finishFrame())
  await page.waitForFunction(() => window.finished)
  await page.getByText(/^Live .*EV/).waitFor()
  assert.equal(await ev(), expected)
  assert.equal(await result.count(), 1)
})

test('landscape menus keep close and submit reachable while browsing settings', async t => {
  const { page, preset, button, click, retry, ev } = await meter(t)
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
  const settings = page.locator('#panel-settings')
  await openGroup(page, 'Preferred ranges')
  assert.equal(await settings.getByLabel('FASTEST').count(), 0)
  await settings.getByRole('checkbox', { name: 'PREFERRED SHUTTER SPEED RANGE' }).check()
  const fastest = Number(await settings.getByLabel('FASTEST').inputValue())
  const slowest = Number(await settings.getByLabel('SLOWEST').inputValue())
  assert(fastest < slowest)
  await openGroup(page, 'App settings')
  await settings.getByRole('link').scrollIntoViewIfNeeded()
  assert(await settings.getByRole('button', {name: 'Apply & view exposure'}).isVisible())
  await click(/^Cancel$/i)
  await preset('Save')
  await checkControls()
  await page.getByRole('textbox').fill('Test')
  await page.keyboard.press('Enter')
  await preset('Load')
  await checkControls()
  page.once('dialog', prompt => prompt.dismiss())
  await click('Delete preset Test')
  await click(/^Test ISO/)
  await retry()
  await click('Set reference')
  await page.getByRole('spinbutton').waitFor()
  await click(/^Cancel$/i)
  assert.equal(await dialog.count(), 0)
  assert.equal(await page.locator('main output').count(), 0)
  await click('Set reference')
  await page.getByRole('spinbutton').fill('12')
  await page.keyboard.press('Enter')
  assert.equal(await ev(), 12)
  await click(/^Edit reference/)
  assert.equal(await dialog.count(), 0)
  await click(/^Reset$/i)
  assert.equal(await page.locator('main output').count(), 0)
})

test('mode switches keep shared controls in place', async t => {
  const { page, click, button } = await meter(t)
  await page.getByRole('button', { name: 'Manual EV' }).click()
  const positions = () => page.evaluate(() =>
    ['nav', '[role=tablist]', '#tab-settings', 'main output', 'header:has(nav)', 'header button[aria-haspopup=dialog]'].map(selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect()
      return [x, y, width, height]
    }))
  for (const [width, height] of [[375, 667], [320, 500], [320, 568], [390, 741], [390, 844], [480, 320], [568, 320], [844, 390]]) {
    await page.setViewportSize({ width, height })
    assert(await page.locator('nav button, [role=tab]').evaluateAll(buttons =>
      buttons.every(button => {
        const box = button.getBoundingClientRect()
        return box.width >= 44 && box.height >= 44 && button.scrollWidth <= button.clientWidth
      })
    ), `toolbar at ${width}×${height}`)
    const manual = await positions()
    await page.evaluate(() => { window.allowed = false })
    await click(/^Camera$/)
    await button('Retry camera').waitFor()
    const tabs = page.getByRole('tablist')
    const bounds = await tabs.boundingBox()
    assert(bounds.y > height - 75)
    assert.deepEqual([bounds.x, bounds.y, bounds.width, bounds.height], manual[1], 'tab position across modes')
    await page.evaluate(() => { window.allowed = true })
    await click('Retry camera')
    await page.getByText(/^Live /).waitFor()
    for (const name of ['Log', 'Settings', 'Exposure']) {
      await page.getByRole('tab', { name, exact: true }).click()
      const tabBox = await tabs.boundingBox()
      assert.deepEqual(tabBox, bounds)
      const content = await page.getByRole('tabpanel').boundingBox()
      assert(content.y + content.height <= tabBox.y + 1)
    }
    const video = page.locator('video')
    const preview = await video.boundingBox()
    const measure = await button(/^Meter$/).boundingBox()
    assert(await page.getByRole('tablist').evaluate(header =>
      header.scrollWidth <= header.clientWidth && [...header.querySelectorAll('button')].every(el => {
        const rect = el.getBoundingClientRect()
        return rect.width >= 44 && rect.height >= 44 && el.scrollWidth <= el.clientWidth
      })
    ), `camera toolbar at ${width}×${height}`)
    await click(/^Spot$/)
    assert.deepEqual(await tabs.boundingBox(), bounds, `zone at ${width}×${height}`)
    assert.deepEqual(await video.boundingBox(), preview)
    assert.deepEqual(await button(/^Meter$/).boundingBox(), measure)
    assert(await page.getByRole('group', { name: 'Target zone' }).evaluate(el =>
      el.scrollWidth <= el.clientWidth && [...el.children].every(button => {
        const box = button.getBoundingClientRect()
        return box.width >= 44 && box.height >= 44
      })
    ))
    if ((width === 320 && height === 568) || (width === 480 && height === 320)) {
      await click(/^Meter$/)
      const compare = await button(/^Compare$/).boundingBox()
      const resume = await button('Resume live').boundingBox()
      assert(compare.width >= 44 && compare.height >= 44 && resume.width >= 44 && resume.height >= 44)
      assert(resume.y + resume.height <= compare.y)
      const pane = await page.locator('header:has(nav)').boundingBox()
      assert(resume.x >= pane.x && resume.x + resume.width <= pane.x + pane.width)
      await click('Resume live')
      await button(/^Meter$/).waitFor()
    }
    await click(/^Average$/)
    assert.deepEqual(await video.boundingBox(), preview)
    await click(/^Manual EV$/)
    assert.deepEqual(await positions(), manual)
  }
})

test('35mm average excludes bright sides in portrait and includes them only after selecting landscape', async t => {
  const { page, click } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  const live = page.getByText(/^Live .*stops/)
  await live.waitFor()
  await click(/Photo orientation/)
  await click(/^Exposure$/)
  const baseline = await live.innerText()
  await setScene(page, { brightEdges: true })
  await click(/^Meter$/)
  assert.equal(await page.getByText(/^Held /).innerText(), baseline.replace('Live', 'Held'))
  await click('Resume live')
  assert.equal(await live.innerText(), baseline)
  await page.setViewportSize({ width: 667, height: 375 })
  assert.equal(await live.innerText(), baseline)
  await click(/Photo orientation/)
  await page.waitForFunction(() => {
    const frame = document.querySelector('video + div').getBoundingClientRect()
    return Math.abs(frame.width - frame.height * 3 / 2) < 1
  })
  await page.getByText(/^Live [ +]*[1-9]/).waitFor()
})

test('preview and metering frame keep square corners when zooming', async t => {
  const { page, retry } = await meter(t)
  await retry()
  await page.getByRole('button', { name: /Photo orientation/ }).click()
  const dial = page.getByRole('slider', { name: /Focal length/ })
  const guide = page.locator('video + div')
  const radius = el => getComputedStyle(el).borderRadius
  const video = await page.locator('video').boundingBox()
  for (const key of ['Home', 'ArrowRight', 'End', 'ArrowLeft', 'Home']) {
    await dial.press(key)
    assert.equal(await guide.evaluate(radius), '0px', key)
    const frame = await guide.boundingBox()
    assert(Math.abs(frame.width - frame.height * 2 / 3) < 1)
    if (key === 'Home') assert(Math.abs(frame.height - video.height) < 1)
    else assert(frame.width < video.width)
  }
})

test('preset changes and repeated menu visits keep toolbar and close targets stable', async t => {
  const { page, preset, click, button } = await meter(t)
  const toolbar = () => page.locator('[role=tablist] button').evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().toJSON()))
  const initial = await toolbar()
  await preset('Save')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual(await toolbar(), initial)

  for (const [width, height] of [[375, 667], [320, 568], [480, 320]]) {
    await page.setViewportSize({ width, height })
    const before = await toolbar()
    let close
    for (const menu of ['Settings', 'Load', 'Save', 'Settings', 'Save', 'Load']) {
      if (menu === 'Settings') {
        await click(/^Settings$/)
        assert.deepEqual(await toolbar(), before)
        await click(/^Exposure$/)
        continue
      }
      await preset(menu)
      const target = await button(/^Close$/).boundingBox()
      close ??= target
      assert.deepEqual(target, close, menu)
      assert.deepEqual(await toolbar(), before)
      await click(/^Close$/)
      assert.deepEqual(await toolbar(), before)
    }
  }
})

test('relative preview uses a reference for live pairs and logs only explicit holds', async t => {
  const { page, click, result, ev, button } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await page.getByText(/^Live .*stops/).waitFor()
  await click(/^Exposure$/)
  await page.evaluate(() => { window.light = '#bbb' })
  await page.getByText(/^Live \+1\.\d stops/).waitFor()
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  assert.equal(await result.count(), 0)
  await click('Set reference')
  await page.getByRole('spinbutton').fill('15')
  await page.keyboard.press('Enter')
  assert.equal(await ev(), 15)
  await click('Resume live')
  await page.getByText(/^Live .*EV/).waitFor()
  assert.equal(await ev(), 15)
  await click(/^Meter$/)
  await page.getByText(/^Held .*EV/).waitFor()
  await result.waitFor()
  await page.reload()
  await click(/^Log/)
  const rows = page.locator('dialog li, #panel-log li')
  assert.equal(await rows.count(), 2)
  assert.match(await rows.first().innerText(), /15.0 EV.*ISO 100/s)
  await button(/^Exposure$/).press('Enter')
})

test('compare a frozen highlight with Zone III without changing exposure', async t => {
  const { page, click, retry, ev, button } = await meter(t)
  await page.evaluate(() => { window.right = '#eee' })
  await retry(true)
  await click(/^Spot$/)
  await click('Select Zone III')
  await click(/^Meter$/)
  const locked = await ev()
  await click(/^Compare$/)
  await setScene(page, { right: '#000' })
  const preview = page.locator('video').locator('..')
  const box = await preview.boundingBox()
  await preview.click({ position: { x: box.width * 0.85, y: box.height * 0.55 } })
  await page.locator('[data-comparison]').filter({hasText:/Probe V/}).waitFor()
  assert.match(await page.locator('[data-comparison]').innerText(), /\+2\./)
  assert.equal(await ev(), locked)
  await click('Select Zone IV')
  await page.locator('[data-comparison]').filter({hasText:/Probe VI/}).waitFor()
  assert.equal(await ev(), locked - 1)
  assert((await button('Resume live').boundingBox()).height >= 44)
  const compare = button(/^Compare$/)
  assert.equal(await compare.getAttribute('aria-pressed'), 'true')
  await compare.press('Enter')
  await page.getByText(/^Held .*EV/).waitFor()
  assert.equal(await page.locator('canvas').count(), 0)
  assert.equal(await ev(), locked - 1)
  await compare.press('Enter')
  await page.locator('[data-comparison]').filter({hasText:/Probe VI/}).waitFor()
  await click('Resume live')
  await page.getByText(/^Live .*EV/).waitFor()
  assert.equal(await ev(), locked - 1)
})

test('a reported automatic exposure change invalidates the reference', async t => {
  const { page, retry, click, result } = await meter(t)
  await retry()
  await page.evaluate(() => { window.lastTrack.getSettings = () => ({ iso: 100, exposureTime: 10 }) })
  await click(/^Remeasure$/)
  await click(/^Settings$/)
  await openCalibration(page)
  await click('Calibrate with known EV')
  await click('Set reference')
  await page.getByRole('spinbutton').fill('13')
  await page.keyboard.press('Enter')
  await result.waitFor()
  await page.evaluate(() => { window.lastTrack.getSettings = () => ({ iso: 200, exposureTime: 10 }) })
  await click(/^Remeasure$/)
  await page.getByText(/^Held .*stops/).waitFor()
  await page.getByRole('tabpanel').getByText(/Camera exposure changed/).waitFor()
  assert.equal(await result.count(), 0)
})

async function clearMeterLog(page) {
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Delete all readings' }).click()
  await page.locator('dialog li, #panel-log li').first().waitFor({ state: 'hidden' })
}

test('reference edits preserve ISO at capture time', async t => {
  const { page, click, retry, iso, calibrate } = await meter(t)
  await retry()
  await iso(125)
  await calibrate()
  await click(/^Log$/)
  const row = page.locator('dialog li, #panel-log li')
  assert.match(await row.innerText(), /12\.0 EV.*ISO 100/s)
})

test('resetting a reference does not revive a cleared reading', async t => {
  const { page, click, retry } = await meter(t)
  await retry(true)
  await click(/^Log$/)
  const row = page.locator('dialog li, #panel-log li')
  await clearMeterLog(page)
  await click(/^Exposure$/)
  await click(/^Edit reference/)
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
  const rows = page.locator('dialog li, #panel-log li')
  await rows.first().waitFor()
  const second = await page.context().newPage()
  await second.goto(page.url())
  await second.getByRole('tab', { name: 'Log', exact: true }).click()
  await clearMeterLog(second)
  await rows.first().waitFor({ state: 'hidden' })
  await click(/^Exposure$/)
  await click(/^Remeasure$/)
  await page.getByText(/^Held /).waitFor()
  const remote = second.locator('#panel-log li')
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
    await setScene(page, { light })
    await click(light === '#000' ? /^Remeasure$/ : /^Meter$/)
    await page.getByText(message).waitFor()
    assert.equal(await result.count(), 0)
    await page.evaluate(() => { window.light = '#777' })
    await page.getByText(/^Live .*12\.0 EV/).waitFor()
    assert.equal(await result.count(), 1)
  }
  await click(/^Log$/)
  assert.equal(await page.locator('dialog li, #panel-log li').count(), 1)
})

test('rotating a comparison keeps the frozen frame proportional and taps inside the image', async t => {
  const { page, click, retry } = await meter(t)
  await page.evaluate(() => { window.right = '#eee' })
  await retry()
  await click(/^Spot$/)
  await click('Select Zone III')
  await click(/^Meter$/)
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
  await page.getByText(/3 spots, brightness range 2\./).waitFor()
  await click(/^Settings$/)
  await openGroup(page, 'App settings')
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ja')
  await click('APPLY')
  await click(/^露出$/)
  await page.getByText(/3点、明暗差 2\./).waitFor()
  assert.equal(await page.getByRole('button', { name: 'ゾーンIIIを選択' }).getAttribute('aria-pressed'), 'true')
  assert(await frame.isVisible())
})

test('camera limits, hold shutter, ND and preset restore', async t => {
  const {page, preset, click, result, iso, ev} = await meter(t)
  await page.getByRole('button', { name: 'Manual EV' }).click()
  const choose = (name, value) => page.getByRole('combobox', {name, exact:true}).selectOption(String(value))
  await click('Lock shutter speed')
  await click(/^Settings$/)
  await openGroup(page, 'Camera gear')
  await choose('STOP INCREMENTS', 1)
  await choose('WIDEST', 4)
  await choose('NARROWEST', 11)
  await choose('SHORTEST', 1/125)
  await click('Apply & view exposure')
  assert.equal(await page.locator('main li').count(), 3)
  assert.match(await result.innerText(), /1\/60/)
  await iso(200)
  assert.match(await result.innerText(), /f\/11.*1\/60/s)
  await preset('Save')
  await page.getByRole('textbox').fill('Body')
  await page.keyboard.press('Enter')
  await click(/^Settings$/)
  await choose('ND FILTER', 3)
  await click('Apply & view exposure')
  assert.equal(await ev(), 10)
  await page.reload()
  await click('Manual EV')
  assert.equal(await ev(), 10)
  await preset('Load')
  assert.match(await page.getByRole('dialog').innerText(), /f\/4 to f\/11/)
  await click(/^Body ISO/)
  assert.equal(await ev(), 13)
  await click(/^Settings$/)
  assert.equal(await page.getByRole('combobox', {name:'ND FILTER'}).inputValue(), '0')
  await openGroup(page, 'Camera gear')
  assert.equal(await page.getByRole('combobox', {name:'SHORTEST'}).inputValue(), String(1/125))
})

test('Bulb shutter opens a manual timer with optional film correction', async t => {
  const {page, click, result} = await meter(t)
  await page.getByRole('button', { name: 'Manual EV' }).click()
  await click(/^Settings$/)
  await openGroup(page, 'Camera gear')
  await page.getByRole('checkbox', {name:/Bulb/}).check()
  await page.getByRole('combobox', {name:'ND FILTER'}).selectOption('12')
  await click('Apply & view exposure')
  assert.match(await result.innerText(), /B 64"/)
  await page.setViewportSize({ width: 480, height: 320 })
  const timerButton = page.getByRole('button', { name: 'Exposure timer' })
  const caption = timerButton.locator('..')
  assert.match(await caption.innerText(), /ND 12 EV/)
  assert((await caption.boundingBox()).height <= 44)
  await timerButton.click()
  const power = page.getByRole('spinbutton', {name:'Reciprocity failure exponent'})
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
  await page.getByRole('button', { name: 'Manual EV' }).click()
  await page.setViewportSize({width:320, height:568})
  await click(/^Settings$/)
  await page.getByLabel('ND FILTER').selectOption('20')
  await openGroup(page, 'Camera gear')
  await page.getByLabel(/Bulb/).check()
  await click('Apply & view exposure')
  await page.getByRole('button', {name:/Exposure timer/}).waitFor()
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
  await click(/^Camera$/)
  await page.getByText(/^Live .*stops/).waitFor()
  await page.locator('video').locator('..').click()
  await page.getByText(/^Held .*stops/).waitFor()
  assert.equal(await page.getByRole('spinbutton').count(), 0)
  await click('Set reference')
  await page.getByRole('spinbutton').waitFor()
  assert.equal(await result.count(), 0)
  await page.getByLabel('Reference source').selectOption('camera')
  await page.getByLabel('Reference aperture').selectOption('16')
  await page.getByLabel('Reference shutter').selectOption(String(1/125))
  await page.getByLabel('Reference ISO').selectOption('400')
  await click(/^Apply$/i)
  assert.equal(await ev(), 13)
  await click(/^Spot$/)
  await page.getByText(/^Live .*EV/).waitFor()
  assert.equal(await ev(), 13)
  await click(/^Meter$/)
  assert.equal(await ev(), 13)
  await click(/^Average$/)
  await page.getByText(/^Live .*EV/).waitFor()
  assert.equal(await ev(), 13)
  await click(/^Meter$/)
  await page.getByText(/^Held .*EV/).waitFor()
  await result.waitFor()
  assert.equal(await ev(), 13)
  assert.equal(await page.evaluate(() => window.cameraRequests), 1)
})

test('mode picker separates average and zone spot from the shared tools', async t => {
  const { page, click } = await meter(t)
  const modes = page.locator('nav')
  assert.equal(await modes.getByRole('button').count(), 2)
  for (const name of ['Manual EV', 'Camera']) {
    assert(await modes.getByRole('button', { name, exact: true }).isVisible())
  }
  assert.deepEqual(await page.getByRole('tab').allTextContents(), ['Settings', 'Exposure', 'Log'])
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  const patterns = page.getByRole('group', { name: 'Metering pattern' })
  await patterns.waitFor()
  assert.deepEqual(await patterns.getByRole('button').allTextContents(), ['Average', 'Spot'])
  assert.equal(await patterns.getByRole('button', { pressed: true }).innerText(), 'Average')
})

test('log scrollbar aligns with the exposure pairs list across tab changes', async t => {
  const { page, click, retry } = await meter(t)
  await page.evaluate(() => {
    localStorage['analog-meter:readings'] = JSON.stringify(Array.from({ length: 12 },
      (_, id) => ({ id, value: '12 EV', detail: 'ISO 100' })))
  })
  await page.reload()
  await page.setViewportSize({ width: 390, height: 844 })
  await retry(true)
  const right = el => el.getBoundingClientRect().right
  await showPairs(page)
  const edge = await page.locator('#panel-meterTab [role=radiogroup]').evaluate(right)
  await click(/^Log$/)
  const log = page.locator('#panel-log')
  assert.equal(await log.evaluate(right), edge)
  // A nested scroll container can trap swipes even when its own content fits.
  assert.equal(await log.locator('ol').evaluate(el => getComputedStyle(el).overflowY), 'visible')
  await log.locator('li').first().hover()
  await page.mouse.wheel(0, 150)
  await page.waitForFunction(() => document.querySelector('#panel-log').scrollTop > 0)
  // Linux WebKit animates wheel input across multiple frames.
  const position = await log.evaluate(async el => {
    let previous = el.scrollTop
    for (let stable = 0; stable < 5;) {
      await new Promise(resolve => requestAnimationFrame(resolve))
      stable = el.scrollTop === previous ? stable + 1 : 0
      previous = el.scrollTop
    }
    return previous
  })
  await click(/^Exposure$/)
  await click(/^Log$/)
  assert.equal(await log.evaluate(el => el.scrollTop), position)
})

test('older log entries use the current display format without rewriting storage', async t => {
  const { page, click } = await meter(t)
  const key = 'analog-meter:readings'
  const saved = JSON.stringify([{ id: 1, value: '12 EV \u00b7 ISO 100', detail: '24 mm \u00b7 EC 0 \u00b7 f/8 \u00b7 1/60' }])
  await page.evaluate(([key, saved]) => localStorage.setItem(key, saved), [key, saved])
  await page.reload()
  await click(/^Camera$/)
  await click(/^Log$/)
  const row = await page.locator('#panel-log li').innerText()
  assert.match(row, /12 EV, ISO 100/)
  assert.match(row, /24 mm, EC 0, f\/8, 1\/60/)
  assert.equal(await page.evaluate(key => localStorage.getItem(key), key), saved)
})

test('restored camera starts with the ordinary selected tab and keeps keyboard focus visible', async t => {
  const { page, click } = await meter(t)
  await page.addInitScript(() => { window.allowed = true })
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await page.getByText(/^Live /).waitFor()
  await page.reload()
  const tab = page.getByRole('tab', { name: 'Exposure', selected: true })
  await tab.waitFor()
  const appearance = () => tab.evaluate(el => {
    const style = getComputedStyle(el)
    return [style.outlineStyle, style.borderRadius, style.backgroundColor, getComputedStyle(el, '::after').backgroundColor]
  })
  const startup = await appearance()
  assert.equal(await tab.evaluate(el => el === document.activeElement), false)
  await click(/^Log$/)
  await click(/^Exposure$/)
  assert.deepEqual(await appearance(), startup)
  await tab.press('ArrowRight')
  await page.getByRole('tab', { name: 'Log' }).press('ArrowLeft')
  assert(await tab.evaluate(el => el === document.activeElement && el.matches(':focus-visible')))
})

test('camera metadata drives live pairs without creating log entries or leaking stale values', async t => {
  const { page, click, ev, result } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await page.getByText(/^Live .*stops/).waitFor()
  assert.equal(await result.count(), 0)
  const metadata = settings => page.evaluate(value => {
    window.metadata = value
    window.lastTrack.getSettings = () => window.metadata
  }, settings)
  await metadata({ iso: 100, exposureTime: 100, fNumber: 2 })
  await page.getByRole('tab', { name: 'Exposure', selected: true }).waitFor()
  await click(/^Exposure$/)
  await result.waitFor()
  await showPairs(page)
  await page.locator('main output[aria-description$="EV 8.6"]').waitFor()
  assert.equal(await ev(), 8.6)
  await metadata({ iso: 200, exposureTime: 100, fNumber: 2 })
  await page.locator('main output[aria-description$="EV 7.6"]').waitFor()
  await click(/^Log$/)
  assert.equal(await page.locator('dialog li, #panel-log li').count(), 0)
  await click(/^Exposure$/)
  await result.waitFor()
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  await metadata({ iso: 200, exposureTime: 100 })
  assert.equal(await ev(), 7.6)
  await click('Resume live')
  await page.getByText(/^Live .*stops/).waitFor()
  assert.equal(await result.count(), 0)
  await click(/^Log$/)
  const entries = page.locator('dialog li, #panel-log li')
  assert.equal(await entries.count(), 1)
  assert.match(await entries.innerText(), /7\.6 EV/)
  assert.doesNotMatch(await entries.innerText(), /Camera estimate/)
})

test('saved spot placement restores within the selected source without starting a camera', async t => {
  const { page, preset, click, retry, button } = await meter(t)
  await retry()
  await click(/^Spot$/)
  await click('Select Zone III')
  await preset('Save')
  await page.getByRole('textbox').fill('Shadow detail')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await click('Select Zone VII')
  await click(/^Average$/)
  await click(/^Manual EV$/)
  await page.reload()
  await preset('Load')
  await click(/^Shadow detail ISO/)
  await click(/^Settings$/)
  await page.locator('summary').getByText('Shadow detail', { exact: true }).waitFor()
  assert.equal(await button(/^Manual EV$/).getAttribute('aria-pressed'), 'true')
  assert.equal(await page.evaluate(() => window.cameraRequests ?? 0), 0)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  assert.equal(await button(/^Spot$/).isVisible(), false)
  await click(/^Exposure$/)
  assert.equal(await button(/^Spot$/).getAttribute('aria-pressed'), 'true')
  assert.equal(await button(/^Select Zone III$/).getAttribute('aria-pressed'), 'true')
  await click(/^Exposure$/)
  await click(/^Meter$/)
  await click('Resume live')
  await page.getByText(/^Live .*stops/).waitFor()
  await click(/^Manual EV$/)
  await click(/^Camera$/)
  await click(/^Exposure$/)
  await button(/^Meter$/).waitFor()
  assert.equal(await button(/^Select Zone III$/).getAttribute('aria-pressed'), 'true')
  await click(/^Select Zone V$/)
  await click(/^Settings$/)
  await page.locator('summary').getByText('Shadow detail (edited)').waitFor()
})

test('settings drafts survive preset visits and focus returns to pairs', async t => {
  const { page, button, ev } = await meter(t)
  await page.getByRole('button', { name: 'Manual EV' }).click()
  const settings = button(/^Settings$/)
  await settings.press('Enter')
  await openGroup(page, 'Presets')
  const save = button(/^Save$/)
  const load = button(/^Load$/)
  assert(await save.isEnabled())
  assert(await load.isDisabled())
  await save.press('Enter')
  const name = page.getByRole('textbox')
  assert(await name.evaluate(el => document.activeElement === el))
  await name.fill('Travel')
  await page.keyboard.press('Enter')
  assert(await button(/^Exposure$/).evaluate(el => document.activeElement === el))
  await settings.press('Enter')
  await openGroup(page, 'Presets')
  assert(await load.isEnabled())
  await page.getByLabel('ND FILTER').selectOption('3')
  assert(await load.isDisabled())
  assert(await save.isDisabled())
  await page.keyboard.press('Escape')
  assert.equal(await ev(), 12)
  await settings.press('Enter')
  await openGroup(page, 'Presets')
  await load.press('Enter')
  await button(/^Travel ISO/).press('Enter')
  assert(await button(/^Exposure$/).evaluate(el => document.activeElement === el))
})

test('confirmed phone aperture supplements partial metadata only for the open session', async t => {
  const { page, click, result, ev } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await page.getByText(/^Live .*stops/).waitFor()
  const aperture = page.getByRole('spinbutton', { name: /phone lens aperture/i })
  await click(/^Settings$/)
  await openCalibration(page)
  assert.equal(await aperture.count(), 0, 'Aperture alone cannot recover missing ISO or duration')
  await page.evaluate(() => {
    window.metadata = { iso: 100, exposureTime: 100 }
    window.lastTrack.getSettings = () => window.metadata
  })
  await aperture.fill('0')
  assert(await page.getByRole('button', { name: 'Apply and meter' }).isDisabled())
  await aperture.fill('2')
  await click(/^Exposure$/)
  assert.equal(await result.count(), 0)
  await click(/^Settings$/)
  await openCalibration(page)
  assert.equal(await aperture.inputValue(), '2')
  await click('Apply and meter')
  await result.waitFor()
  assert.equal(await ev(), 8.6)
  await click(/^Manual EV$/)
  await page.evaluate(() => { window.metadata = { iso: 100, exposureTime: 100 } })
  await click(/^Camera$/)
  await click(/^Settings$/)
  await openCalibration(page)
  assert.equal(await aperture.inputValue(), '')
  assert.equal(await result.count(), 0)
})

test('system language, explicit override, cancel and restore', async t => {
  const { page, click } = await meter(t, 'ko-KR')
  const lang = () => page.locator('html').getAttribute('lang')
  assert.equal(await lang(), 'ko')
  await click('설정')
  await openGroup(page, '앱 설정')
  await page.getByRole('combobox', { name: '언어', exact: true }).selectOption('ja')
  await click('취소')
  assert.equal(await lang(), 'ko')
  await click('설정')
  await openGroup(page, '앱 설정')
  await page.getByRole('combobox', { name: '언어', exact: true }).selectOption('ja')
  await click('적용')
  await page.reload()
  await page.getByRole('tab', { name: '設定' }).waitFor()
  assert.equal(await lang(), 'ja')
  await click(/^設定$/)
  await openGroup(page, 'アプリ設定')
  await page.getByRole('combobox', { name: '言語', exact: true }).selectOption('system')
  await click('適用')
  assert.equal(await lang(), 'ko')
})

test('language changes translate a camera error and held reference without reopening the camera', async t => {
  const { page, click, ev } = await meter(t, 'fr-FR')
  const system = locale => page.evaluate(locale => {
    Object.defineProperty(navigator, 'languages', { configurable: true, value: [locale] })
    window.dispatchEvent(new Event('languagechange'))
  }, locale)
  await click(/^Camera$/)
  await page.getByText(/Allow camera access/).waitFor()
  await system('ko-KR')
  await page.getByText(/사이트 설정에서 카메라/).waitFor()
  assert.equal(await page.evaluate(() => window.cameraRequests), 1)
  await page.evaluate(() => { window.allowed = true })
  await click('카메라 다시 열기')
  await click(/^노출$/)
  await click(/^측광$/)
  await page.getByText(/^측광 고정 .*스톱/).waitFor()
  await click('기준 EV 입력')
  const source = page.getByRole('combobox', { name: '입력 방식' })
  await source.selectOption('camera')
  assert(await page.getByRole('combobox').evaluateAll(items => items.length === 4 && items.every(el => el.offsetHeight >= 44)))
  await source.selectOption('ev')
  await page.getByRole('spinbutton').fill('12')
  await click('적용')
  assert.equal(await ev(), 12)
  await click(/^설정$/)
  await openGroup(page, '앱 설정')
  await page.getByRole('combobox', { name: '언어' }).selectOption('ja')
  await click('적용하고 노출 화면으로')
  await system('en-GB')
  await page.getByText(/^固定 .*12\.0 EV/).waitFor()
  assert.equal(await ev(), 12)
  assert.deepEqual(await page.evaluate(() => [window.cameraRequests, window.lastTrack.readyState]), [3, 'live'])
  await click('履歴')
  const rows = page.locator('dialog li, #panel-log li')
  await rows.getByText(/被写体 12\.0 EV/).waitFor()
  assert.equal(await rows.count(), 1)
})

test('language switching works in memory when browser storage is unavailable', async t => {
  const { page, click } = await meter(t)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError') } })
  })
  await page.reload()
  await click('Settings')
  await openGroup(page, 'App settings')
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ko')
  await click('APPLY')
  await page.getByRole('button', { name: /^필름 감도/ }).waitFor()
})

test('localized presets preserve names, gear and timer controls at narrow widths', async t => {
  const { page, click, button } = await meter(t, 'ja-JP')
  await click('EV入力')
  await page.setViewportSize({ width: 320, height: 568 })
  await click(/^設定$/)
  await page.getByLabel('NDフィルター').selectOption('12')
  await openGroup(page, '撮影機材')
  await page.getByLabel(/バルブ/).check()
  await click('適用')
  await click(/^設定$/)
  await openGroup(page, 'プリセット')
  await click('保存')
  const name = page.getByRole('textbox', { name: 'プリセット名' })
  assert.equal(await name.inputValue(), 'プリセット 1')
  await name.fill('夜景 400')
  await click('保存')
  await click(/^設定$/)
  await openGroup(page, 'アプリ設定')
  const language = page.getByRole('combobox', { name: '言語' })
  assert((await language.boundingBox()).height >= 44)
  await language.selectOption('ko')
  await openGroup(page, 'プリセット')
  assert(await button('読み込み').isEnabled())
  await click('読み込み')
  await page.keyboard.press('Escape')
  assert.equal(await language.inputValue(), 'ko')
  await click('適用')
  await click('설정')
  await page.getByLabel('ND 필터').selectOption('0')
  await click('적용')
  await click('설정')
  await openGroup(page, '프리셋')
  await click('불러오기')
  await click(/^夜景 400/)
  await click(/노출 타이머/)
  assert.equal(await page.getByRole('timer').innerText(), '64.0 s')
  await page.getByRole('spinbutton').fill('0')
  assert.match(await page.getByRole('alert').innerText(), /1 이상의 숫자/)
  assert(await button('시작').isDisabled())
  await page.keyboard.press('Escape')
  await click('설정')
  await openGroup(page, '앱 설정')
  assert.equal(await page.getByRole('combobox', { name: '언어' }).inputValue(), 'ko')
})

test('phone draft survives temporary metadata loss and only the displayed value is applied', async t => {
  const { page, button, click, ev } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await page.getByText(/^Live .*stops/).waitFor()
  await click(/^Settings$/)
  await openCalibration(page)
  const partial = { iso: 100, exposureTime: 100 }
  const metadata = settings => page.evaluate(value => {
    window.metadata = value
    window.lastTrack.getSettings = () => window.metadata
  }, settings)
  await metadata(partial)
  const input = page.getByRole('spinbutton', { name: /phone lens aperture/i })
  await input.fill('2')
  await metadata({})
  await page.getByRole('button', { name: 'Apply and meter', disabled: true }).waitFor()
  assert(await input.isVisible())
  await metadata(partial)
  await button('Apply and meter').waitFor()
  assert.equal(await input.inputValue(), '2')
  await click('Apply and meter')
  await page.locator('main output').waitFor()
  assert.equal(await ev(), 8.6)
  await click(/^Settings$/)
  await openCalibration(page)
  assert.equal(await input.inputValue(), '2')
  await click('Remove f/2')
  assert.equal(await input.inputValue(), '')
  assert.equal(await page.locator('main output').count(), 0)
})

test('group navigation keeps the first control visible in short landscape and retains keyboard focus', async t => {
  const { page, click } = await meter(t)
  await page.setViewportSize({ width: 320, height: 568 })
  await click('Settings')
  const groups = page.locator('#panel-settings details')
  assert.deepEqual(await groups.locator('summary strong').allTextContents(),
    ['Camera gear', 'Preferred ranges', 'FILM LATITUDE', 'Presets', 'App settings'])
  assert.equal(await page.locator('details[open]').count(), 0)
  await page.setViewportSize({ width: 568, height: 320 })
  for (const group of await groups.all()) {
    const summary = group.locator('summary')
    await summary.press('Enter')
    const field = group.locator('select, input, button').first()
    await field.waitFor()
    await field.focus()
    assert(await field.evaluate(el => {
      const panel = el.closest('[role=tabpanel]').getBoundingClientRect()
      const box = el.getBoundingClientRect()
      return box.top >= panel.top - 1 && box.bottom <= panel.bottom + 1
    }))
    await summary.press('Space')
    assert(await summary.evaluate(el => document.activeElement === el && !el.parentElement.open))
  }
})

test('app drafts survive preset save and load without overwriting restored gear', async t => {
  const { page, click, ev } = await meter(t)
  await page.getByRole('button', { name: 'Manual EV' }).click()
  const language = page.getByRole('combobox', { name: 'Language' })
  const dark = page.getByRole('radio', { name: 'DARK' })
  await click('Settings')
  await openGroup(page, 'App settings')
  await language.selectOption('ko')
  await dark.check()
  await openGroup(page, 'Presets')
  await click(/^Save$/)
  await page.getByRole('textbox').fill('Daylight')
  await page.keyboard.press('Enter')
  assert.equal(await language.inputValue(), 'ko')
  assert(await dark.isChecked())
  await click('CANCEL')
  assert.equal(await page.locator('html').getAttribute('lang'), 'en')
  await click('Settings')
  await page.getByLabel('ND FILTER').selectOption('3')
  await click('Apply & view exposure')
  assert.equal(await ev(), 9)
  await click('Settings')
  await openGroup(page, 'App settings')
  await dark.check()
  await language.selectOption('ja')
  await openGroup(page, 'Presets')
  await click(/^Load$/)
  await click(/^Daylight ISO/)
  assert.equal(await language.inputValue(), 'ja')
  assert(await dark.isChecked())
  await click('Apply & view exposure')
  assert.equal(await ev(), 12)
  await page.reload()
  await page.getByRole('tab', { name: '設定' }).waitFor()
  await page.locator('html[data-theme]').waitFor()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await click('EV入力')
  assert.equal(await ev(), 12)
})

test('phone precision, invalid input and a disconnected session stay consistent while settings are open', async t => {
  const { page, click, button, result } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await page.getByText(/^Live .*stops/).waitFor()
  await click(/^Settings$/)
  await openCalibration(page)
  const partial = () => page.evaluate(() => {
    window.lastTrack.getSettings = () => ({ iso: 100, exposureTime: 100 })
  })
  await partial()
  const input = page.getByRole('spinbutton', { name: /phone lens aperture/i })
  await input.fill('0')
  assert(await button('Apply and meter').isDisabled())
  assert.match(await page.getByRole('alert').innerText(), /0.7/)
  await input.clear()
  await input.pressSequentially('1.85')
  assert.equal(await input.inputValue(), '1.85')
  await page.evaluate(() => window.lastTrack.dispatchEvent(new Event('ended')))
  await input.waitFor({ state: 'detached' })
  await click('Retry camera')
  await button('Freeze frame').waitFor()
  assert.equal(await page.locator('video').isVisible(), false)
  await partial()
  assert.equal(await input.inputValue(), '')
  assert.equal(await result.count(), 0)
})

test('film speed survives reload, while invalid stored speeds fall back safely', async t => {
  const { page } = await meter(t)
  const open = () => page.getByRole('button', { name: /^Film speed/ }).click()
  await open()
  const dial = page.getByRole('slider', { name: 'ISO sensitivity' })
  const popup = await page.getByRole('dialog').boundingBox()
  const selected = await dial.locator('[aria-pressed=true]').boundingBox()
  assert(Math.abs(selected.x + selected.width / 2 - popup.x - popup.width / 2) < 1,
    'Center the selected ISO under the middle preset column')
  for (let i = 0; i < 6; i++) await dial.press('ArrowRight')
  assert.equal(await dial.getAttribute('aria-valuenow'), '400')
  await page.getByRole('button', { name: 'Apply ISO 400' }).click()
  await page.reload()
  await open()
  assert.equal(await dial.getAttribute('aria-valuenow'), '400')
  await page.evaluate(() => localStorage.setItem('analog-meter:film-iso', '401'))
  await page.reload()
  await open()
  assert.equal(await dial.getAttribute('aria-valuenow'), '100')
})

test('manual EV opens immediately without camera permission and film edits can be cancelled', async t => {
  const { page, click, result, ev, iso } = await meter(t)
  assert.equal(await ev(), 12)
  assert.equal(await page.evaluate(() => window.cameraRequests ?? 0), 0)
  await iso(400)
  assert.equal(await ev(), 14)
  assert.match(await result.innerText(), /1\/250/)
  await click(/^Film speed/)
  await page.getByRole('dialog').getByRole('group').getByText('100', { exact: true }).click()
  await click('Cancel')
  assert.equal(await ev(), 14)
  await click('Lock shutter speed')
  await page.getByRole('slider', { name: /Manual EV/ }).press('ArrowRight')
  assert.match(await result.innerText(), /1\/250/)
  await click('Lock aperture')
  const aperture = await result.locator('button').first().innerText()
  await page.getByRole('slider', { name: /Manual EV/ }).press('ArrowLeft')
  assert.equal(await result.locator('button').first().innerText(), aperture)
})

test('portrait camera keeps its full frame and ignores taps outside it', async t => {
  const { page, click, button } = await meter(t, 'en-US', [720, 1280])
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await page.getByText(/^Live /).waitFor()
  await click(/^Exposure$/)
  const video = page.locator('video')
  for (const [width, height] of [[375, 667], [667, 375]]) {
    await page.setViewportSize({ width, height })
    const frame = await video.boundingBox()
    const outer = await video.locator('..').boundingBox()
    assert(Math.abs(frame.width - frame.height * 9 / 16) < 1)
    assert(Math.abs(frame.height - outer.height) < 1)
    await page.mouse.click(outer.x + 5, outer.y + outer.height / 2)
    assert.equal(await button('Set reference').count(), 0)
    assert.equal(await page.getByText(/^Held /).count(), 0)
  }
  await video.locator('..').click()
  await page.getByText(/^Held /).waitFor()
})

test('film date, metering speed and reset action read naturally in each language', async t => {
  for (const [locale, apply, reset] of [
    ['ko-KR', 'EI 200 적용', 'ISO 400 적용'],
    ['ja-JP', 'EI 200で測光', 'ISO 400で測光'],
    ['en-US', 'Apply EI 200', 'Apply ISO 400'],
  ]) {
    const { page, click } = await meter(t, locale)
    await page.setViewportSize({ width: 320, height: 568 })
    await page.locator('header button[aria-haspopup=dialog]').click()
    await page.getByRole('group').getByText('400', { exact: true }).click()
    await page.getByRole('checkbox').check()
    const dialog = page.getByRole('dialog')
    const year = await page.evaluate(() => String(new Date().getFullYear() - 10))
    await dialog.getByRole('combobox').first().selectOption(year)
    await dialog.getByRole('combobox').last().selectOption(await page.evaluate(() => String(new Date().getMonth() + 1).padStart(2, '0')))
    assert.match(await dialog.locator('output').innerText(), /ISO 400.*EI 200.*\+1 EV/)
    await click(apply)
    const saved = page.getByRole('button', { name: /ISO 400 EI 200/ })
    assert(await saved.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight))
    await saved.click()
    await dialog.getByRole('checkbox').uncheck()
    await click(reset)
    await page.getByRole('button', { name: /ISO 400/ }).waitFor()
    assert.equal(await saved.count(), 0)
  }
})

test('expired film keeps box ISO, meters once at EI, and restores or clears the same roll', async t => {
  const { page, button, click, ev, preset } = await meter(t)
  await page.setViewportSize({ width: 320, height: 568 })
  await click(/^Film speed/)
  await page.getByRole('group', { name: 'Film speed' }).getByText('400', { exact: true }).click()
  await page.getByRole('checkbox').check()
  const dialog = page.getByRole('dialog')
  assert(await dialog.getByRole('button', { name: /Apply/ }).isDisabled())
  const [year, month] = await page.evaluate(() => [String(new Date().getFullYear() - 10),
    String(new Date().getMonth() + 1).padStart(2, '0')])
  await page.getByLabel('Expiration year').selectOption(year)
  await page.getByLabel('Month').selectOption(month)
  assert.match(await dialog.locator('output').innerText(), /ISO 400.*EI 200.*\+1 EV/)
  await click('Apply EI 200')
  await page.reload()
  await button(/ISO 400 EI 200/).waitFor()
  await click('Manual EV')
  assert.equal(await ev(), 13)
  await preset('Save')
  await page.getByRole('textbox').fill('Old roll')
  await page.keyboard.press('Enter')
  await click(/ISO 400 EI 200/)
  const slider = dialog.getByRole('slider')
  const dial = await slider.boundingBox()
  const active = await slider.locator('[aria-pressed=true]').boundingBox()
  assert(Math.abs(active.x + active.width / 2 - dial.x - dial.width / 2) < 1)
  await slider.press('ArrowRight')
  assert.equal(await page.getByRole('checkbox').isChecked(), false)
  await slider.press('ArrowLeft')
  assert.equal(await page.getByRole('checkbox').isChecked(), true)
  await button('Apply EI 200').waitFor()
  await page.getByRole('checkbox').uncheck()
  await slider.press('ArrowRight')
  await slider.press('ArrowLeft')
  assert.equal(await page.getByRole('checkbox').isChecked(), false)
  await click('Cancel')
  assert.equal(await ev(), 13)
  await click(/ISO 400 EI 200/)
  await page.getByRole('checkbox').uncheck()
  await click('Apply ISO 400')
  assert.equal(await ev(), 14)
  await preset('Load')
  await click(/Old roll ISO 400/)
  assert.equal(await ev(), 13)
  await page.reload()
  await click(/ISO 400 EI 200/)
  await page.getByRole('checkbox').uncheck()
  await click('Apply ISO 400')
  await click('Manual EV')
  assert.equal(await ev(), 14)
})

test('camera recovery replaces waiting instructions and shows relative brightness once', async t => {
  const { page, click, button } = await meter(t)
  await click(/^Camera$/)
  await button('Retry camera').waitFor()
  assert.doesNotMatch(await page.locator('main').innerText(), /Waiting for a usable frame/)
  await page.evaluate(() => { window.allowed = true })
  await click('Retry camera')
  await page.getByText(/^Live .*stops/).waitFor()
  assert.equal(await page.getByText(/stops vs 18%/).count(), 1)
  await click('Spot')
  await page.getByText(/^Live .*stops/).waitFor()
  assert(await button(/^Meter$/).isVisible())
})

test('live sampling reuses a thumbnail while brightness changes', async t => {
  const { page, click } = await meter(t)
  await page.evaluate(() => {
    window.allowed = true
    const create = document.createElement.bind(document)
    window.thumbnails = new Set()
    document.createElement = (tag, ...args) => {
      const element = create(tag, ...args)
      if (tag === 'canvas') window.thumbnails.add(element)
      return element
    }
  })
  await click(/^Camera$/)
  await page.getByText(/^Live .*stops/).waitFor()
  for (const [color, pattern] of [['#bbb', /^Live \+/], ['#555', /^Live -/]]) {
    await page.evaluate(value => { window.light = value }, color)
    await page.getByText(pattern).waitFor()
  }
  assert.equal(await page.evaluate(() => [...window.thumbnails].filter(c => c.width <= 64).length), 1)
})

async function assertFilmChoice(button, label) {
  assert.equal(await button.innerText(), label)
  assert.equal(await button.getAttribute('aria-pressed'), 'true')
  const result = await button.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const text = range.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    const other = el.parentElement.querySelector('[aria-pressed=false]')
    return {
      centered: Math.abs(text.left + text.right - box.left - box.right) < 2,
      icons: el.querySelectorAll('svg, img').length,
      marks: ['::before', '::after'].map(side => getComputedStyle(el, side).content),
      highlighted: getComputedStyle(el).backgroundColor !== getComputedStyle(other).backgroundColor,
    }
  })
  assert.deepEqual(result, { centered: true, icons: 0, marks: ['none', 'none'], highlighted: true }, label)
}

test('film setup fits small screens in each language with a saved roll', async t => {
  for (const locale of ['ko-KR', 'ja-JP', 'en-US']) {
    const { page } = await meter(t, locale)
    await page.evaluate(() => localStorage.setItem('analog-meter:film-iso', JSON.stringify({ iso: 1600, expiry: '2012-11' })))
    await page.reload()
    const film = page.locator('header button[aria-haspopup=dialog]')
    await film.waitFor()
    for (const [width, height] of [[320, 568], [390, 844], [480, 320]]) {
      await page.setViewportSize({ width, height })
      const clipped = await page.locator('nav button, [role=tab], header button[aria-haspopup=dialog]').evaluateAll(buttons =>
        buttons.filter(button => {
          const box = button.getBoundingClientRect()
          return box.top < 0 || box.bottom > innerHeight || box.left < 0 || box.right > innerWidth ||
            box.height < 44 || box.width < 44 || button.scrollWidth > button.clientWidth
        }).map(button => button.innerText))
      assert.deepEqual(clipped, [], locale + ' ' + width)
      await film.click()
      const selected = page.getByRole('group').getByRole('button', { pressed: true })
      await assertFilmChoice(selected, '1600')
      await page.keyboard.press('Escape')
    }
  }
})

// Representative CSS windows based on screen proportions. Actual browser chrome,
// display zoom and split-screen change the available size independently of model.
const flagshipWindows = [
  ['iPhone 17 Pro', [402, 874]],
  ['Galaxy S26 Ultra', [432, 936]],
  ['Pixel 10 Pro', [412, 919]],
  ['Galaxy Z Fold7', [344, 803], [656, 728], [728, 656]],
  ['Galaxy Z Fold8', [416, 657], [816, 616], [616, 816]],
  ['Galaxy Z Fold8 Ultra', [360, 840], [752, 835], [835, 752]],
  ['Galaxy Z Flip6', [320, 332], [360, 880]],
  ['Galaxy Z Flip7', [382, 346], [396, 924]],
  ['Galaxy Z Flip8', [399, 361], [412, 961]],
]

test('flagship and foldable windows keep the first action visible and large layouts clear of the center', async t => {
  const { page } = await meter(t)
  const issues = []
  for (const [name, ...screens] of flagshipWindows) {
    for (const [width, height] of screens) {
      await page.setViewportSize({ width, height })
      const nav = await page.locator('nav').boundingBox()
      if (nav.y + nav.height > height) issues.push(name + ' camera below fold')
      if (width >= 600) {
        const speed = await page.locator('header button[aria-haspopup=dialog]').boundingBox()
        if (speed.x + speed.width > width / 2) issues.push(name + ' controls cross center')
      }
    }
  }
  assert.deepEqual(issues, [])
})

test('fold and unfold retain the held reading, framing, camera session and pending film choice', async t => {
  const { page, retry, ev, click } = await meter(t)
  await page.setViewportSize({ width: 344, height: 803 })
  await retry(true)
  const before = await ev()
  await click(/^Film speed/)
  await page.getByRole('group', { name: 'Film speed' }).getByText('400', { exact: true }).click()
  for (const [name, ...screens] of flagshipWindows) {
    for (const [width, height] of screens) {
      await page.setViewportSize({ width, height })
      const dialog = page.getByRole('dialog')
      const apply = await dialog.getByRole('button', { name: 'Apply ISO 400' }).boundingBox()
      assert(apply.y + apply.height <= height && apply.x + apply.width <= width, name)
      const preview = await page.locator('video').boundingBox()
      assert(Math.abs(preview.width - preview.height * 4 / 3) < 1, name)
      const panels = await page.locator('main').boundingBox()
      if (width >= 600) assert(panels.x >= width / 2, name)
      if (width >= 600) assert((await dialog.boundingBox()).x >= width / 2, name)
      const pair = await page.locator('main output').boundingBox()
      assert(pair.y + pair.height <= height, name + ' held result below screen')
    }
  }
  await click('Apply ISO 400')
  assert.equal(await ev(), before + 2)
  assert.equal(await page.evaluate(() => window.cameraRequests), 2)
  await page.getByText(/^Held .*EV/).waitFor()
  for (const [width, height] of [[320, 332], [752, 835], [344, 803]]) {
    await page.setViewportSize({ width, height })
    const pair = await page.locator('main output').boundingBox()
    const hint = await page.locator('main small[aria-live]').boundingBox()
    if (hint) assert(hint.y >= pair.y + pair.height || hint.x + hint.width <= pair.x)
    assert.equal(await ev(), before + 2)
  }
})

test('narrow split panel keeps lock labels on one line with wider system fonts', async t => {
  for (const locale of ['en-US', 'ja-JP', 'ko-KR']) {
    const { page } = await meter(t, locale)
    await page.setViewportSize({ width: 480, height: 320 })
    await page.addStyleTag({ content: ':root { --font-sans: monospace; }' })
    await page.addStyleTag({ content: 'nav button { letter-spacing: .8px; }' })
    for (const width of [320, 375, 480]) {
      await page.setViewportSize({ width, height: 320 })
      assert(await page.locator('nav button').evaluateAll(buttons => buttons.every(button =>
        button.clientWidth >= 44 && button.scrollWidth <= button.clientWidth &&
        button.clientHeight >= 44 && button.scrollHeight <= button.clientHeight)), locale + ' mode selector at ' + width)
    }
    await page.locator('nav button').first().click()
    const axes = page.locator('main output button')
    for (const axis of [0, 1]) {
      await axes.nth(axis).click()
      assert(await axes.locator('small').evaluateAll(labels => labels.every(el => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const lines = [...range.getClientRects()].filter(rect => rect.width && rect.height)
        const center = el.getBoundingClientRect().top + el.clientHeight / 2
        return lines.length > 0 && lines.every(rect => rect.top < center && rect.bottom > center) &&
          el.scrollWidth <= el.clientWidth
      })), locale + ' axis ' + axis)
    }
  }
})

test('camera routes the first frame once and keeps drafts across real tabs', async t => {
  const {page, click} = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  const selected = name => page.getByRole('tab', {name, selected:true, exact:true}).waitFor()
  await click(/^Settings$/)
  await selected('Settings')
  assert.equal(await page.getByRole('dialog').count(), 0)
  await openCalibration(page)
  await click('Freeze frame')
  await page.getByRole('spinbutton').fill('12.5')
  assert(await page.locator('video').isVisible())
  await page.getByRole('tab', {name:'Settings'}).press('End')
  await selected('Log')
  assert.equal(await page.locator('video').isVisible(), false)
  await page.getByRole('tab', {name:'Log'}).press('Home')
  assert.equal(await page.getByRole('spinbutton').inputValue(), '12.5')
  await page.getByRole('spinbutton').press('Enter')
  await selected('Exposure')
  await page.locator('main output').waitFor()
  assert.equal(await page.evaluate(() => window.cameraRequests), 3)
})

test('photo orientation is independent from viewport, persists, and releases only a changed frame', async t => {
  const {page, click} = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  const orientation = page.getByRole('button', {name:/Photo orientation/})
  await orientation.waitFor()
  const guide = page.locator('video + div')
  for (const ratio of [1.5,2/3]) {
    await page.locator('video').locator('..').click()
    await page.getByText(/^Held /).waitFor()
    for (const [width,height] of [[568,320],[390,812]]) {
      await page.setViewportSize({width,height})
      const box = await guide.boundingBox()
      assert(Math.abs(box.width - ratio * box.height) < 1)
      await page.getByText(/^Held /).waitFor()
    }
    if (ratio === 1.5) {
      await orientation.click()
      await page.getByText(/^Live /).waitFor()
    }
  }
  await click(/^Spot$/)
  await click(/^Average$/)
  assert.match(await orientation.innerText(), /2:3/)
  await click(/^Log$/)
  const entries = page.locator('#panel-log li')
  assert.equal(await entries.count(), 2)
  assert.match(await entries.first().innerText(), /2:3/)
  assert.match(await entries.last().innerText(), /3:2/)
  await page.addInitScript(() => { window.allowed = true })
  await page.reload()
  await orientation.waitFor()
  assert.match(await orientation.innerText(), /2:3/)
})

test('complete metadata opens pairs immediately and later samples respect tab and gear drafts', async t => {
  const { page, click, ev } = await meter(t)
  await page.evaluate(() => {
    window.allowed = true
    window.metadata = { iso: 100, exposureTime: 100, fNumber: 2 }
  })
  await click(/^Camera$/)
  await page.getByText(/^Live .*EV/).waitFor()
  assert.equal(await ev(), 8.6)
  await click(/^Manual EV$/)
  await click(/^Camera$/)
  assert.equal(await ev(), 8.6)
  await click(/^Settings$/)
  await openGroup(page, 'Preferred ranges')
  const preferred = page.getByRole('checkbox', { name: 'PREFERRED SHUTTER SPEED RANGE' })
  await preferred.check()
  await click(/^Log$/)
  await page.evaluate(() => { window.metadata = {} })
  assert.equal(await page.evaluate(() => window.lastTrack.readyState), 'ended')
  assert.equal(await page.getByText(/^Live /).count(), 0)
  assert.equal(await page.getByRole('tabpanel', { name: 'Log' }).locator('li').count(), 0)
  await page.getByRole('tab', { name: 'Log', selected: true }).press('Home')
  await page.getByRole('tab', { name: 'Settings', selected: true }).press('End')
  await page.getByRole('tab', { name: 'Log', selected: true }).press('Home')
  assert(await preferred.isChecked())
  assert.equal(await page.evaluate(() => window.cameraRequests), 2)
})

test('a clipped first frame waits for a usable exposure before offering the lens or reference path', async t => {
  const { page, click, ev } = await meter(t)
  await page.evaluate(() => {
    window.allowed = true
    window.light = '#fff'
    window.metadata = { iso: 100, exposureTime: 100 }
  })
  await click(/^Camera$/)
  await page.getByText('Highlights clipped').waitFor()
  await page.getByRole('tab', { name: 'Exposure', selected: true }).waitFor()
  await setScene(page, {})
  await click(/^Settings$/)
  await page.getByRole('tab', { name: 'Settings', selected: true }).waitFor()
  await openCalibration(page)
  await click('Calibrate with known EV')
  assert(await page.locator('video').isVisible())
  await click('Freeze frame')
  await page.getByRole('spinbutton').fill('14')
  await page.keyboard.press('Enter')
  assert.equal(await ev(), 14)
  await click(/^Settings$/)
  await openCalibration(page)
  await click(/^Remove$/)
  await page.getByRole('spinbutton', { name: /phone lens aperture/i }).waitFor()
})

test('permission waiting retains the active tab without repeating the access prompt', async t => {
  const { page, click } = await meter(t)
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(() => {})
  })
  await click(/^Camera$/)
  assert.equal(await page.getByRole('tab', { selected: true }).innerText(), 'Exposure')
  assert.equal(await page.getByText(/Waiting for camera access/).count(), 1)
  await click(/^Manual EV$/)
  await page.locator('main output').waitFor()
})

test('small portrait keeps a usable preview and explains the next photo orientation', async t => {
  const { page, click, retry } = await meter(t)
  await page.setViewportSize({ width: 320, height: 568 })
  await retry()
  const preview = page.locator('video').locator('..')
  assert((await preview.boundingBox()).height >= 150)
  const orientation = page.getByRole('button', { name: /Photo orientation/ })
  for (const [width, height] of [[320, 568], [480, 320], [844, 390]]) {
    await page.setViewportSize({ width, height })
    await page.locator('[data-shutter]').waitFor()
    const box = await orientation.boundingBox()
    const resume = await page.getByRole('button', { name: 'Resume live' }).boundingBox()
    assert(box.height >= 44 && resume.y + resume.height <= box.y)
  }
  assert.match(await orientation.getAttribute('aria-label'), /Landscape 3:2.*Portrait 2:3/)
  await orientation.click()
  assert.match(await orientation.getAttribute('aria-label'), /Portrait 2:3.*Landscape 3:2/)
  await page.getByText(/^Live /).waitFor()
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 1)
})

test('camera disconnect brings recovery back into view above a scrolled settings draft', async t => {
  const { page, click, retry, button } = await meter(t)
  await retry()
  await click(/^Settings$/)
  await openCalibration(page)
  await openGroup(page, 'App settings')
  const panel = page.getByRole('tabpanel')
  await panel.evaluate(el => { el.scrollTop = el.scrollHeight })
  assert(await panel.evaluate(el => el.scrollTop > 0))
  await page.evaluate(() => window.lastTrack.dispatchEvent(new Event('ended')))
  await button('Retry camera').waitFor()
  const retryBox = await button('Retry camera').boundingBox()
  const bounds = await panel.boundingBox()
  assert(retryBox.y >= bounds.y && retryBox.y + retryBox.height <= bounds.y + bounds.height)
})

test('settings preserves scroll on return and resets on explicit reselection', async t => {
  const { page, click } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await click(/^Settings$/)
  await page.getByRole('tab', { name: 'Settings', selected: true }).waitFor()
  await openGroup(page, 'App settings')
  const settings = page.locator('#panel-settings')
  await settings.evaluate(el => { el.scrollTop = el.scrollHeight })
  const scrollTop = await settings.evaluate(el => el.scrollTop)
  await click(/^Exposure$/)
  assert.equal(await page.getByRole('button', {name:'Set up metering'}).count(), 0)
  await click(/^Settings$/)
  assert.equal(await settings.evaluate(el => el.scrollTop), scrollTop)
  await click(/^Settings$/)
  await page.waitForFunction(() => document.querySelector('#panel-settings').scrollTop === 0)
  assert(await settings.locator('details[open]').count() > 0)
})

test('manual arc accepts a tap and a continuous drag in either layout', async t => {
  const { page, click, ev } = await meter(t)
  await click('Manual EV')
  const gauge = page.getByRole('slider', { name: /Manual EV/ })
  for (const [width, height] of [[390, 844], [568, 320], [320, 568], [320, 500]]) {
    await page.setViewportSize({ width, height })
    assert((await gauge.boundingBox()).height >= 84)
    const point = value => gauge.evaluate((svg, v) => {
      const a = (v - 8) * Math.PI / 30
      const { x, y } = new DOMPoint(170 + 144 * Math.sin(a), 171 - 144 * Math.cos(a)).matrixTransform(svg.getScreenCTM())
      return [x, y]
    }, value)
    await page.mouse.click(...await point(4))
    assert.equal(await ev(), 4)
    await page.mouse.move(...await point(4))
    await page.mouse.down()
    await page.mouse.move(...await point(14), { steps: 8 })
    // Move events can be coalesced. Verify live movement, then the exact release point.
    await page.waitForFunction(() => Number(document.querySelector('svg[role=slider]').getAttribute('aria-valuenow')) > 4)
    await page.mouse.up()
    assert.equal(await ev(), 14)
    await gauge.press('ArrowRight')
    assert.equal(await ev(), 14.3)
  }
})

test('camera keeps the shutter below the viewfinder and film controls in the input header', async t => {
  const { page, retry, button } = await meter(t)
  await retry(true)
  for (const [width, height] of [[844, 390], [480, 320], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height })
    await page.locator('[data-shutter]').waitFor()
    const measure = await button(/^Remeasure$/).boundingBox()
    const film = await button(/^Film speed/).boundingBox()
    const pane = await page.locator('main').boundingBox()
    assert(measure.height >= 44 && measure.width >= 44)
    const finder = await page.locator('video').locator('..').boundingBox()
    assert(measure.y >= finder.y + finder.height && measure.y + measure.height <= height)
    assert(Math.abs(measure.x + measure.width/2 - finder.x - finder.width/2) <= 1)
    assert(film.y < 20 && (pane.x > width / 2 ? film.x + film.width < pane.x : film.y + film.height <= pane.y))
  }
})

test('saved exposure pairs survive tab changes, use capture ISO and resume live with the current film', async t => {
  const { page, click, retry, iso, result, ev, activePair } = await meter(t)
  await retry(true)
  await iso(400)
  assert.equal(await ev(), 14)
  const positions = () => page.locator('video, header:has(nav), main output, [role=group][aria-label="Metering pattern"]').evaluateAll(
    nodes => nodes.map(node => [node.tagName, node.getBoundingClientRect().top]))
  const before = await positions()
  await click(/^Log$/)
  await page.locator('#panel-log li, dialog li').first().click()
  assert.deepEqual(await positions(), before)
  assert.match(await page.locator('[role=status]').filter({hasText:/^Log /}).first().innerText(), /^Log .*12.0 EV/)
  assert(await page.getByRole('button', { name: 'Remeasure' }).isVisible())
  assert.equal(await ev(), 12)
  await showPairs(page)
  await page.locator('main li label').filter({ hasText: /^f\/5\.6/ }).first().click()
  assert.match(await result.innerText(), /f\/5\.6[\s\S]*1\/125/)
  await click(/^Settings$/)
  await click(/^Exposure$/)
  assert.match(await result.innerText(), /f\/5\.6/)
  await iso(200)
  assert.equal(await ev(), 13)
  await page.getByRole('slider', { name: 'Exposure compensation' }).press('ArrowRight')
  assert.equal(await ev(), 12.7)
  await click('Resume live')
  await page.getByText(/^Live /).waitFor()
  assert.equal(await ev(), 14)
  assert.equal(await page.evaluate(() => window.cameraRequests), 4)
  await page.reload()
  await click(/^Log$/)
  await page.locator('#panel-log li, dialog li').first().click()
  await showPairs(page)
  assert.match(await activePair.locator('..').innerText(), /f\/5\.6/)
  assert.equal(await page.evaluate(() => window.cameraRequests), 1)
})

test('remeasuring a recalled spot uses the current pattern and film, leaving the old reading intact', async t => {
  const { page, click, retry, iso, ev, button } = await meter(t)
  await retry(true)
  await click(/^Spot$/)
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  const readings = () => page.evaluate(() => JSON.parse(localStorage['analog-meter:readings']))
  const saved = (await readings())[0]
  await click(/^Average$/)
  await iso(400)
  await click(/^Log$/)
  await page.locator('#panel-log li button').first().click()
  assert.equal(await button(/^Spot$/).getAttribute('aria-pressed'), 'true')
  assert(await button(/^Compare$/).isDisabled())
  await iso(200)
  await click(/^Remeasure$/)
  await page.getByText(/^Held /).waitFor()
  assert.equal(await ev(), 14)
  const rows = await readings()
  assert.equal(rows.length, 3)
  assert.equal(rows[0].capture.iso, 400)
  assert('mm' in rows[0].capture.area)
  assert.deepEqual(rows[1], saved)
})

test('a held relative reading takes a reference in Exposure without a tab round trip', async t => {
  const { page, retry, click, ev } = await meter(t)
  await retry()
  await click('Set reference')
  assert.equal(await page.getByRole('tab', { selected: true }).innerText(), 'Exposure')
  await page.getByRole('spinbutton').fill('11')
  await click(/^Log$/)
  await click(/^Exposure$/)
  assert.equal(await page.getByRole('spinbutton').inputValue(), '11')
  await page.getByRole('spinbutton').press('Enter')
  assert.equal(await ev(), 11)
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 1)
})

test('an archived relative value needs its own EV and never calibrates the live scene', async t => {
  const { page, retry, click, ev, result } = await meter(t)
  await retry()
  await click(/^Log$/)
  await page.locator('#panel-log li').getByText('Relative brightness only').click()
  assert.equal(await result.count(), 0)
  await page.getByRole('spinbutton').fill('13')
  await click(/^Settings$/)
  await click(/^Exposure$/)
  assert.equal(await page.getByRole('spinbutton').inputValue(), '13')
  await page.getByRole('spinbutton').press('Enter')
  await result.waitFor()
  assert.equal(await ev(), 13)
  await click('Resume live')
  await page.getByText(/^Live .*stops/).waitFor()
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 1)
  await page.locator('#panel-log li, dialog li').first().click()
  assert.equal(await ev(), 13)
})

test('pair chosen after a hold is recalled without adding or changing the captured result', async t => {
  const { page, click, retry, result } = await meter(t)
  await retry(true)
  await showPairs(page)
  await page.locator('main li label').filter({ hasText: /^f\/5\.6/ }).first().click()
  await click(/^Log$/)
  const entries = page.locator('#panel-log li')
  assert.equal(await entries.count(), 1)
  assert.match(await entries.first().innerText(), /^f\/5\.6\s+1\/125/)
  assert.doesNotMatch(await entries.first().innerText(), /f\/8/)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage['analog-meter:readings'])[0].capture.pair.aperture), 8)
  await page.locator('#panel-log li, dialog li').first().click()
  assert.match(await result.innerText(), /f\/5\.6/)
  await click(/^Log$/)
  await click(/^Exposure$/)
  await page.getByRole('button', { name: 'Resume live' }).waitFor()
})

test('automatic camera entry centers the actual compensation before and after tab changes', async t => {
  const { page, click } = await meter(t)
  await page.evaluate(() => { window.allowed = true; window.metadata = { iso: 100, exposureTime: 100, fNumber: 2 } })
  await click(/^Camera$/)
  await page.locator('main output').waitFor()
  const ec = page.getByRole('slider', { name: 'Exposure compensation' })
  for (const [width, height] of [[390, 844], [480, 320], [844, 390]]) {
    await page.setViewportSize({ width, height })
    assert(await ec.evaluate(el => {
      const box = el.getBoundingClientRect()
      const selected = el.querySelector('[aria-pressed=true]').getBoundingClientRect()
      return el.getAttribute('aria-valuetext') === '0' &&
        Math.abs(selected.x + selected.width / 2 - box.x - box.width / 2) < 1
    }))
    await click(/^Log$/)
    await click(/^Exposure$/)
  }
})

test('saved pair feedback stays immediate while another tab holds the storage lock', async t => {
  const { page, click, retry, result } = await meter(t)
  await retry(true)
  await click(/^Log$/)
  await page.locator('#panel-log li, dialog li').first().click()
  await page.evaluate(async () => {
    if (!navigator.locks) return
    await new Promise(ready => {
      navigator.locks.request('analog-meter:readings', () => new Promise(resolve => {
        window.unlock = resolve
        ready()
      }))
    })
  })
  try {
    await showPairs(page)
    await page.locator('main li label').filter({ hasText: /^f\/5\.6/ }).first().click()
    assert.match(await result.innerText(), /f\/5\.6/)
    await showPairs(page)
    await page.locator('main li label').filter({ has: page.getByText('f/4', { exact: true }) }).click()
    assert.match(await result.innerText(), /f\/4\s/)
  } finally {
    await page.evaluate(() => window.unlock?.())
  }
  await page.waitForFunction(() => JSON.parse(localStorage['analog-meter:readings'])[0].choice?.value === 4)
})

test('camera setup applies ND with the reference and restores the selected pair in both orientations', async t => {
  for (const [width, height] of [[390, 844], [844, 390]]) {
    const { page, click, ev, result } = await meter(t, 'ko-KR')
    await page.setViewportSize({ width, height })
    await page.evaluate(() => { window.allowed = true })
    await click(/^카메라$/)
    await click(/^설정$/)
    await page.getByRole('tab', { name: '설정', selected: true }).waitFor()
    assert.deepEqual(await page.getByRole('tab').allTextContents(), ['설정', '노출', '기록'])
    await page.getByRole('combobox', { name: 'ND 필터' }).selectOption('2')
    const visibleAction = async name => {
      const action = page.getByRole('button', { name, exact: true })
      const box = await action.boundingBox()
      assert(box.height >= 44 && box.y + box.height <= height)
      await action.click()
    }
    await openCalibration(page, '측광 보정 (선택)')
    await visibleAction('현재 장면 고정')
    await page.getByRole('spinbutton').fill('12')
    await visibleAction('적용하고 노출 화면으로')
    await page.getByRole('tab', { name: '노출', selected: true }).waitFor()
    assert.equal(await ev(), 10)
    assert.match(await result.innerText(), /f\/8[\s\S]*1\/15/)
    assert.match(await page.getByRole('tabpanel').innerText(), /ND 2 EV/)
    assert.doesNotMatch(await page.getByRole('tabpanel').innerText(), /조합 [0-9]+개/)
    await showPairs(page)
    await page.locator('main li label').filter({ hasText: /^f\/5\.6/ }).first().click()
    await click(/^기록$/)
    const row = page.locator('#panel-log li')
    await row.getByText(/ND 2 EV/).waitFor()
    assert.equal(await row.count(), 1)
    await row.click()
    assert.equal(await ev(), 10)
    assert.match(await result.innerText(), /f\/5\.6[\s\S]*1\/30/)
  }
})

test('applying equipment returns to metering and an unapplied draft never displays stale pairs', async t => {
  const { page, click, ev, result } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await click(/^Settings$/)
  const nd = page.getByRole('combobox', { name: 'ND FILTER' })
  await nd.selectOption('2')
  await click('APPLY')
  await page.getByRole('tab', { name: 'Exposure', selected: true }).waitFor()
  await click(/^Settings$/)
  assert.equal(await nd.inputValue(), '2')
  await openCalibration(page)
  await click('Freeze frame')
  await page.getByRole('spinbutton').fill('12')
  await click('Apply & view exposure')
  assert.equal(await ev(), 10)
  await click(/^Settings$/)
  await nd.selectOption('3')
  await click(/^Exposure$/)
  assert.equal(await result.count(), 0)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await click('Apply & view exposure')
  assert.equal(await ev(), 9)
  await click(/^Log$/)
  await page.locator('#panel-log li, dialog li').first().click()
  assert.equal(await ev(), 10)
})

test('film applies independently while lens limits and ND share a settings draft', async t => {
  const { page, click, ev, result, iso } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await click(/^Settings$/)
  const nd = page.getByRole('combobox', { name: 'ND FILTER' })
  await iso(400)
  await nd.selectOption('2')
  await click('CANCEL')
  await page.getByRole('button', { name: /^Film speed ISO 400/ }).waitFor()
  await click(/^Settings$/)
  assert.equal(await nd.inputValue(), '0')
  await nd.selectOption('2')
  await openGroup(page, 'Camera gear')
  await page.getByRole('combobox', { name: 'WIDEST', exact: true }).selectOption('8')
  await openCalibration(page)
  await click('Freeze frame')
  await page.getByRole('spinbutton').fill('12')
  await click('Apply & view exposure')
  assert.equal(await ev(), 12)
  assert.match(await result.innerText(), /f\/8[\s\S]*1\/60/)
  await showPairs(page)
  assert.match(await page.locator('main li').first().innerText(), /^f\/8/)
  await click(/^Log$/)
  await page.locator('#panel-log li').getByText(/ISO 400/).waitFor()
  await page.locator('#panel-log li, dialog li').first().click()
  assert.equal(await ev(), 12)
  await showPairs(page)
  assert.match(await page.locator('main li').first().innerText(), /^f\/8/)
})

test('camera opens ready to meter and shows what reached the log without EV input', async t => {
  for (const metadata of [{ iso: 100, exposureTime: 100, fNumber: 2 }, {}]) {
    const { page, click } = await meter(t)
    await page.evaluate(data => { window.allowed = true; window.metadata = data }, metadata)
    await click(/^Camera$/)
    await page.getByText(/^Live /).waitFor()
    assert.equal(await page.getByRole('tab', { selected: true }).innerText(), 'Exposure')
    await click(/^Meter$/)
    await page.getByText(/^Held /).waitFor()
    assert.equal(await page.getByRole('spinbutton').count(), 0)
    const log = page.getByRole('tab', { name: 'Log', exact: true })
    assert.equal(await log.innerText(), 'Log')
    assert.equal(await page.getByText('Saved to Log.').count(), 0)
    await click('Resume live')
    await page.getByText(/^Live /).waitFor()
    assert.equal(await log.innerText(), 'Log')
    await log.click()
    const row = page.locator('#panel-log li')
    assert.equal(await row.count(), 1)
    assert.match(await row.innerText(), metadata.iso ? /8\.6 EV₁₀₀/ : /stops vs 18%/)
  }
})

test('confirming a lens completes the held reading even after the scene changes', async t => {
  const { page, click, ev, result } = await meter(t)
  await page.evaluate(() => {
    window.allowed = true
    window.metadata = { iso: 100, exposureTime: 100 }
  })
  await click(/^Camera$/)
  await click(/^Meter$/)
  await page.getByText(/^Held .*stops/).waitFor()
  const row = () => page.evaluate(() => JSON.parse(localStorage['analog-meter:readings']))
  await page.waitForFunction(() => JSON.parse(localStorage['analog-meter:readings'] || '[]').length === 1)
  const [{ id }] = await row()
  await page.evaluate(() => { window.metadata.iso = 400 })
  await setScene(page, { light: '#bbb' })
  await click(/^Settings$/)
  await openCalibration(page)
  await page.getByRole('spinbutton', { name: /phone lens aperture/i }).fill('2')
  await click('Apply and meter')
  await result.waitFor()
  assert.equal(await ev(), 8.6)
  await page.getByText(/^Held .*8\.6 EV/).waitFor()
  await page.waitForFunction(() => JSON.parse(localStorage['analog-meter:readings'])[0].capture.ev != null)
  const entries = await row()
  assert.equal(entries.length, 1)
  assert.equal(entries[0].id, id)
  assert.equal(entries[0].capture.ev.toFixed(1), '8.6')
  await click('Resume live')
  await page.getByText(/^Live .*6\.6 EV/).waitFor()
  assert.equal((await row()).length, 1)
})

test('camera EV follows the selected crop when bright edges fall outside the frame', async t => {
  const { page, click, ev } = await meter(t)
  await page.evaluate(() => {
    window.allowed = true
    window.metadata = { iso: 100, exposureTime: 100, fNumber: 2 }
    window.brightEdges = true
  })
  await click(/^Camera$/)
  await page.getByText(/^Live .*EV/).waitFor()
  const landscape = await ev()
  await click(/Photo orientation/)
  await page.getByText(/^Live .*EV/).waitFor()
  const portrait = await ev()
  assert(landscape - portrait > 1, JSON.stringify({ landscape, portrait }))
  await click(/^Meter$/)
  await page.getByText(/^Held .*EV/).waitFor()
  assert(Math.abs(await ev() - portrait) <= 0.1)
})

test('relative metering continues from setup and log without asking for EV', async t => {
  const { page, click, button } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await click(/^Settings$/)
  await page.getByRole('combobox', { name: 'ND FILTER' }).selectOption('2')
  await click('APPLY')
  await button(/^Meter$/).waitFor()
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  await click(/^Log$/)
  assert.equal(await button(/^Remeasure$/).isVisible(),false)
  await click(/^Exposure$/)
  await button(/^Remeasure$/).waitFor()
  await click(/^Remeasure$/)
  await page.getByText(/^Held /).waitFor()
  assert.equal(await page.getByRole('spinbutton').count(), 0)
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 2)
})

test('a temporary log is identified at capture, before opening Log', async t => {
  const { page, click } = await meter(t)
  await page.evaluate(() => {
    window.allowed = true
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'analog-meter:readings') throw new DOMException('Full', 'QuotaExceededError')
      original.call(this, key, value)
    }
  })
  await click(/^Camera$/)
  await click(/^Meter$/)
  await page.getByText('In Log for this session only.').waitFor()
  assert.equal(await page.getByText('Saved to Log.').count(), 0)
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 1)
})

test('reference starts from the held EV100 and keeps the applied value when edited', async t => {
  const { page, click, iso, ev } = await meter(t)
  await page.evaluate(() => {
    window.allowed = true
    window.metadata = { iso: 100, exposureTime: 100, fNumber: 2 }
  })
  await click(/^Camera$/)
  await click(/^Meter$/)
  await page.getByText(/^Held .*8\.6 EV/).waitFor()
  await iso(400)
  assert.equal(await ev(), 10.6)
  await click(/^Settings$/)
  await openCalibration(page)
  await click('Set reference')
  const input = page.getByRole('spinbutton', { name: /Reference EV/ })
  assert.equal(await input.inputValue(), '8.6')
  await input.press('Enter')
  await page.getByText(/^Held .*8\.6 EV/).waitFor()
  assert.equal(await page.getByRole('button', { name: /^Edit reference/ }).count(), 0)
  assert.doesNotMatch(await page.locator('main').innerText(), /Camera estimate/)
  await click(/^Settings$/)
  await openCalibration(page)
  await click('Set reference')
  await input.fill('11.3')
  await input.press('Enter')
  assert.equal(await ev(), 13.3)
  await click(/^Edit reference/)
  assert.equal(await input.inputValue(), '11.3')
  await click(/^Reset$/)
  assert.equal(await ev(), 10.6)
})

test('native camera uses paired frames and metadata without opening a second web camera', async t => {
  const { page, click, ev } = await meter(t, 'ko-KR')
  await page.addInitScript(() => {
    window.androidBridge = {}
    window.actions = []
    window.Capacitor = {
      PluginHeaders: [{ name: 'MeterCamera', methods: ['start', 'read', 'stop'].map(name => ({ name, rtype: 'promise' })) }],
      async nativePromise(plugin, method) {
        window.actions.push([plugin, method])
        if (method !== 'read') return {}
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 240
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#777'
        ctx.fillRect(0, 0, 320, 240)
        return { jpeg: canvas.toDataURL('image/jpeg').split(',')[1], rotation: 90,
          iso: window.sensorISO ?? 100, seconds: 0.01, fNumber: 2 }
      },
    }
  })
  await page.reload()
  assert.equal(await page.evaluate(() => window.actions.length), 0)
  await click(/^카메라$/)
  await page.getByText(/^실시간 .*8\.6 EV/).waitFor({ timeout: 2500 })
  assert.deepEqual(await page.locator('canvas').evaluate(el => [el.width, el.height]), [240, 320])
  await click(/^측광$/)
  await page.getByText(/^측광 고정 .*8\.6 EV/).waitFor()
  await page.waitForFunction(() => JSON.parse(localStorage['analog-meter:readings'] || '[]')[0]?.capture.ev.toFixed(1) === '8.6')
  assert.equal(await page.getByText('기록에 저장했습니다.').count(), 0)
  await setHidden(page, true)
  await page.waitForFunction(() => window.actions.at(-1)?.[1] === 'stop')
  await page.evaluate(() => { window.sensorISO = 400 })
  await setHidden(page, false)
  await page.waitForFunction(() => window.actions.filter(([, action]) => action === 'start').length === 2)
  assert.equal(await ev(), 8.6)
  await click('실시간 측광')
  await page.getByText(/^실시간 .*6\.6 EV/).waitFor()
  await click(/^스팟$/)
  await click(/^측광$/)
  await page.getByText(/^측광 고정 .*6\.6 EV/).waitFor()
  const color = () => page.locator('[data-spot=held]').evaluate(el => getComputedStyle(el).borderColor)
  const initial = await color()
  await page.getByRole('group', { name: '목표 존' }).getByText('III', { exact: true }).click()
  assert.notEqual(await color(), initial)
  assert.equal(await ev(), 8.6)
  await click(/^기록$/)
  await page.waitForFunction(() => window.actions.at(-1)?.[1] === 'stop')
  await click(/^수동 EV$/)
  assert.deepEqual(await page.evaluate(() => window.actions.filter(([, action]) => action !== 'read')),
    [['MeterCamera', 'start'], ['MeterCamera', 'stop'], ['MeterCamera', 'start'], ['MeterCamera', 'stop']])
  assert.equal(await page.evaluate(() => window.cameraRequests ?? 0), 0)
})

test('native permission denial can be retried and an interrupted feed clears the previous EV', async t => {
  const { page, click, result } = await meter(t)
  await page.addInitScript(() => {
    window.CapacitorCustomPlatform = { name: 'ios' }
    window.Capacitor = {
      PluginHeaders: [{ name: 'MeterCamera', methods: ['start', 'read', 'stop'].map(name => ({ name, rtype: 'promise' })) }],
      async nativePromise(plugin, method) {
        if (method === 'start' && !window.allowed) throw Object.assign(new Error('Denied'), { code: 'DENIED' })
        if (method !== 'read') return {}
        if (window.interrupted) throw new Error('Stopped')
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#777'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        return { jpeg: canvas.toDataURL('image/jpeg').split(',')[1], iso: window.noISO ? 0 : 100, seconds: 0.01, fNumber: 2 }
      },
    }
  })
  await page.reload()
  await click(/^Camera$/)
  await page.getByText(/Allow camera access.*device settings/).waitFor({ timeout: 2500 })
  await page.evaluate(() => { window.allowed = true })
  await click('Retry camera')
  await page.getByText(/^Live .*8\.6 EV/).waitFor()
  await page.evaluate(() => { window.noISO = true })
  await page.getByText(/^Live .*stops/).waitFor()
  assert.equal(await result.count(), 0)
  await page.evaluate(() => { window.noISO = false })
  await result.waitFor()
  await page.evaluate(() => { window.interrupted = true })
  await page.getByRole('button', { name: 'Retry camera' }).waitFor()
  assert.equal(await result.count(), 0)
})

// A small JPEG APP1 segment with a little-endian TIFF ExifIFD. The photo
// has different pixels and exposure from the live track.
async function mockPhoto(page) {
  await page.evaluate(() => {
    window.allowed = true
    window.photos = []
    window.ImageCapture = class {
      constructor(track) {
        if (track !== window.lastTrack) throw new Error('Wrong track')
      }
      async takePhoto(settings) {
        window.photos.push(settings)
        if (window.badShot === 'reject') throw new Error('Unavailable')
        if (window.badShot === 'late') return new Promise(resolve => { window.finish = resolve })
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 240
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#777'
        ctx.fillRect(0, 0, 320, 240)
        if (window.split) {
          ctx.fillStyle = '#bbb'
          ctx.fillRect(160, 0, 160, 240)
        }
        const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'))
        if (window.badShot === 'missing') return jpeg
        const data = new Uint8Array(102)
        const view = new DataView(data.buffer)
        data.set([255, 225, 0, 100, 69, 120, 105, 102, 0, 0, 73, 73, 42, 0, 8, 0, 0, 0])
        const short = (offset, n) => view.setUint16(10 + offset, n, true)
        const long = (offset, n) => view.setUint32(10 + offset, n, true)
        const entry = (offset, tag, type, value) => {
          short(offset, tag)
          short(offset + 2, type)
          long(offset + 4, 1)
          long(offset + 8, value)
        }
        short(8, 1)
        entry(10, 0x8769, 4, 26)
        short(26, 4)
        entry(28, 0x829a, 5, 76)
        entry(40, 0x829d, 5, 84)
        entry(52, 0x8827, 3, window.badShot === 'invalid' ? 0 : 100)
        entry(64, 0x9209, 3, window.badShot === 'flash' ? 1 : 0)
        long(76, 1)
        long(80, 100)
        long(84, 2)
        long(88, 1)
        return new Blob([jpeg.slice(0, 2), data, jpeg.slice(2)], { type: 'image/jpeg' })
      }
    }
  })
}

test('one in-memory photo supplies EV and same-shot spot pixels without storing JPEG data', async t => {
  const { page, click, ev } = await meter(t)
  await mockPhoto(page)
  await click(/^Camera$/)
  await page.getByText(/^Live .*stops/).waitFor()
  assert.equal(await page.evaluate(() => window.photos.length), 0)
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  assert.equal(await ev(), 8.6)
  assert.doesNotMatch(await page.getByRole('tabpanel').innerText(), /Photo EXIF/)
  await click('Resume live')
  await page.getByText(/^Live .*stops/).waitFor()
  await click(/^Spot$/)
  await page.evaluate(() => { window.split = true })
  const box = await page.locator('video').boundingBox()
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.5)
  await page.getByText(/^Held .*EV/).waitFor()
  assert(await ev() > 9)
  await click('Select Zone III')
  assert(await ev() > 11)
  await click(/^Log$/)
  const rows = page.locator('#panel-log li')
  assert.equal(await rows.count(), 2)
  assert.doesNotMatch(await rows.first().innerText(), /Photo EXIF/)
  assert.deepEqual(await page.evaluate(() => window.photos), [{ fillLightMode: 'off' }, { fillLightMode: 'off' }])
  const stored = await page.evaluate(() => localStorage['analog-meter:readings'])
  assert.equal(JSON.parse(stored)[0].capture.source, 'photo')
  assert(stored.length < 4000 && !/jpeg|base64|blob:/.test(stored))
})

test('unusable photos fall back to the tap frame and a late photo cannot revive a closed session', async t => {
  const { page, click, result } = await meter(t)
  await mockPhoto(page)
  await click(/^Camera$/)
  for (const bad of ['missing', 'reject', 'invalid', 'flash']) {
    await page.evaluate(value => { window.badShot = value }, bad)
    await page.getByText(/^Live .*stops/).waitFor()
    await click(/^Meter$/)
    await page.getByText(/^Held .*stops/).waitFor()
    assert.equal(await result.count(), 0)
    await click('Resume live')
  }
  await page.evaluate(() => { window.badShot = 'late' })
  await click(/^Meter$/)
  await page.waitForFunction(() => !!window.finish)
  await click(/^Manual EV$/)
  await page.evaluate(() => window.finish(new Blob()))
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 0)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage['analog-meter:readings']).length), 4)
})

test('manual and camera share settings tabs, film, ND and draft cancellation', async t => {
  const {page, click} = await meter(t)
  await click(/^Manual EV$/)
  const tabs = page.getByRole('tab')
  assert.deepEqual(await tabs.allTextContents(), ['Settings', 'Exposure', 'Log'])
  await click(/^Settings$/)
  const groups = () => page.locator('#panel-settings summary strong').allTextContents()
  const manual = await groups()
  const nd = page.getByLabel('ND FILTER')
  await nd.selectOption('3')
  await click(/^Apply & view exposure$/)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Camera$/)
  await page.getByText(/^Live /).waitFor()
  await click(/^Settings$/)
  assert.deepEqual((await groups()).filter(title => title !== 'Optional calibration'), manual)
  assert.equal(await nd.inputValue(), '3')
  await nd.selectOption('6')
  await click(/^Cancel$/i)
  await click(/^Manual EV$/)
  await click(/^Settings$/)
  assert.equal(await nd.inputValue(), '3')
})

test('tap the reading itself or use the keyboard, with no separate action line', async t => {
  const {page, retry, click, ev} = await meter(t)
  await retry(true)
  await click(/^Log$/)
  const row = page.locator('#panel-log li').first()
  assert.doesNotMatch(await row.innerText(), /View pairs|Reference estimate/)
  const hit = await row.getByRole('button').boundingBox()
  const bounds = await row.boundingBox()
  assert(hit.height >= 44 && bounds.height - hit.height <= 1 && hit.width === bounds.width)
  await row.getByText(/ISO 100/).click()
  assert.equal(await ev(), 12)
  await click(/^Log$/)
  assert(await row.getByRole('button').evaluate(el => el === document.activeElement))
  await row.getByRole('button').press('Space')
  assert.equal(await ev(), 12)
  await page.reload()
  await click(/^Manual EV$/)
  await page.getByRole('slider', {name:/Manual EV/}).press('PageUp')
  await page.getByRole('slider', {name:/Manual EV/}).press('PageDown')
  await click(/^Log$/)
  await row.getByRole('button').press('Enter')
  assert.equal(await ev(), 12)
  await click(/^Log$/)
  assert(await row.getByRole('button').evaluate(el => el === document.activeElement))
})

test('meter dials keep full tap targets as labels recede from the center', async t => {
  const { page, retry } = await meter(t)
  await retry()
  const ec = page.getByRole('slider', { name: 'Exposure compensation' })
  const focal = page.getByRole('slider', { name: /Focal length/ })
  assert.equal(await ec.getByRole('button').count(), 19)
  assert.equal(await ec.locator('button').first().evaluate(el => el.offsetWidth), 44)
  assert.equal(await focal.getByText(/mm$/).count(), 1)
  await ec.getByRole('button', { name: '+0.3', exact: true }).click()
  await ec.locator('button[aria-pressed=true]').getByText('+0.3', { exact: true }).waitFor()
  await page.waitForFunction(() => {
    const center = document.querySelector('[role=slider][aria-valuenow="0.3"] button[aria-pressed=true] span')
    if (!center || center.textContent !== '+0.3') return false
    const next = center.parentElement.nextElementSibling
    const opacity = el => Number(getComputedStyle(el).opacity)
    return opacity(center) === 1 && opacity(next.firstElementChild) < 1 &&
      opacity(next.firstElementChild) > opacity(next.nextElementSibling.firstElementChild)
  })
  for (const [key, value] of [['Home', '-3'], ['End', '3']]) {
    await ec.press(key)
    assert.equal(await ec.getAttribute('aria-valuenow'), value)
  }
})

test('Korean manual controls stay in place when recalling a reading on the unfolded display', async t => {
  const { page, click } = await meter(t, 'ko-KR')
  await page.setViewportSize({ width: 840, height: 700 })
  const arc = page.locator('svg[role=slider]')
  await arc.press('PageUp')
  const positions = () => page.locator('svg[role=slider], main output, header:has(nav)').evaluateAll(
    nodes => nodes.map(node => [node.getBoundingClientRect().left, node.getBoundingClientRect().top]))
  const before = await positions()
  await click(/^기록$/)
  await page.locator('#panel-log li button').first().click()
  assert.deepEqual(await positions(), before)
  await click(/^기록 .*해제$/)
  assert.deepEqual(await positions(), before)
})

test('manual startup restores the last controls and recalls separate readings in Exposure', async t => {
  const { page, click, result, iso, ev } = await meter(t)
  assert.equal(await result.count(), 1)
  const manual = page.getByRole('slider', { name: /Manual EV/ })
  await iso(400)
  await manual.press('PageUp')
  await manual.press('PageUp')
  await page.getByRole('slider', { name: 'Exposure compensation' }).press('ArrowRight')
  await page.getByRole('radio', { checked: true }).press('ArrowRight')
  const last = await result.innerText()
  await click(/^Log$/)
  const rows = page.locator('#panel-log li')
  await rows.first().waitFor()
  assert.equal(await rows.count(), 1)
  await page.reload()
  assert.equal(await result.innerText(), last)
  assert.equal(await manual.getAttribute('aria-valuenow'), '14')
  assert.equal(await page.locator('[aria-disabled=false]:has([aria-label="Exposure compensation"]) svg rect').first().getAttribute('fill'), 'var(--green)')
  const original = await ev()
  await manual.press('PageDown')
  await click(/^Log$/)
  await rows.nth(1).getByRole('button').click()
  assert.equal(await page.locator('#tab-meterTab').getAttribute('aria-selected'), 'true')
  assert.equal(await ev(), original)
  await manual.press('PageUp')
  assert.equal(await ev(), original + 1)
  await iso(100)
  assert.equal(await ev(), original - 1)
  await click(/^Log .*Remove/i)
  assert.equal(await ev(), original - 1)
  await click(/^Camera$/)
  await page.getByRole('button', {name: 'Retry camera'}).waitFor()
  await click(/^Log$/)
  assert.equal(await rows.count(), 0)
})

test('camera resumes framing, spot and separate pair locks but starts with a new scene', async t => {
  const { page, click, result, retry } = await meter(t)
  await click('Lock shutter speed')
  const manual = await result.innerText()
  await retry(true)
  await click('Lock aperture')
  await page.getByRole('radio', {checked: true}).press('ArrowRight')
  const camera = await result.locator('button').first().innerText()
  await page.getByRole('slider', { name: /Focal length/ }).press('ArrowRight')
  await click(/^Spot$/)
  await click('Select Zone III')
  await page.addInitScript(() => { window.allowed = true })
  await page.reload()
  await page.getByText(/^Live .*stops/).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Select Zone III' }).getAttribute('aria-pressed'), 'true')
  assert.equal(await result.count(), 0)
  await click(/^Average$/)
  assert.equal(await page.getByRole('slider', { name: /Focal length/ }).getAttribute('aria-valuetext'), '28mm')
  await page.evaluate(() => { window.lastTrack.getSettings = () => ({iso: 100, exposureTime: 100, fNumber: 2}) })
  await page.getByText(/^Live .*EV/).waitFor()
  assert.equal(await result.locator('button').first().innerText(), camera)
  await click(/^Manual EV$/)
  assert.equal(await result.innerText(), manual)
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 1)
})

test('manual edits settle once, skip duplicates and clear independently from camera', async t => {
  const { page, click, retry } = await meter(t)
  await retry(true)
  await click(/^Manual EV$/)
  const arc = page.getByRole('slider', { name: /Manual EV/ })
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight']) await arc.press(key)
  await page.waitForFunction(() => JSON.parse(localStorage['analog-meter:manual-readings'] || '[]')[0]?.capture.ev === 13)
  await arc.press('PageUp')
  await arc.press('PageDown')
  await click(/^Log$/)
  const rows = page.locator('#panel-log li')
  assert.equal(await rows.count(), 1)
  await rows.first().getByRole('button').click()
  assert(await arc.isEnabled())
  await click(/^Log$/)
  await clearMeterLog(page)
  await rows.first().waitFor({state:'hidden'})
  await click(/^Camera$/)
  await rows.first().waitFor()
  assert.equal(await page.getByRole('tab', { name: 'Log', selected: true }).count(), 1)
  assert.equal(await rows.count(), 1)
  await click(/^Exposure$/)
  await arc.waitFor()
  await click(/^Log$/)
  await click(/^Camera$/)
  await rows.first().getByRole('button').click()
  await page.getByText(/^Log .*EV/).first().waitFor()
  await page.getByRole('button', { name: 'Remeasure' }).waitFor()
})

test('immediate reload saves the final manual value once without waiting for the idle timer', async t => {
  const { page, click } = await meter(t)
  await page.getByRole('slider', {name: /Manual EV/}).press('PageUp')
  await page.reload()
  await click(/^Log$/)
  const rows = page.locator('#panel-log li')
  assert.equal(await rows.count(), 1)
  assert.match(await rows.innerText(), /13.0 EV/)
})

test('Fold portrait feed sets the minimum equivalent focal length independent of window size', async t => {
  const { page, click } = await meter(t, 'ko-KR', [480, 640])
  await page.setViewportSize({width:344,height:803})
  await page.evaluate(() => { window.allowed = true })
  await click(/^카메라$/)
  const dial = page.locator('[role=slider][aria-valuetext$=mm]')
  await dial.waitFor()
  assert.equal(await dial.getAttribute('aria-valuemin'), '33')
  await page.setViewportSize({width:728,height:656})
  assert.equal(await dial.getAttribute('aria-valuenow'), '33')
  await dial.press('ArrowRight')
  assert.equal(await dial.getAttribute('aria-valuenow'), '35')
  await click(/^사진 방향,/)
  assert.equal(await dial.getAttribute('aria-valuemin'), '25')
  assert.equal(await dial.getAttribute('aria-valuenow'), '35')
  await dial.press('Home')
  await click(/^사진 방향,/)
  await page.locator('video').click({force:true})
  await page.waitForFunction(() => JSON.parse(localStorage['analog-meter:readings'] || '[]')[0]?.capture.area.mm === 33)
})

test('a measured lens fills missing aperture only for the same camera and zoom', async t => {
  const { page, click, ev } = await meter(t)
  await page.addInitScript(() => {
    window.allowed = true
    window.metadata = { deviceId: 'wide', zoom: 1, iso: 100, exposureTime: 100 }
  })
  await page.reload()
  await page.evaluate(() => { window.metadata.fNumber = 2 })
  await click(/^Camera$/)
  await page.getByText(/^Live .*EV/).waitFor()
  await click(/^Meter$/)
  await page.getByText(/^Held .*EV/).waitFor()
  await page.reload()
  await page.getByText(/^Live /).waitFor()
  assert.equal(await page.locator('main output').count(), 1)
  assert.equal(await ev(), 8.6)
  await page.evaluate(() => { window.metadata.zoom = 3 })
  await page.getByText(/^Live .*stops/).waitFor()
  assert.equal(await page.locator('main output').count(), 0)
  await page.evaluate(() => { window.metadata = {...window.metadata, zoom:1, deviceId:'other'} })
  await click(/^Meter$/)
  await page.getByText(/^Held .*stops/).waitFor()
})

test('photo EXIF supplies a reusable aperture, a new reading overrides it, and removal survives reload', async t => {
  const { page, click, ev } = await meter(t)
  await page.addInitScript(() => {
    window.allowed = true
    window.metadata = { deviceId:'rear', iso:100, exposureTime:100 }
  })
  await page.reload()
  await mockPhoto(page)
  await click(/^Camera$/)
  await click(/^Meter$/)
  await page.getByText(/^Held .*EV/).waitFor()
  assert.equal(await ev(), 8.6)
  await page.reload()
  await page.getByText(/^Live .*EV/).waitFor()
  assert.equal(await ev(), 8.6)
  await click(/^Settings$/)
  await openCalibration(page)
  await page.getByText('Saved aperture f/2').waitFor()
  await page.evaluate(() => { window.metadata.fNumber = 4 })
  await page.getByText('From camera f/4').waitFor()
  await click(/^Exposure$/)
  assert.equal(await ev(), 10.6)
  await page.reload()
  await page.getByText(/^Live .*EV/).waitFor()
  assert.equal(await ev(), 10.6)
  await click(/^Settings$/)
  await openCalibration(page)
  await click(/^Remove$/)
  await page.getByRole('spinbutton', { name:/phone lens aperture/i }).waitFor()
  await page.reload()
  await page.getByText(/^Live .*stops/).waitFor()
  assert.equal(await page.locator('main output').count(), 0)
})

test('spot marker follows the live center, held tap, resume and pattern changes', async t => {
  const { page, click } = await meter(t, 'ko-KR', [480, 640])
  await page.evaluate(() => { window.allowed = true })
  await click(/^카메라$/)
  const video = page.locator('video')
  const marker = page.locator('[data-spot]')
  await click(/^스팟$/)
  assert.equal(await marker.count(), 1)
  assert.deepEqual(await page.getByRole('tab').allTextContents(), ['설정', '노출', '기록'])
  async function check(x, y, state) {
    const frame = await video.boundingBox()
    const box = await marker.boundingBox()
    assert(Math.abs(box.x + box.width / 2 - frame.x - frame.width * x) < 2)
    assert(Math.abs(box.y + box.height / 2 - frame.y - frame.height * y) < 2)
    assert(box.width >= 26 && box.width <= 32 && box.width === box.height)
    assert.equal(await marker.getAttribute('data-spot'), state)
    return marker.evaluate(el => getComputedStyle(el).borderColor)
  }
  const liveColor = await check(.5, .5, 'live')
  await click(/^측광$/)
  await page.getByText(/^측광 고정 /).waitFor()
  assert.notEqual(await check(.5, .5, 'held'), liveColor)
  const frame = await video.boundingBox()
  await page.mouse.click(frame.x + frame.width * .72, frame.y + frame.height * .6)
  await page.locator('[data-spot=held]').waitFor()
  await check(.72, .6, 'held')
  await click(/^다시 측광$/)
  await page.locator('[data-spot=held]').waitFor()
  await check(.72, .6, 'held')
  await click(/^실시간 측광$/)
  assert.equal(await check(.5, .5, 'live'), liveColor)
  await click(/^평균$/)
  assert.equal(await marker.count(), 0)
  await click(/^기록$/)
  assert.equal(await page.locator('#panel-log li').count(), 3)
  await page.locator('#panel-log li button').first().click()
  assert.equal(await marker.count(), 0)
})

test('portrait camera has a fixed input shutter, collapsible exposure and a temporary hold', async t => {
  const { page, button, click } = await meter(t)
  await page.setViewportSize({ width: 390, height: 450 })
  await page.evaluate(() => { window.allowed = true; window.metadata = { iso: 100, exposureTime: 100, fNumber: 2 } })
  await click(/^Camera$/)
  await page.getByText(/^Live .*EV/).waitFor()
  const shutter = page.locator('[data-shutter]')
  assert.equal(await shutter.count(), 1)
  const box = await shutter.boundingBox()
  const tabsBox = await page.getByRole('tablist').boundingBox()
  assert(Math.abs(box.x + box.width / 2 - 195) <= 1)
  const finder = await page.locator('video').locator('..').boundingBox()
  assert(box.y >= finder.y + finder.height && box.y + box.height <= tabsBox.y)
  const toggle = page.locator('button[data-pairs]')
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(await page.locator('main ul[role=radiogroup]').isVisible(), false)
  await toggle.click()
  await page.getByRole('radiogroup').waitFor()
  assert.deepEqual(await shutter.boundingBox(), box)
  await showPairs(page)
  await page.locator('main li label').filter({ hasText: /^f\/5\.6/ }).first().click()
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await shutter.hover()
  await page.mouse.down()
  await page.locator('[role=status]').filter({hasText:/Temporary hold.*EV/}).waitFor()
  await page.mouse.up()
  await page.getByText(/^Live .*EV/).waitFor()
  // Hold the next frame until after the finger lifts.
  await page.evaluate(() => {
    window.Worker = class {
      postMessage() { window.finishFrame = () => this.onmessage({ data: 0.6 }) }
      terminate() { window.finished = true }
    }
  })
  await shutter.hover()
  await page.mouse.down()
  await page.waitForFunction(() => !!window.finishFrame)
  await page.mouse.up()
  await page.evaluate(() => window.finishFrame())
  await page.waitForFunction(() => window.finished)
  await page.getByText(/^Live .*EV/).waitFor()
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 0)
  await click(/^Exposure$/)
  await click(/^Spot$/)
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  assert.deepEqual(await shutter.boundingBox(), box)
  const compare = button(/^Compare$/)
  assert((await compare.boundingBox()).x > box.x)
  await click(/^Settings$/)
  await openGroup(page, 'App settings')
  await page.getByRole('checkbox', { name: /Left-handed/ }).check()
  await click('Apply & view exposure')
  assert((await compare.boundingBox()).x < box.x)
  assert.equal(await page.evaluate(() => localStorage['analog-meter:left-hand']), 'true')
  await compare.click()
  const frame = await page.locator('canvas').boundingBox()
  await page.mouse.click(frame.x + 40, frame.y + 40)
  await page.locator('[data-comparison]').waitFor()
  assert.deepEqual(await shutter.boundingBox(), box)
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 1)
})

test('foldable camera keeps the same shutter, exposure and spot comparison across the hinge', async t => {
  const { page, click, result, ev } = await meter(t, 'en-US', [480, 640])
  await page.setViewportSize({ width: 344, height: 803 })
  await page.evaluate(() => {
    window.allowed = true
    window.metadata = { iso: 100, exposureTime: 100, fNumber: 2 }
    window.right = '#ddd'
  })
  await click(/^Camera$/)
  await page.getByText(/^Live .*EV/).waitFor()
  const shutter = page.locator('[data-shutter]')
  const cover = await shutter.elementHandle()
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  await showPairs(page)
  await page.locator('main li label').filter({ hasText: /^f\/5\.6/ }).first().click()
  const locked = await result.innerText()
  const before = await ev()
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert(await cover.evaluate(el => el.isConnected && el.matches('[data-shutter]')), 'keep the camera shutter mounted')
    const box = await shutter.boundingBox()
    const tabs = await page.getByRole('tablist').boundingBox()
    assert(box.y > (await page.locator('video').boundingBox()).y && box.y + box.height <= tabs.y && tabs.y + tabs.height <= height)
    const patterns = await page.getByRole('group', { name: 'Metering pattern' }).boundingBox()
    if (width >= 600) {
      assert(box.x + box.width < width / 2 && patterns.x + patterns.width < width / 2)
      assert(await page.getByRole('radiogroup').isVisible())
      const video = await page.locator('video').boundingBox()
      assert(video.x + video.width < width / 2 && Math.abs(video.width / video.height - .75) < .01)
    } else {
      assert(Math.abs(box.x + box.width / 2 - width / 2) < 1)
      assert(await page.getByRole('radiogroup').isVisible())
    }
    return box
  }
  const unfolded = await resize(656, 728)
  assert.equal(await ev(), before)
  assert.match(await result.innerText(), /f\/5\.6/)
  await resize(344, 803)
  assert.equal(await result.innerText(), locked)
  await click(/^Spot$/)
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  await click(/^Compare$/)
  const frame = await page.locator('canvas').boundingBox()
  await page.mouse.click(frame.x + frame.width * .82, frame.y + frame.height * .5)
  const stats = page.locator('[data-comparison]')
  const comparison = await stats.innerText()
  assert.deepEqual(await resize(656, 728), unfolded)
  for (const [width, height] of [[728,656], [416,657], [816,616], [616,816], [752,835], [344,803]]) {
    await resize(width, height)
    assert.equal(await stats.innerText(), comparison)
    assert.equal(await page.locator('[data-probe=true]').count(), 1)
  }
  assert.equal(await page.evaluate(() => window.cameraRequests), 1)
  await click(/^Log$/)
  assert.equal(await page.locator('#panel-log li').count(), 2)
})

test('left-handed split mirrors input controls and keeps the film dialog in the results pane', async t => {
  const { page, click } = await meter(t)
  await page.setViewportSize({ width: 816, height: 616 })
  await page.evaluate(() => {
    window.allowed = true
    window.metadata = { iso: 100, exposureTime: 100, fNumber: 2 }
  })
  await click(/^Camera$/)
  await page.getByText(/^Live .*EV/).waitFor()
  await click(/^Settings$/)
  await openGroup(page, 'App settings')
  await page.getByRole('checkbox', { name: /Left-handed/ }).check()
  await click('APPLY')
  await page.getByText(/^Live .*EV/).waitFor()
  await page.locator('[data-hand=left]').waitFor()
  const left = await page.locator('main').boundingBox()
  assert(left.x + left.width < 408)
  assert((await page.locator('video').boundingBox()).x > 408)
  assert((await page.locator('[data-shutter]').boundingBox()).x > 408)
  await click(/^Film speed/)
  const dialog = await page.getByRole('dialog').boundingBox()
  assert(dialog.x + dialog.width < 408)
  await page.keyboard.press('Escape')
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  await click(/^Log$/)
  await page.locator('#panel-log li button').first().click()
  assert.deepEqual(await page.locator('main').boundingBox(), left)
  await click(/^Resume live$/)
  await page.getByText(/^Live .*EV/).waitFor()
})

test('direct EI preserves box ISO, holds Apply still, and survives reload and preset restore', async t => {
  const { page, click, ev, iso, preset } = await meter(t)
  await iso(400)
  const dialog = page.getByRole('dialog')
  const choice = name => dialog.getByRole('button', { name, exact: true })
  const choose = name => choice(name).click()
  await click(/^Film speed/)
  await dialog.getByRole('button', { name: /Metering speed/ }).click()
  const apply = dialog.getByRole('button', { name: /Apply/ })
  const top = (await apply.boundingBox()).y
  await assertFilmChoice(choice('Same as film speed'), 'Same as film speed')
  await choose('EI 200')
  await assertFilmChoice(choice('EI 200'), 'EI 200')
  assert.equal((await apply.boundingBox()).y, top)
  await dialog.getByText('+1 stop', { exact: true }).waitFor()
  await apply.click()
  assert.equal(await ev(), 13)
  await page.reload()
  await page.getByRole('button', { name: /ISO 400 EI 200/ }).waitFor()
  assert.equal(await ev(), 13)
  await preset('Save')
  await page.getByRole('textbox').fill('Test EI')
  await page.keyboard.press('Enter')
  await click(/ISO 400 EI 200/)
  await choose('Same as film speed')
  await choose('Cancel')
  assert.equal(await ev(), 13)
  await click(/ISO 400 EI 200/)
  await choose('Same as film speed')
  await apply.click()
  assert.equal(await ev(), 14)
  await preset('Load')
  await click(/Test EI ISO 400/)
  assert.equal(await ev(), 13)
})

test('direct EI combines with average EC, pauses EC in spot and protects captured EI', async t => {
  const { page, click, retry, ev, iso } = await meter(t)
  await retry(true)
  await iso(400)
  const ec = page.getByRole('slider', { name: 'Exposure compensation' })
  for (let i = 0; i < 3; i++) await ec.press('ArrowRight')
  const dialog = page.getByRole('dialog')
  await click(/^Film speed/)
  await click(/Metering speed/)
  await click(/^EI 800$/)
  await dialog.getByText('Same as baseline').waitFor()
  await click('Apply EI 800')
  assert.equal(await ev(), 14)
  await click(/^Spot$/)
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  assert.equal(await ev(), 15)
  await click(/ISO 400 EI 800/)
  await dialog.getByText('−1 stop', { exact: true }).waitFor()
  await click(/^EI 200$/)
  await click('Apply EI 200')
  assert.equal(await ev(), 13)
  await click(/^Log$/)
  await page.locator('#panel-log li button').first().click()
  assert.equal(await ev(), 15)
  await click(/ISO 400 EI 800/)
  await dialog.getByRole('combobox', { name: 'Other EI' }).selectOption('320')
  await click('Apply EI 320')
  assert.equal(await ev(), 13.7)
  await click('Resume live')
  await page.getByText(/^Live /).waitFor()
  assert.equal(await ev(), 13)
  await click(/^Average$/)
  await page.getByText(/^Live /).waitFor()
  assert.equal(await ev(), 12)
})

test('film speed editor applies direct EI once and keeps the other settings draft independent', async t => {
  const { page, click } = await meter(t)
  await page.setViewportSize({ width: 320, height: 568 })
  await page.evaluate(() => localStorage.setItem('analog-meter:film-iso', JSON.stringify({ iso: 400, expiry: '2012-11' })))
  await page.reload()
  const stored = () => page.evaluate(() => JSON.parse(localStorage['analog-meter:film-iso']))
  const dialog = page.getByRole('dialog')
  await click(/^Settings$/)
  await page.getByRole('combobox', { name: 'ND FILTER' }).selectOption('2')
  await click(/ISO 400 EI/)
  await click(/Metering speed/)
  await click(/^EI 200$/)
  assert.equal(await dialog.getByRole('checkbox').isChecked(), false)
  assert(await dialog.getByRole('checkbox').evaluate(el => el.getBoundingClientRect().bottom < el.closest('dialog').querySelector('footer').getBoundingClientRect().top))
  assert.deepEqual(await stored(), { iso: 400, expiry: '2012-11' })
  await click('Apply EI 200')
  assert.deepEqual(await stored(), { iso: 400, manualEI: 200 })
  assert.equal(await page.getByRole('combobox', { name: 'ND FILTER' }).inputValue(), '2')
  await click('CANCEL')
  await page.reload()
  assert.deepEqual(await stored(), { iso: 400, manualEI: 200 })
  await click(/ISO 400 EI 200/)
  await dialog.getByRole('checkbox').check()
  assert(await dialog.getByRole('button', { name: /Apply/ }).isDisabled())
  await page.keyboard.press('Escape')
  assert.deepEqual(await stored(), { iso: 400, manualEI: 200 })
})

test('shared layout keeps framing and navigation across modes, tabs and light changes', async t => {
  const { page, click } = await meter(t, 'en-US', [480, 640])
  await page.setViewportSize({ width: 656, height: 728 })
  const tabs = page.getByRole('tablist')
  const original = await tabs.boundingBox()
  await page.evaluate(() => {
    window.allowed = true
    window.metadata = { iso: 100, exposureTime: 40, fNumber: 2 }
  })
  await click(/^Camera$/)
  await page.getByText(/^Live .*EV/).waitFor()
  assert.deepEqual(await tabs.boundingBox(), original)
  for (const width of [656, 402, 479, 480, 481, 844]) {
    await page.setViewportSize({ width, height: 874 })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const geometry = () => page.locator('video:visible, [class*=guideBox]:visible, nav, [role=tablist], header button[aria-haspopup=dialog]').evaluateAll(
      nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
    const before = await geometry()
    assert.equal(before.length, 5)
    assert(await page.locator('main [role=radiogroup]').evaluate(list => {
      const box = list.getBoundingClientRect()
      const rows = Array.from(list.children, row => row.getBoundingClientRect())
      return rows.every(row => row.height >= 44 && (row.bottom <= box.top + 1 || row.top >= box.bottom - 1 ||
        (row.top >= box.top - 1 && row.bottom <= box.bottom + 1)))
    }), 'whole rows at width ' + width)
    for (const name of ['Settings', 'Log', 'Exposure']) {
      await page.getByRole('tab', { name, exact: true }).click()
      if (name === 'Exposure') {
        await page.locator('main output').waitFor()
        assert.deepEqual(await geometry(), before, width + ' ' + name)
      } else if (name === 'Log') {
        const boxes = await geometry()
        assert.equal(boxes.length, 2)
        assert.deepEqual(boxes[1], before[4])
      } else {
        assert.equal(await page.locator('video').isVisible(), false)
        assert.deepEqual(await geometry(), [before[0], before[1], before[4]])
      }
    }
    await page.evaluate(() => { window.light = '#000' })
    await page.locator('main output').waitFor({state:'hidden'})
    assert.deepEqual(await geometry(), before)
    await page.evaluate(() => { window.light = '#777' })
    await page.locator('main output').waitFor()
    assert.deepEqual(await geometry(), before)
  }
  assert.equal(await page.evaluate(() => window.cameraRequests), 7)
})

test('delayed permission and mode changes respect the selected workspace', async t => {
  const { page, click } = await meter(t)
  await page.evaluate(() => {
    window.allowed = true
    const request = navigator.mediaDevices.getUserMedia
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
      window.grant = () => resolve(request())
    })
  })
  await click(/^Settings$/)
  await click(/^Camera$/)
  const selected = () => page.getByRole('tab', { selected: true }).innerText()
  assert.equal(await selected(), 'Settings')
  assert.equal(await page.evaluate(() => typeof window.grant), 'undefined')
  await click(/^Exposure$/)
  await page.waitForFunction(() => window.grant !== undefined)
  await click(/^Log$/)
  await page.evaluate(() => { window.grant(); delete window.grant })
  await page.waitForFunction(() => window.lastTrack?.readyState === 'ended')
  assert.equal(await page.locator('video').isVisible(), false)
  assert.equal(await page.getByText(/^Live /).count(), 0)
  assert.equal(await selected(), 'Log')
  await click(/^Manual EV$/)
  assert.equal(await selected(), 'Log')
  await click(/^Exposure$/)
  await page.waitForFunction(() => window.grant !== undefined)
  await page.evaluate(() => window.grant())
  await page.getByText(/^Live /).waitFor()
})

test('visible viewport follows the exposed edges across popup and window changes', async t => {
  const { page, click } = await meter(t)
  await page.addStyleTag({ content: ':root { --safe-top: 38px; --safe-bottom: 24px; }' })
  const bounds = () => page.evaluate(() => ({
    header: document.querySelector('header:has(nav)').getBoundingClientRect().top,
    tabs: document.querySelector('[role=tablist]').getBoundingClientRect().bottom,
    scroll: window.scrollY,
  }))
  for (const [width, height] of [[479, 760], [480, 640], [800, 420]]) {
    await page.setViewportSize({ width, height })
    // Model a stale innerHeight on resume, then a panned visual viewport.
    const report = (top, visible, event = 'resize', scale = 1) => page.evaluate(args => {
      const [offsetTop, height, event, scale] = args
      for (const [key, value] of Object.entries({ offsetTop, height, scale })) {
        Object.defineProperty(visualViewport, key, { configurable: true, value })
      }
      visualViewport.dispatchEvent(new Event(event))
    }, [top, visible, event, scale])
    await page.evaluate(h => {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: h - 38 })
    }, height)
    await report(0, height)
    const full = { header: 38, tabs: height - 24, scroll: 0 }
    assert.deepEqual(await bounds(), full)
    await click(/^Film speed/)
    const dialog = page.getByRole('dialog')
    await report(52, height - 104)
    const box = await dialog.boundingBox()
    assert(box.y >= 52 && box.y + box.height <= height - 52 - 24 + 1)
    assert.equal(await dialog.evaluate(el => getComputedStyle(el, '::backdrop').backdropFilter), 'none')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.deepEqual(await bounds(), { header: 58, tabs: height - 52 - 24, scroll: 0 })
    await report(16, height - 104, 'scroll')
    const panned = { header: 38, tabs: height - 88 - 24, scroll: 0 }
    assert.deepEqual(await bounds(), panned)
    await report(80, height / 2, 'resize', 2)
    assert.deepEqual(await bounds(), panned)
    await report(0, height)
    assert.deepEqual(await bounds(), full)
  }
})

test('visible viewport keeps tabs anchored while the view and list share available height', async t => {
  const { page, click } = await meter(t, 'ko-KR', [480, 640])
  await page.setViewportSize({ width: 402, height: 874 })
  // Desktop WebKit does not supply iOS system insets. Emulate only the reported geometry.
  await page.addStyleTag({ content: '[class*="viewport"] { padding-block: 62px 34px !important; }' })
  const tabs = page.getByRole('tablist')
  const sizes = []
  for (const height of [812, 874, 812]) {
    await page.evaluate(h => {
      Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: h })
      window.visualViewport.dispatchEvent(new Event('resize'))
    }, height)
    await page.waitForFunction(h => document.querySelector('[role=tablist]').getBoundingClientRect().bottom === h - 34, height)
    // Allow ResizeObserver to align the selected pair after the new layout.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const rows = await page.getByRole('radiogroup').evaluate(list => {
      const bounds = list.getBoundingClientRect()
      return [...list.children].filter(row => {
        const rect = row.getBoundingClientRect()
        return rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1
      }).map(row => row.querySelector('input').checked)
    })
    const selected = rows.indexOf(true)
    assert(selected > 0 && selected < rows.length - 1, 'show both neighbors of the selected pair')
    sizes.push(await page.evaluate(() => [
      document.querySelector('header:has(nav)').parentElement.clientHeight,
      document.querySelector('main [role=radiogroup]').clientHeight,
    ]))
    assert(await page.locator('header:has(nav)').evaluate(el => el.parentElement.scrollHeight <= el.parentElement.clientHeight))
  }
  assert.deepEqual(sizes[0], sizes[2])
  assert(sizes[1].every((size, i) => size > sizes[0][i]))
  const before = await tabs.boundingBox()
  const output = await page.locator('main output').first().boundingBox()
  await page.getByRole('radiogroup').evaluate(el => { el.scrollTop = el.scrollHeight })
  assert.deepEqual(await page.locator('main output').first().boundingBox(), output)
  assert.deepEqual(await tabs.boundingBox(), before)
  await page.evaluate(() => { window.allowed = true; window.metadata = { iso: 100, exposureTime: 40, fNumber: 2 } })
  await click(/^카메라$/)
  await page.getByText(/^실시간 .*EV/).waitFor()
  assert.deepEqual(await tabs.boundingBox(), before)
  const preview = await page.locator('video').boundingBox()
  const shutter = await page.locator('[data-shutter]').boundingBox()
  await click(/^설정$/)
  const settings = await page.getByRole('tabpanel').boundingBox()
  assert(settings.y <= preview.y && settings.y + settings.height <= before.y)
  assert.equal(await page.locator('video').boundingBox(), null)
  assert.deepEqual(await tabs.boundingBox(), before)
  await click(/^기록$/)
  assert.equal(await page.locator('[data-shutter]').count(),0)
  await click(/^노출$/)
  assert.deepEqual(await page.locator('video').boundingBox(), preview)
  assert.deepEqual(await page.locator('[data-shutter]').boundingBox(), shutter)
  assert.deepEqual(await tabs.boundingBox(), before)
})

test('browsing expands to the header and restores the finder or dial on return', async t => {
  const { page, click } = await meter(t, 'en-US', [480, 640])
  await page.evaluate(() => { window.allowed = true; window.metadata = { iso: 100, exposureTime: 40, fNumber: 2 } })
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const tabs = page.getByRole('tablist')
  const panel = page.getByRole('tabpanel')
  const zone = page.getByRole('group', { name: 'Target zone' })
  const steps = page.getByRole('button', { name: /^(Decrease|Increase) by a third/ })
  for (const mode of ['Manual EV', 'Camera', 'Spot']) {
    const camera = mode !== 'Manual EV'
    await click(new RegExp('^'+mode+'$'))
    if (mode === 'Camera') await page.getByText(/^Live .*EV/).waitFor()
    const view = page.locator(camera ? 'video' : 'svg[aria-valuenow]')
    for (const [width,height] of [[402,716],[320,568],[480,320],[656,728]]) {
      await page.setViewportSize({ width,height })
      await settle()
      const scenario = mode + ' ' + width + '×' + height
      if (!camera) assert.equal(await steps.count(), 2, scenario)
      assert.equal(await zone.isVisible(), mode === 'Spot', scenario)
      const box = await view.boundingBox()
      const original = await tabs.boundingBox()
      const exposure = await panel.boundingBox()

      const pairs = await panel.getByRole('radiogroup').boundingBox()
      const value = await view.getAttribute('aria-valuenow')
      for (const name of ['Settings','Log']) {
        await click(new RegExp('^'+name+'$'))
        await settle()
        assert(await page.getByRole('tabpanel', { name, exact: true }).isVisible(), scenario + ' ' + name)
        assert.deepEqual(await tabs.boundingBox(),original)
        assert.equal(await view.isVisible(), false, scenario)
        assert.equal(await page.locator('[data-shutter]:visible, [role=slider]:visible, main output:visible').count(),0)
        assert.equal(await steps.count(), 0, scenario)
        assert.equal(await zone.isVisible(), false, scenario)
        assert.equal(await page.getByRole('group', { name: 'Metering pattern' }).isVisible(), false, scenario)
        assert.equal(await page.locator('header:has(nav) [role=status]:visible').count(), 0, scenario)
        assert.equal(await page.getByRole('meter').count(), 0)
        const list = await panel.boundingBox()
        assert(list.y+list.height<=original.y)
        assert(original.y - list.y - list.height <= 11, scenario)
        if (pairs) assert(list.height > pairs.height, scenario)
        if (box.y + box.height <= exposure.y) {
          const header = await page.locator('header:has(nav)').boundingBox()
          assert(list.y >= header.y + header.height && list.y <= header.y + header.height + 11, scenario)
        } else assert.equal(list.y, exposure.y, scenario)
        if (name === 'Log') {
          const empty = await panel.getByText('No readings yet.', { exact: true }).boundingBox()
          assert(Math.abs(empty.y + empty.height / 2 - list.y - list.height / 2) <= 1, scenario)
          assert(Math.abs(empty.x + empty.width / 2 - list.x - list.width / 2) <= 1, scenario)
        }
      }
      assert.equal(await page.locator('#panel-log li').count(),0)
      await click(/^Exposure$/)
      if (camera) await page.getByText(/^Live .*EV/).waitFor()
      await settle()
      assert.deepEqual(await view.boundingBox(),box)
      assert.equal(await view.getAttribute('aria-valuenow'),value)
      assert.deepEqual(await panel.boundingBox(),exposure)
      assert.equal(await zone.isVisible(), mode === 'Spot', scenario)
      if (!camera) assert.equal(await view.getAttribute('role'), 'slider', scenario)
    }
  }
  assert.equal(await page.evaluate(()=>window.cameraRequests),9)
})

test('manual gauge groups fine steps and camera recovery centers the action with its heading', async t => {
  const { page, click } = await meter(t, 'ko-KR')
  const gauge = page.locator('svg[role=slider]')
  const control = gauge.locator('..')
  assert.doesNotMatch(await page.locator('header:has(nav)').innerText(), /자동 기록/)
  const plus = control.getByRole('button', { name: '1/3스톱 높이기' })
  for (const [width, height] of [[320, 500], [390, 844], [480, 320], [720, 680]]) {
    await page.setViewportSize({ width, height })
    assert.equal(((await page.locator('body').innerText()).match(/EV/g) ?? []).length, 1)
    assert.equal(await control.getByRole('button').count(), 2)
    assert((await plus.boundingBox()).height >= 44)
    await plus.click()
    assert.equal(await gauge.getAttribute('aria-valuenow'), String(37 / 3))
    await control.getByRole('button', { name: '1/3스톱 낮추기' }).click()
    assert.equal(await gauge.getAttribute('aria-valuenow'), '12')
  }
  await page.evaluate(() => { window.allowed = true; window.light = '#000'; window.metadata = { iso: 100, exposureTime: 40, fNumber: 2 } })
  await click(/^카메라$/)
  const hint = page.getByRole('tabpanel').getByText('빛을 더 비춘 뒤 다시 측광하세요', { exact: true })
  await hint.waitFor()
  for (const [width, height] of [[390, 710], [480, 320]]) {
    await page.setViewportSize({ width, height })
    const focal = await page.locator('[aria-label$="mm"][aria-pressed=true] span').evaluate(el => {
      // Measure the label itself, excluding any space reserved for a tick.
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().toJSON()
    })
    const shutter = await page.locator('[data-shutter]').boundingBox()
    assert(Math.abs(focal.y + focal.height / 2 - shutter.y - shutter.height / 2) <= 1)
    const title = page.getByRole('heading', { name: '측광값 없음' })
    const card = await title.locator('..').boundingBox()
    const top = (await title.boundingBox()).y - card.y
    const text = await hint.boundingBox()
    assert(Math.abs(top - (card.y + card.height - text.y - text.height)) <= 1)
    assert.doesNotMatch(await page.locator('body').innerText(), /≈/)
  }
  await page.evaluate(() => { window.light = '#777' })
  await page.getByText(/^실시간 .*EV/).waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(), /≈/)
})

test('log isolates dark camera and manual inputs from empty history', async t => {
  const { page, click } = await meter(t, 'ko-KR')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 390, height: 812 })
  await page.evaluate(() => { window.allowed = true; window.light = '#000' })
  for (const mode of ['수동 EV', '카메라']) {
    await click(new RegExp('^' + mode + '$'))
    if (mode === '카메라') await page.getByText('너무 어두워 측광 불가').waitFor()
    await click(/^기록$/)
    const log = page.getByRole('tabpanel', { name: '기록' })
    await log.getByText('아직 기록이 없습니다').waitFor()
    assert.doesNotMatch(await page.locator('body').innerText(), /보기 전용|측광 불가|EV₁₀₀/)
    assert.equal(await page.locator('video:visible, svg[aria-valuenow]:visible').count(), 0)
    await click(/^설정$/)
    assert.doesNotMatch(await page.locator('body').innerText(), /보기 전용|측광 불가|빛을 더 비춘|EV₁₀₀/)
    assert.equal(await page.locator('video:visible, svg[aria-valuenow]:visible').count(), 0)
    await click(/^노출$/)
  }
  await page.getByText('너무 어두워 측광 불가').waitFor()
  assert.equal(await page.evaluate(() => window.cameraRequests), 2)
})

test('calibration alone starts capture in settings and closing it releases the track', async t => {
  const { page, click } = await meter(t)
  await page.evaluate(() => { window.allowed = true })
  await click(/^Settings$/)
  await click(/^Camera$/)
  assert.equal(await page.evaluate(() => window.cameraRequests ?? 0), 0)
  await openCalibration(page)
  await openGroup(page, 'Optional calibration')
  await page.waitForFunction(() => window.lastTrack.readyState === 'ended')
  await click(/^Log$/)
  await click(/^Settings$/)
  assert.equal(await page.evaluate(() => window.cameraRequests), 1)
})

test('log filters never edit film or switch the shooting session', async t => {
  const {page, click} = await meter(t)
  await page.evaluate(() => { window.allowed = true; window.metadata = {iso:100,exposureTime:100,fNumber:2} })
  await click(/^Log$/)
  assert.equal(await page.getByRole('button',{name:/^Film speed/}).count(),0)
  await click(/^Camera$/)
  await click(/^Exposure$/)
  assert.equal(await page.evaluate(()=>window.cameraRequests ?? 0),0)
  await click(/^Camera$/)
  await page.getByText(/^Live .*EV/).waitFor()
  await click(/^Meter$/)
  await page.getByText(/^Held /).waitFor()
  await click(/^Log$/)
  assert.equal(await page.evaluate(()=>window.lastTrack.readyState),'ended')
  await click(/^Manual EV$/)
  await click(/^Camera$/)
  assert.equal(await page.evaluate(()=>window.cameraRequests),1)
  await click(/^Exposure$/)
  await page.getByText(/^Held /).waitFor()
  assert.equal(await page.evaluate(()=>window.cameraRequests),2)
})

test('one column places shutter above tabs while split keeps the original tool order', async t => {
  const {page, click} = await meter(t)
  await page.evaluate(() => { window.allowed = true; window.metadata = {iso:100,exposureTime:100,fNumber:2} })
  await click(/^Camera$/)
  await page.getByText(/^Live .*EV/).waitFor()
  for(const [width,height] of [[320,332],[320,500],[390,844],[479,716],[480,320],[656,728]]) {
    await page.setViewportSize({width,height})
    const measure = await page.locator('[data-shutter]').boundingBox()
    const ec = await page.getByRole('slider',{name:'Exposure compensation'}).boundingBox()
    const tabs = await page.getByRole('tablist').boundingBox()
    const result = await page.locator('main output').boundingBox()
    if(width < 480) {
      assert(result.y + result.height <= ec.y && ec.y + ec.height <= measure.y)
      assert(tabs.y >= measure.y + measure.height && tabs.y - measure.y - measure.height <= 11)
    } else assert(measure.y + measure.height <= ec.y && measure.x < result.x)
  }
})
