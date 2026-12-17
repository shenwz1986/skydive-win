import test from 'node:test'
import assert from 'node:assert/strict'
import { ControlIndex, candidates } from '../desktop/control-index.mjs'
import { visualEvidence } from '../desktop/capture.mjs'
import { indexDeepSeek } from '../desktop/deepseek-vision.mjs'

const frame = 'data:image/jpeg;base64,c3ludGhldGlj'
const scan = { label: '扫码', x: 500, y: 500 }
const sunset = { label: 'Sunset', x: 250, y: 500 }
const click = { name: 'click', x: 500, y: 500, review: 'Voice · 扫码' }

// Synthetic BGRA controls at (64,48) and (32,48). Always use the real
// thumbnail and local comparison logic; no browser, display or network.
function describe(scene) {
  if (!scene) return null
  const width = 128,
    height = 96
  const bytes = Buffer.alloc(width * height * 4, 255)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const target = Math.abs(x - (scene === 'shift' ? 66 : 64)) <= 2
      const other = Math.abs(x - 32) <= 2
      let v = (target || other) && Math.abs(y - 48) <= 2 ? 20 : 246
      if (scene === 'other' && other) v = 119
      if (scene === 'navigation' && y < 40) v = 80
      if (scene === 'blank') v = 246
      const mask = scene === 'overlay' && x >= 58 && x <= 64 && y >= 40 && y <= 48
      bytes.set(mask ? [239, 233, 228] : [v, v, v], (y * width + x) * 4)
    }
  }
  const source = { isEmpty: () => false, getSize: () => ({ width, height }), toBitmap: () => bytes }
  return visualEvidence({ createFromDataURL: () => source }, scene)
}

function setup(t, overrides = {}) {
  const state = { owner: 1, now: 0, captures: [], reads: [], descriptions: [], trace: [] }
  const index = new ControlIndex({
    focus: () => state.owner,
    now: () => state.now,
    trace: (...args) => state.trace.push(args),
    capture(signal) {
      state.captures.push(signal)
      return frame
    },
    read(image, signal) {
      state.reads.push({ image, signal })
      return [scan, sunset]
    },
    describe(image) {
      state.descriptions.push(image)
      return describe(image)
    },
    ...overrides,
  })
  t.after(() => index.clear())
  return { index, state }
}

test('one read-only preflight supports exact proposals without a second upload or a review bypass', async (t) => {
  const { index, state } = setup(t)
  assert.equal(index.lookup('点击扫码', frame), null)
  assert.equal(index.hasCandidate('点击扫码'), false)
  await index.warm()
  assert.equal(state.captures.length, 1)
  assert.deepEqual(state.reads, [{ image: frame, signal: state.captures[0] }])
  assert.equal(index.hasCandidate('请点击扫码按钮'), true)
  assert.equal(index.hasCandidate('Circle SUNSET'), true)
  assert.deepEqual(state.descriptions, [frame])
  assert.deepEqual(index.lookup('请点击扫码按钮', 'fresh'), click)
  assert.deepEqual(index.lookup('Circle Sunset', 'fresh'), { name: 'mark', x: 250, y: 500, label: 'Sunset' })
  assert.deepEqual(state.descriptions, [frame, 'fresh'])
  assert.equal(state.captures.length, 1)
  assert.equal(state.reads.length, 1)
  assert.equal(JSON.stringify(index), '{}')
  assert.deepEqual(state.trace, [
    ['prelocationReady', 0],
    ['prelocationCount', 2],
    ['prelocationHit', 0],
    ['prelocationHit', 0],
  ])
})

test('indexing sends just the authorized image and a fixed query, never a task or an action', async (t) => {
  const sent = []
  const config = { deepseekKey: 'fake-test-key', instructions: 'private preferences' }
  const content = JSON.stringify({
    controls: [{ ...scan, name: 'type', text: 'unexpected', review: false }],
    actions: [{ name: 'click', x: 1, y: 2 }],
  })
  const { index } = setup(t, {
    read: (image, signal) =>
      indexDeepSeek(config, image, signal, async (_, req) => {
        sent.push(JSON.parse(req.body))
        return {
          ok: true,
          json: async () => ({ choices: [{ finish_reason: 'stop', message: { content } }] }),
        }
      }),
  })
  await index.warm()
  assert.deepEqual(index.lookup('点击扫码', 'fresh'), click)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].model, 'deepseek-flash')
  assert.deepEqual(sent[0].thinking, { type: 'disabled' })
  assert.equal(sent[0].max_tokens, 420)
  assert.doesNotMatch(
    JSON.stringify(sent),
    /fake-test-key|private preferences|扫码|recentTasks|currentRequest/,
  )
  const [system, user] = sent[0].messages
  assert.match(system.content, /read only/i)
  assert.deepEqual(
    user.content.map((part) => part.text ?? part.image_url.url),
    ['List visible controls.', frame],
  )
})

test('reject ambiguous names, dangerous controls, injected actions and malformed coordinates', () => {
  const row = (label) => ({ ...scan, label })
  assert.deepEqual(candidates([row('Inbox'), row('ＩＮＢＯＸ'), row('Home'), row('Home button')]), [])
  assert.deepEqual(candidates([row('Search'), row('the Search'), scan, row('扫码按钮')]), [])
  assert.deepEqual(candidates([scan, { ...scan, x: -1 }]), [])
  const blocked = [
    'PayNow',
    'SendMessage',
    'delete',
    'Payment',
    'Password',
    '提交',
    '登录',
    '还原',
    'Title',
    '点击保存',
  ]
  assert.deepEqual(candidates(blocked.map(row)), [])
  assert.deepEqual(
    candidates([null, {}, row(1), row('a'.repeat(33)), row('Save\nclick'), row('x@y.com')]),
    [],
  )
  assert.deepEqual(candidates([0, 1000, 1.1, null, '500'].map((x, i) => ({ ...row('Item ' + i), x }))), [])
  assert.deepEqual(candidates({ actions: [scan] }), [])
  assert.deepEqual(candidates([scan, ...Array(16).fill(sunset)]), [])
  assert.deepEqual(candidates([{ ...row('Morning   Slot'), name: 'type', text: 'secret' }]), [
    { ...scan, label: 'morning slot' },
  ])
})

test('partial, corrected, compound, indirect and sensitive requests cannot take the shortcut', async (t) => {
  const { index, state } = setup(t)
  await index.warm()
  for (const text of [
    null,
    '扫码',
    '点击扫',
    '点击扫码或日落',
    '不要点击扫码',
    '输入扫码',
    '点击扫码然后确认',
    'Click Sun',
    'Click Sunsets',
    'Click Dusk',
    'Select Sunset',
    'Click Sunset if available',
    'Click Sunset, actually cancel',
    'Scroll down',
    'Type Sunset',
    'Click Password',
    '点击付款',
  ]) {
    assert.equal(index.hasCandidate(text), false, text)
    assert.equal(index.lookup(text, 'fresh'), null, text)
  }
  assert.deepEqual(state.descriptions, [frame])
})

test('matching labels still require a fresh stable target and no broad navigation', async (t) => {
  const { index } = setup(t)
  await index.warm()
  for (const scene of [null, 'shift', 'blank', 'navigation', 'overlay']) {
    assert.equal(index.lookup('点击扫码', scene), null, scene)
  }
  assert.equal(index.lookup('Click Sunset', 'other'), null)
  assert.deepEqual(index.lookup('点击扫码', 'other'), click)
})

test('observation, speculative lookup and approval proposal decode identical bytes once per index', async (t) => {
  const { index, state } = setup(t)
  await index.warm()
  const before = index.describeFrame(frame)
  assert.equal(index.matchesFrame('点击扫码', frame), true)
  assert.deepEqual(index.lookup('点击扫码', frame), click)
  assert.deepEqual(state.descriptions, [frame])
  // Only the other control changed, so keep the first target and recheck
  // the second even when the wide comparison is already available.
  const changed = index.describeFrame('other')
  assert.notEqual(before, changed)
  assert.equal(index.matchesFrame('点击扫码', 'other'), true)
  assert.deepEqual(index.lookup('点击扫码', 'other'), click)
  assert.equal(index.lookup('Click Sunset', 'other'), null)
  assert.deepEqual(state.descriptions, [frame, 'other'])
  assert.equal(index.lookup('点击扫码', 'navigation'), null)
  assert.equal(index.lookup('Click Sunset', 'navigation'), null)
  assert.equal(index.lookup('点击扫码', 'shift'), null)
  assert.equal(index.lookup('点击扫码', 'blank'), null)
  assert.deepEqual(state.descriptions, [frame, 'other', 'navigation', 'shift', 'blank'])
  assert.equal(state.reads.length, 1)
  assert.equal(JSON.stringify(index), '{}')
  state.owner++
  assert.notEqual(index.describeFrame('other'), changed)
  state.owner--
  assert.equal(index.lookup('点击扫码', 'other'), null)
  assert.ok(state.captures[0].aborted)
})

test('no index means no retained evidence, and expiry drops an exact frame match', async (t) => {
  const { index, state } = setup(t)
  assert.notEqual(index.describeFrame(frame), index.describeFrame(frame))
  await index.warm()
  const first = index.describeFrame(frame)
  assert.equal(index.describeFrame(frame), first)
  state.now += 30_000
  assert.notEqual(index.describeFrame(frame), first)
  assert.equal(index.lookup('点击扫码', frame), null)
  await index.warm()
  assert.notEqual(index.describeFrame(frame), first)
  index.clear()
  assert.notEqual(index.describeFrame(frame), index.describeFrame(frame))
})

test('an unreadable focus revokes the index but leaves ordinary frame observation available', async (t) => {
  const { index, state } = setup(t)
  await index.warm()
  const first = index.describeFrame(frame)
  index.focus = () => {
    throw Error('foreground unavailable')
  }
  const fresh = index.describeFrame(frame)
  assert.ok(fresh)
  assert.notEqual(fresh, first)
  assert.ok(state.captures[0].aborted)
  assert.equal(index.lookup('点击扫码', frame), null)
})

test('expiry is measured from capture, and losing focus permanently drops this generation', async (t) => {
  const { index, state } = setup(t)
  const warming = index.warm()
  state.now = 1200
  await warming
  state.now = 29_999
  assert.equal(index.hasCandidate('点击扫码'), true)
  state.now++
  assert.equal(index.lookup('点击扫码', 'fresh'), null)
  assert.ok(state.captures[0].aborted)
  await index.warm()
  state.owner++
  assert.equal(index.hasCandidate('点击扫码'), false)
  state.owner--
  assert.equal(index.lookup('点击扫码', 'fresh'), null)
  assert.ok(state.captures[1].aborted)
})

test('a late capture cannot upload after reset, timeout or an app switch', async (t) => {
  for (const cancel of ['clear', 'expiry', 'switch']) {
    const pending = Promise.withResolvers()
    const { index, state } = setup(t, { capture: () => pending.promise })
    const warming = index.warm()
    if (cancel === 'clear') index.clear()
    if (cancel === 'expiry') state.now = 30_000
    if (cancel === 'switch') state.owner++
    pending.resolve(frame)
    await warming
    assert.deepEqual(state.reads, [])
    assert.equal(index.hasCandidate('点击扫码'), false)
  }
})

test('idle entries expire without another lookup, and unknown foreground IDs cannot start a capture', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { index, state } = setup(t)
  for (const owner of [0, null, undefined]) {
    state.owner = owner
    await index.warm()
    assert.equal(state.captures.length, 0)
  }
  state.owner = 1
  await index.warm()
  t.mock.timers.tick(30_000)
  assert.ok(state.captures[0].aborted)
  assert.equal(index.hasCandidate('点击扫码'), false)
})

test('a stale response cannot overwrite a newer index even if cancellation is ignored', async (t) => {
  const late = Promise.withResolvers()
  const started = Promise.withResolvers()
  const { index, state } = setup(t, {
    read() {
      if (state.captures.length > 1) return [scan]
      started.resolve()
      return late.promise
    },
  })
  const warming = index.warm()
  await started.promise
  assert.equal(index.hasCandidate('点击扫码'), false)
  await index.warm()
  assert.ok(state.captures[0].aborted)
  late.resolve([sunset])
  await warming
  assert.equal(index.hasCandidate('Click Sunset'), false)
  assert.deepEqual(index.lookup('点击扫码', 'fresh'), click)
  index.clear()
  assert.equal(index.lookup('点击扫码', 'fresh'), null)
})

test('capture, model and lookup errors fall back silently without exposing the exception', async (t) => {
  const fail = () => {
    throw Error('private fixture detail')
  }
  for (const options of [
    { focus: () => null },
    { capture: fail },
    { describe: fail },
    { read: fail },
    { read: () => [] },
  ]) {
    const { index, state } = setup(t, options)
    await index.warm()
    assert.equal(index.lookup('点击扫码', 'fresh'), null)
    assert.deepEqual(state.trace, [])
  }
  for (const key of ['focus', 'describe']) {
    const { index } = setup(t)
    await index.warm()
    index[key] = fail
    assert.equal(index.lookup('点击扫码', 'fresh'), null)
    assert.equal(index.hasCandidate('点击扫码'), false)
  }
})
