import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createOcrReader } from '../desktop/ocr.mjs'

test('reuse only the latest identical frame in the same language until expiry or memory reset', async () => {
  const signal = new AbortController().signal
  let calls = 0
  const reader = createOcrReader(async () => [{ x: ++calls }], 1000)
  const scan = async (text, lang) => (await reader.scan(text, signal, lang))[0].x
  assert.equal(await scan('frame'), 1)
  assert.equal(await scan('frame'), 1)
  assert.equal(await scan('Frame'), 2)
  assert.equal(await scan('frame'), 3)
  assert.equal(await scan('frame', 'eng+chi_sim'), 4)
  reader.clear()
  assert.equal(await scan('frame', 'eng+chi_sim'), 5)
  const short = createOcrReader(async () => ++calls, 3)
  assert.equal(await short.scan('same', signal), 6)
  await delay(10)
  assert.equal(await short.scan('same', signal), 7)
})
test('aborted, failed and stale OCR reads never seed another task', async () => {
  const gate = Promise.withResolvers()
  const c = new AbortController()
  const valid = new AbortController().signal
  let runs = 0
  const reader = createOcrReader(async () => {
    runs++
    if (runs === 1) return gate.promise
    if (runs === 2) throw Error('bad read')
    return runs
  })
  const stale = reader.scan('a', valid)
  reader.clear()
  await assert.rejects(reader.scan('a', valid), /bad read/)
  assert.equal(await reader.scan('a', valid), 3)
  gate.resolve(1)
  await stale
  assert.equal(await reader.scan('a', valid), 3)
  c.abort()
  await assert.rejects(reader.scan('a', c.signal), { name: 'AbortError' })
})
