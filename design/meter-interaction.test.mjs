import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import test from 'node:test'

for (const engine of [chromium, webkit]) test(engine.name() + ' 시안의 전환과 조작 경로', async t => {
  const browser = await engine.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(new URL('./meter-interaction.html',import.meta.url).href)
  const issues = await page.evaluate(async () => {
    const problems = []
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const ids = ['mode','status','iso','tabs']
    const box = id => document.getElementById(id).getBoundingClientRect()
    const shape = id => ['x','y','width','height'].map(k => box(id)[k])
    const click = s => document.querySelector(s).click()
    for (const [w,h] of [[320,320],[300,500],[320,568],[344,650],[402,716],[402,778],[475,760],[476,320],[480,660],[599,506],[600,540],[656,728],[844,390],[390,360],[390,459],[390,460]]) {
      size(w,h)
      await frame()
      const check = msg => problems.push(w+'x'+h+' '+msg)
      const fixed = JSON.stringify(ids.map(shape))
      const image = JSON.stringify(['image','frame'].map(shape))
      const bodyHeight = box('body').height
      let arc
      const measure = () => {
        const exposure = document.querySelector('[data-tab=pairs]').ariaSelected === 'true'
        for (const id of ['controls','adjust','result']) {
          if (!!box(id).height !== exposure) check(id+' 표시 규칙')
        }
        if (!exposure && (box('view').height || document.getElementById('status').textContent)) check('촬영 화면 잔류')
        if (!exposure && box('body').height <= bodyHeight) check('목록 확장 실패')
        if (box('arc').height) {
          arc ??= JSON.stringify(shape('arc'))
          if (JSON.stringify(shape('arc'))!==arc) check('수동 다이얼 이동')
        }
        if (JSON.stringify(ids.map(shape))!==fixed) check('공통 영역 이동')
        if (box('image').height && JSON.stringify(['image','frame'].map(shape))!==image) check('영상 이동')
        if (box('tabs').bottom > box('stage').bottom || box('body').bottom > box('tabs').top) check('탭 가림')
        if (exposure && box('view').height<84) check('입력 창 부족')
        if (box('body').height<44) check('본문 부족')
        for (const b of document.querySelectorAll('#meter button:not(:disabled),#meter input')) {
          const r=b.getBoundingClientRect()
          if (r.width && (r.width<44 || r.height<44 || b.scrollWidth>b.clientWidth+1 || r.right>box('stage').right)) check('터치 또는 잘림 '+(b.id||b.textContent))
        }
      }
      for (const s of ['[data-tab=settings]','[data-tab=log]','[data-tab=pairs]','#m','[data-tab=settings]','[data-tab=log]','[data-tab=pairs]','#c','#error','#retry']) {
        click(s)
        measure()
        await frame()
        measure()
      }
      await frame()
      measure()
    }
    // Test the whole range, including both sides of each column change.
    for(const w of [300,320,344,375,390,402,411,455,474,475,476,477,512,556,570,580,599,600,601,656,740,844]){
      let previous=[0,0]
      for(const h of [320,360,390,410,440,460,470,480,500,520,560,568,600,650,680,716,778,812,874,928]){
        size(w,h)
        const heights=['view','body'].map(id=>box(id).height)
        if(heights.some((v,i)=>v<previous[i]-1)||box('body').height<44||box('tabs').bottom>box('stage').bottom+1) problems.push(w+'x'+h+' 확장 방향')
        const frame=box('frame'),lens=box('lens')
        if(frame.bottom>lens.top&&frame.right>lens.left&&frame.top<lens.bottom&&frame.left<lens.right) problems.push(w+'x'+h+' 가이드 침범')
        previous=heights
      }
    }
    size(656,728)
    click('#hand')
    if(box('view').left<box('tabs').right||box('pattern').left<box('read').right) problems.push('왼손 배치')
    click('#hand')
    size(390,716)
    return [...new Set(problems)]
  })
  const click = s => page.locator(s).click({timeout:2000})
  const value = s => page.locator(s).innerText()
  for (const mode of ['#m','#c']) {
    await click(mode)
    await page.locator('#shade').waitFor({state:'hidden'})
    for (const tab of ['settings','pairs','log']) {
      await click('[data-tab='+tab+']')
      if (tab === 'log') {
        assert.equal(await page.locator('#iso').isVisible(), false)
        await click('[data-tab=pairs]')
        continue
      }
      await click('#iso')
      assert.equal(await value('#title'),'필름 감도')
      await page.selectOption('[name=ei]','200')
      await click('[value=apply]')
      await page.waitForFunction(()=>document.getElementById('iso').textContent.includes('EI 200'))
      await click('#iso')
      await page.selectOption('[name=ei]','0')
      await click('[value=apply]')
      await page.waitForFunction(()=>document.getElementById('iso').textContent.includes('ISO 100'))
      await click('[data-tab=pairs]')
      await click('#ss')
      assert.equal(await page.locator('#ss').getAttribute('aria-pressed'),'true')
      assert(await page.locator('#pairs').isVisible())
    }
    const count = () => page.evaluate(()=>log.length)
    const n = await count()
    if (mode==='#m') {
      const aperture = await value('#ap span')
      await click('#plus')
      assert.notEqual(await value('#ap span'),aperture,'one third stop changes the unlocked value')
    } else {
      await click('#read')
    }
    await click('[data-tab=log]')
    assert.equal(await count(),n+1,'one new entry after input')
    await click('#log button:first-child')
    assert.equal(await value('#status'),'기록 닫기')
    await click('#iso')
    await page.selectOption('[name=film]','400')
    await click('[value=apply]')
    await page.waitForFunction(()=>document.getElementById('iso').textContent.includes('400'))
    await click('#status')
    assert.match(await value('#iso'),/ISO 100/)
    assert.equal(await count(),n+1)
    await click('#ap')
  }
  await page.evaluate(()=>size(402,568))
  const r=await page.locator('#scale').boundingBox()
  await page.mouse.click(r.x+r.width/2+44,r.y+20)
  assert.equal(await page.locator('#scale input').inputValue(),'1')
  await click('#point')
  assert.equal(await value('#adjustName'),'존')
  const before = await page.evaluate(()=>log.length)
  const read=await page.locator('#read').boundingBox()
  await page.mouse.move(read.x+read.width/2,read.y+read.height/2)
  await page.mouse.down()
  await page.locator('#annotation').getByText('임시 측광').waitFor({timeout:2000})
  await page.mouse.up()
  assert.equal(await page.evaluate(()=>log.length),before)
  await click('#read')
  await click('#orient')
  await click('#image')
  assert(await page.locator('#probe').isVisible())
  assert.equal(await page.evaluate(()=>log.length),before+1)
  await click('#avg')
  assert.equal(await page.locator('#scale input').inputValue(),'1')
  await click('#error')
  assert.equal(await value('#ss span'),'—')
  await click('#retry')
  await page.locator('#shade').waitFor({state:'hidden'})
  assert.notEqual(await value('#ss span'),'—')
  await click('[data-tab=settings]')
  await page.evaluate(()=>size(402,400))
  const anchors=()=>page.locator('#view,#result,#tabs').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()))
  const beforeScroll=await anchors()
  assert(await page.locator('#settings').evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop>0}))
  assert.deepEqual(await anchors(),beforeScroll)
  await click('#m')
  assert(await page.locator('#settings').isVisible())
  assert.deepEqual(await anchors(),beforeScroll)
  await click('#c')
  await click('[data-tab=log]')
  await page.locator('#shade').waitFor({state:'hidden'})
  assert(await page.locator('#log').isVisible())
  assert.deepEqual(await anchors(),beforeScroll)
  for(const source of ['#m','#c']){
    await click('[data-tab=pairs]')
    await click(source)
    await page.locator('#shade').waitFor({state:'hidden'})
    await click('[data-tab=pairs]')
    if(source==='#c')await click('#point')
    const target=source==='#m'?'#arc':'#image'
    const box=await page.locator(target).boundingBox()
    const before=await page.evaluate(()=>[log.length,manual,ec,zone,held])
    for(const id of ['settings','log']){
      await click('[data-tab='+id+']')
      assert.equal(await page.locator(target).boundingBox(),null)
      assert.equal(await page.locator('#manual').evaluate(el=>el.tabIndex),-1)
      assert.deepEqual(await page.evaluate(()=>[log.length,manual,ec,zone,held]),before)
      assert(await page.locator('#'+id).evaluate(el=>{
        el.scrollTop=el.scrollHeight
        return el.lastElementChild.getBoundingClientRect().bottom <= document.getElementById('tabs').getBoundingClientRect().top
      }))
    }
    await click('[data-tab=pairs]')
    assert.deepEqual(await page.locator(target).boundingBox(),box)
    assert.equal(await value('#adjustName'),source==='#c'?'존':'보정')
    assert.deepEqual(await page.evaluate(()=>[log.length,manual,ec,zone,held]),before)
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(issues,[])
})
