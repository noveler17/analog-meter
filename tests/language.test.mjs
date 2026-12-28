import test from 'node:test'
import assert from 'node:assert/strict'
import { displayEntry, logEntry } from '../src/i18n/log.ts'
import { languages, readPreference, savePreference, resolveLanguage } from '../src/i18n/language.ts'

test('system follows supported locales in preference order and defaults to English', () => {
  for (const [locales, expected] of [
    [['KO-kr'], 'ko'], [['fr', 'ja-JP', 'ko'], 'ja'], [['en-GB', 'ja'], 'en'],
    [['de-DE'], 'en'], [[], 'en'],
  ]) assert.equal(resolveLanguage('system', locales), expected)
  assert.equal(resolveLanguage('ja', ['ko']), 'ja')
})

test('language preference restores independently and ignores invalid data', () => {
  const map = new Map()
  const storage = { getItem: key => map.get(key), setItem: (key, value) => map.set(key, value) }
  assert.equal(readPreference(storage), 'system')
  for (const language of ['en', 'ko', 'ja', 'system']) {
    savePreference(storage, language)
    assert.equal(readPreference(storage), language)
  }
  assert.equal(readPreference({ getItem: () => 'constructor' }), 'system')
})

test('every language supplies the full catalog and usable dynamic labels', () => {
  const english = languages.en.messages
  for (const { messages } of Object.values(languages)) {
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(english).sort())
    for (const [key, value] of Object.entries(messages)) {
      assert.equal(typeof value, typeof english[key], key)
      if (typeof value === 'string') assert(value.trim().length > 0, key)
    }
    assert(messages.applySpeed('ISO 400').includes('400'))
    assert(messages.selectZone('VII').includes('VII'))
    assert(messages.replaceConfirm('旅 2026').includes('旅 2026'))
  }
})

test('readings retain their storage format while legacy and current labels follow the active language', () => {
  const row = logEntry({
    id: 1, iso: 400, nd: 0, area: { zone: 3 }, stops: -0.5, ev: null, source: 'relative', pair: null,
  })
  assert.equal(row.value, '-0.5 stops vs 18%, ISO 400')
  assert.equal(row.detail, 'Spot → Zone III, Relative only')
  assert.equal(displayEntry(languages.en.messages, 'ND 12, f/8'), 'ND 12 EV, f/8')
  assert.equal(displayEntry(languages.en.messages, 'ND 12 EV, f/8'), 'ND 12 EV, f/8')
  assert.equal(displayEntry(languages.ko.messages, row.detail), '스팟 → 존 III, 상대 밝기만 기록')
  assert.equal(displayEntry(languages.ja.messages, row.value), '-0.5 段（18%基準）, ISO 400')
  assert.equal(displayEntry(languages.ko.messages, 'Camera estimate \u00b7 Out of range'), '카메라 추정값, 범위 밖')
})
