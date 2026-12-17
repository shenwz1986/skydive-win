import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush, setTimeout as delay } from 'node:timers/promises'
import { Session, defaults } from '../src/session.mjs'

const click = { name: 'click', x: 362, y: 167 }
const done = { name: 'done', text: 'ok' }
const shapes = [
  { name: 'mark', x: 10, y: 22, label: 'Unconfirmed label' },
  { name: 'arrow', x: 12, y: 45, x2: 89, y2: 100, label: 'Second' },
  { name: 'draw', points: [[12, 45], [89, 100]], label: 'Third' },
]
const bounded = { timeout: 3000 }

// Independently drive complete candidate objects, the response terminator,
// the desktop watcher and the human review for each observed frame.
function start({ guide = false, veto = false } = {}) {
  const streams = [], checks = [], reviews = [], performed = [], previews = [], events = []
  let focus = 'original'
  const session = new Session({
    focusToken: () => focus,
    watchPlanning({ invalidate }) {
      streams.at(-1).invalidate = invalidate
      return { check() {}, stop() {} }
    },
    plan(task, signal) {
      task.observe({ hash: task.rounds })
      if (task.history.length) return [done]
      const tail = Promise.withResolvers()
      const stream = { tail }
      streams.push(stream)
      task.watchFrame('frame-' + task.rounds, true)
      task.setReviewer(async (a, active) => {
        checks.push({ x: a.x, signal: active })
        if (veto) throw Error('wrong target')
      })
      return task.streamActions((notify, generation) => {
        Object.assign(stream, { notify, generation })
        return tail.promise
      }, signal)
    },
    previewAnnotation(a) {
      previews.push({ ...a })
      events.push('preview')
    },
    clearPreview() {
      events.push('clear')
    },
    perform(a) {
      performed.push(a)
      events.push('perform')
    },
  }, (state) => {
    if (state.phase === 'review') reviews.push(state.id)
  })
  session.config = {
    ...defaults, mode: 'vision', brain: 'dual', desktop: true, speed: 'fast', quick: false, countdown: false, guide,
  }
  const run = session.submit('Find the requested panel')
  return {
    session, run, streams, checks, reviews, performed, previews, events,
    moveFocus() {
      focus = 'other'
      streams.at(-1).invalidate('focus')
    },
  }
}

for (const mode of ['approved', 'veto', 'truncated', 'takeover']) {
  test('an early review cannot release an unconfirmed streamed click: ' + mode, bounded, async () => {
    const fx = start({ veto: mode === 'veto' })
    const stream = fx.streams[0]
    stream.notify(click, 0)
    await flush()
    assert.equal(fx.checks.length, 1)
    assert.equal(fx.reviews.length, 1)
    fx.session.review(fx.reviews[0], true)
    await flush()
    assert.deepEqual(fx.performed, [])
    if (mode === 'takeover') fx.session.takeOver()
    if (mode === 'truncated') stream.tail.reject(Error('truncated'))
    else stream.tail.resolve([click])
    await fx.run
    assert.equal(fx.checks.length, 1)
    assert.deepEqual(fx.performed, mode === 'approved' ? [click] : [])
    assert.equal(fx.session.state.phase, mode === 'approved' ? 'done' : mode === 'takeover' ? 'paused' : 'error')
    if (mode !== 'approved') assert.ok(fx.checks[0].signal.aborted && stream.generation.aborted)
  })
}

test('only the replacement frame can bind a target check and its approval', bounded, async () => {
  const fx = start()
  const old = fx.streams[0]
  old.notify(click, 0)
  await flush()
  old.invalidate('body')
  await flush()
  assert.ok(old.generation.aborted && fx.checks[0].signal.aborted)
  const next = fx.streams[1]
  const replacement = { ...click, x: 450 }
  next.notify(replacement, 0)
  await flush()
  assert.deepEqual(fx.checks.map(c => c.x), [click.x, replacement.x])
  assert.equal(fx.reviews.length, 2)
  assert.notEqual(fx.reviews[0], fx.reviews[1])
  old.tail.resolve([click])
  next.tail.resolve([replacement])
  fx.session.review(fx.reviews[0], true)
  await flush()
  assert.deepEqual(fx.performed, [])
  assert.equal(fx.session.state.phase, 'review')
  fx.session.review(fx.reviews[1], true)
  await fx.run
  assert.deepEqual(fx.performed, [replacement])
})

test('focus loss before a candidate arrives prevents previews and approval', bounded, async () => {
  const fx = start()
  const stream = fx.streams[0]
  fx.moveFocus()
  await fx.run
  assert.equal(fx.session.state.phase, 'paused')
  assert.ok(stream.generation.aborted)
  assert.throws(() => stream.notify(click, 0))
  stream.tail.resolve([click])
  await flush()
  assert.deepEqual([...fx.previews, ...fx.reviews, ...fx.checks, ...fx.performed], [])
})

for (const mode of ['complete', 'truncated', 'focus']) {
  test('guide previews withhold model labels and commit only a complete stream: ' + mode, bounded, async () => {
    const fx = start({ guide: true })
    const stream = fx.streams[0]
    for (const [i, shape] of shapes.entries()) {
      stream.notify(shape, i)
      // Session may apply a short visual settle delay between shapes.
      for (let n = 0; n < 50 && fx.previews.length <= i; n++) await delay(10)
      assert.equal(fx.previews[i]?.name, shape.name)
      assert.equal(fx.previews[i].preview, true)
      assert.equal(fx.previews[i].label, '')
      assert.deepEqual(fx.performed, [])
    }
    if (mode === 'complete') {
      stream.notify(done, shapes.length)
      await flush()
      assert.deepEqual(fx.performed, [])
      stream.tail.resolve([...shapes, done])
    } else if (mode === 'truncated') stream.tail.reject(Error('truncated'))
    else {
      fx.moveFocus()
      assert.throws(() => stream.notify(done, shapes.length))
      stream.tail.resolve([...shapes, done])
    }
    await fx.run
    assert.equal(fx.previews.length, shapes.length)
    assert.ok(fx.events.includes('clear'))
    if (mode === 'complete') {
      assert.equal(fx.session.state.phase, 'done')
      assert.ok(fx.events.indexOf('clear') < fx.events.indexOf('perform'))
      assert.deepEqual(fx.performed.map(a => [a.name, a.label]), shapes.map(a => [a.name, a.label]))
      assert.ok(fx.performed.every(a => !a.preview))
    } else {
      assert.equal(fx.session.state.phase, mode === 'focus' ? 'paused' : 'error')
      assert.deepEqual(fx.performed, [])
    }
  })
}
