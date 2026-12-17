// Fixed public fixture. No desktop capture, model call, microphone or native input.
import { readFileSync } from 'node:fs'
import { createOcrReader, recognize } from '../desktop/ocr.mjs'
import assert from 'node:assert/strict'

const picture =
  'data:image/jpeg;base64,' + readFileSync(new URL('../tests/note.jpg', import.meta.url)).toString('base64')
const reader = createOcrReader()
const ms = () => performance.now()
const signal = new AbortController().signal
const first = await recognize(picture, signal)
assert(first.some((b) => /save note/i.test(b.text)))
const series = { baseline: [], fresh: [], repeated: [] }
async function measure(name, fn) {
  const start = ms()
  const boxes = await fn(picture, signal)
  series[name].push(Number((ms() - start).toFixed(3)))
  assert.deepEqual(boxes, first)
}
for (let i = 0; i < 12; i++) {
  reader.clear()
  if (i % 2 === 0) await measure('baseline', recognize)
  await measure('fresh', reader.scan)
  await measure('repeated', reader.scan)
  if (i % 2 !== 0) await measure('baseline', recognize)
}
const summary = {}
for (const [key, run] of Object.entries(series)) {
  const values = [...run].sort((a, b) => a - b)
  summary[key] = { p50: values[5], p95: values[11] }
}
console.log(JSON.stringify({ trials: 12, fixture: 'tests/note.jpg', milliseconds: summary, series }, null, 2))
