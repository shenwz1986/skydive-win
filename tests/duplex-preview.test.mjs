import test from 'node:test'
import assert from 'node:assert/strict'
import { DuplexPreview } from '../desktop/duplex-preview.mjs'

const save = { text: 'Save note', x: 420, y: 355, width: 65, height: 25 }
const send = { ...save, text: '发送', x: 610 }
const labels = [save, send]

function setup(t, scan = async () => labels) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const state = { focus: 0, signals: [], marks: [], clears: 0 }
  const preview = new DuplexPreview({
    scan(signal) {
      state.signals.push(signal)
      return scan(signal)
    },
    mark: (a) => state.marks.push(a),
    clear: () => state.clears++,
    focus: () => state.focus,
  })
  async function tick(ms = 100) {
    t.mock.timers.tick(ms)
    await new Promise(setImmediate)
  }
  return { preview, state, tick }
}

test('coalesces partials and emits only a short-lived blue ring, including for click intents', async (t) => {
  const { preview, state, tick } = setup(t)
  preview.partial('click Save')
  await tick(55)
  preview.partial('please click on "SAVE note".')
  await tick(55)
  assert.equal(state.signals.length, 0)
  await tick()
  assert.deepEqual(state.marks, [
    {
      name: 'mark',
      x: 420,
      y: 355,
      width: 89,
      height: 51,
      shape: 'circle',
      label: 'Save note',
      color: 'blue',
      preview: true,
    },
  ])
  preview.partial('circle Save note')
  await tick()
  assert.equal(state.signals.length, 1)
  await tick(1200)
  assert.equal(state.clears, 1)
  preview.partial('请帮我标注「发送」！')
  await tick()
  assert.equal(state.marks[1].x, send.x)
  preview.partial('不要点击发送')
  assert.equal(state.clears, 2)
  preview.cancel()
  assert.equal(state.clears, 2)
})

test('failed mark preview does not trigger spurious clear or leak focus interval', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  let clears = 0
  let focusCalls = 0
  const preview = new DuplexPreview({
    scan: async () => labels,
    mark: () => {
      throw Error('overlay unavailable')
    },
    clear: () => clears++,
    focus: () => {
      focusCalls++
      return 1
    },
  })
  preview.partial('click Save note')
  t.mock.timers.tick(100)
  await new Promise(setImmediate)
  const before = focusCalls
  t.mock.timers.tick(500)
  assert.equal(focusCalls, before)
  preview.cancel()
  assert.equal(clears, 0)
})

test('withdrawals, conditions, input, coordinates and multiple targets never trigger OCR', async (t) => {
  const { preview, state, tick } = setup(t)
  for (const text of [
    '取消',
    '发送',
    '点击',
    'click the',
    'click "Save',
    'click 100 200',
    '圈出这里',
    '点击发送或保存',
    '点击发送和保存',
    '点击发送然后退出',
    '标注发送，别点击',
    '点击发送 不要了',
    '输入发送',
    '点击输入密码',
    'click Save note if possible',
    'click Save note or Send',
    'click Save note and type hello',
    'mark Save note then',
    'click Save note?',
    'type "click Save note"',
    'do not click Save note',
  ]) {
    preview.partial(text)
    await tick()
    assert.equal(state.signals.length, 0, text)
  }
})

test('does not guess between duplicates, partial matches, failed scans or invalid coordinates', async (t) => {
  const results = [
    [save, { ...save, text: 'SAVE  NOTE' }],
    [{ ...save, text: 'Save note now' }],
    [{ ...save, y: 1001 }],
    null,
    labels,
  ]
  const { preview, state, tick } = setup(t, async () => {
    const result = results.shift()
    if (!result) throw Error('OCR unavailable')
    return result
  })
  for (let i = 0; i < 4; i++) {
    preview.partial('mark Save note')
    await tick()
    preview.cancel()
    assert.equal(state.marks.length, 0)
  }
  preview.partial('click Save note')
  await tick()
  assert.equal(state.marks.length, 1)
  preview.cancel()
  assert.equal(state.clears, 1)
})

test('revisions keep only the latest target while an aborted scan is still running', async (t) => {
  const old = Promise.withResolvers()
  let first = true
  const { preview, state, tick } = setup(t, () => {
    if (!first) return labels
    first = false
    return old.promise
  })
  preview.partial('点击发送')
  await tick()
  preview.partial('点击导出')
  assert.ok(state.signals[0].aborted)
  await tick()
  preview.partial('mark Save note')
  await tick()
  assert.equal(state.signals.length, 1)
  old.resolve(labels)
  await tick(0)
  assert.equal(state.signals.length, 2)
  assert.deepEqual(
    state.marks.map((a) => a.x),
    [save.x],
  )
  preview.partial('圈出发送')
  assert.equal(state.clears, 1)
  preview.cancel()
  await tick()
  assert.equal(state.signals.length, 2)
})

test('discard a scan after cancellation, expiry or a foreground change even if OCR ignores abort', async (t) => {
  const scans = []
  const { preview, state, tick } = setup(t, () => {
    const job = Promise.withResolvers()
    scans.push(job)
    return job.promise
  })
  state.focus = null
  preview.partial('点击发送')
  await tick()
  state.focus = 1
  preview.partial('点击发送')
  state.focus = 2
  await tick()
  assert.equal(scans.length, 0)
  for (const action of ['cancel', 'expire', 'switch', 'switch back']) {
    preview.partial('点击发送')
    await tick()
    if (action === 'cancel') preview.cancel()
    if (action === 'expire') await tick(1200)
    if (action === 'switch back') {
      state.focus = 'third'
      await tick(150)
      state.focus = 'other'
    }
    if (action === 'switch') state.focus = 'other'
    else assert.ok(state.signals.at(-1).aborted)
    scans.shift().resolve(labels)
    await tick(0)
    assert.equal(state.marks.length, 0)
  }
  preview.partial('点击发送')
  await tick()
  scans.shift().resolve(labels)
  await tick(0)
  assert.equal(state.marks.length, 1)
  state.focus = null
  await tick(150)
  assert.equal(state.clears, 1)
})
