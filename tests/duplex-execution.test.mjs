import assert from 'node:assert/strict'
import test from 'node:test'
import { Control } from '../desktop/control.mjs'
import { ocrTarget } from '../src/actions.mjs'
import { Session } from '../src/session.mjs'

const tick = () => new Promise((resolve) => setImmediate(resolve))
const first = { name: 'click', x: 100, y: 120 }
const second = { name: 'click', x: 410, y: 500 }
const done = { name: 'done', text: 'Completed' }

function setup(frames, batches, extra = {}) {
  const actions = [],
    planned = [],
    stages = []
  let captures = 0
  const session = new Session(
    {
      async plan(task) {
        const frame = await task.observeAfterInput(
          () => frames[captures++],
          (sample) => sample,
        )
        planned.push(frame)
        return batches[task.rounds - 1] ?? [done]
      },
      perform: (a) => actions.push(a),
      timing: (stage) => stages.push(stage),
      ...extra,
    },
    () => {},
  )
  Object.assign(session.config, { mode: 'vision', quick: false, countdown: false })
  return { session, actions, planned, stages, captures: () => captures }
}

test('the first changed sample replaces a fixed post-input delay and stale coordinates', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const target = { name: 'click', x: 810, y: 320 }
  const frames = ['before', 'dialog', 'result']
  const { session, actions, planned, stages } = setup(frames, [
    [first, second],
    [target, done],
  ])
  await session.submit('Open the dialog and apply changes')
  assert.equal(session.state.phase, 'done')
  assert.deepEqual(actions, [first, target])
  assert.deepEqual(planned, frames)
  assert.deepEqual(stages, ['screenFeedback', 'screenFeedback'])
  assert.doesNotMatch(JSON.stringify(session.memory), /before|result":\s*"result/)
})

test('retries stay local and stop at the first changed frame', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { session, captures, planned } = setup(['A', 'A', 'B'], [[first]])
  const pending = session.submit('Pick one')
  await tick()
  assert.equal(captures(), 2)
  assert.deepEqual(planned, ['A'])
  t.mock.timers.tick(50)
  await pending
  assert.deepEqual(planned, ['A', 'B'])
  assert.equal(session.state.phase, 'done')
})

test('unchanged evidence after three samples cannot authorize even a different target', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { session, captures, planned, actions } = setup(Array(4).fill('A'), [[first], [second]])
  const pending = session.submit('Pick two')
  await tick()
  t.mock.timers.tick(50)
  await tick()
  t.mock.timers.tick(150)
  await pending
  assert.equal(captures(), 4)
  assert.deepEqual(planned, ['A', 'A'])
  assert.deepEqual(actions, [first])
  assert.equal(session.state.phase, 'error')
  assert.match(session.state.text, /未观察到/)
})

test('one field edit stays intact and explicit waits replace automatic retry delays', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const edit = [first, { name: 'key', key: 'primary+a' }, { name: 'type', text: 'New' }]
  const { session, captures, actions } = setup(['A', 'A'], [[...edit, { name: 'wait', ms: 100 }, second]])
  const pending = session.submit('Edit a title and wait')
  await tick()
  t.mock.timers.tick(99)
  await tick()
  assert.deepEqual(actions, edit)
  assert.equal(captures(), 1)
  t.mock.timers.tick(1)
  await pending
  assert.equal(captures(), 2)
  assert.match(session.state.text, /未观察到/)
})

test('stop and takeover invalidate pending captures before model inference or further input', async () => {
  for (const cancel of ['stop', 'takeOver']) {
    const hold = Promise.withResolvers()
    const { session, planned, actions } = setup(['A', hold.promise], [[first], [second]])
    const pending = session.submit('Pick two')
    await tick()
    session[cancel]()
    hold.resolve('B')
    await pending
    assert.deepEqual(planned, ['A'])
    assert.deepEqual(actions, [first])
    assert.equal(session.state.phase, cancel === 'stop' ? 'idle' : 'paused')
  }
})

test('a stale approval cannot survive a focus change or takeover before dispatch', async () => {
  for (const cancel of ['focus', 'stop', 'takeOver']) {
    let focus = 1
    const { session, actions } = setup(['A'], [[first]], { focusToken: () => focus })
    session.config.desktop = true
    const pending = session.submit('Pick one')
    await tick()
    assert.equal(session.state.phase, 'review')
    session.review(session.state.id, true)
    if (cancel === 'focus') focus++
    else session[cancel]()
    await pending
    assert.deepEqual(actions, [])
    if (cancel === 'focus') assert.match(session.state.text, /目标窗口/)
  }
})

test('a click opening another window requires a fresh sample bound to the new focus', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let focus = 1
  const hold = Promise.withResolvers()
  const { session, planned, actions } = setup(['A', hold.promise, 'B', 'C'], [[first], [second]], {
    focusToken: () => focus,
  })
  Object.assign(session.config, { desktop: true, fastClicks: true })
  const pending = session.submit('Open a window and choose a tab')
  await tick()
  focus++
  hold.resolve('stale')
  await tick()
  t.mock.timers.tick(50)
  await pending
  assert.deepEqual(planned, ['A', 'B', 'C'])
  assert.deepEqual(actions, [first, second])
  assert.equal(session.state.phase, 'done')
})

test('a takeover triggered synchronously by a preview cannot leave approval pending', async () => {
  const { session, actions } = setup(['A'], [[first]], { preview: () => session.takeOver() })
  session.config.desktop = true
  await session.submit('Choose one')
  assert.equal(session.state.phase, 'paused')
  assert.equal(session.approval, null)
  assert.deepEqual(actions, [])
})

test('a null desktop target is still bound to approval; annotations need no foreground', async () => {
  let focus = null
  const { session, actions } = setup(['A'], [[first]], { focusToken: () => focus })
  session.config.desktop = true
  const pending = session.submit('Pick one')
  await tick()
  assert.equal(session.state.phase, 'review')
  focus = 2
  session.review(session.state.id, true)
  await pending
  assert.match(session.state.text, /目标窗口/)
  assert.deepEqual(actions, [])

  const guide = setup(['A'], [[{ ...first, name: 'mark' }, done]], {
    focusToken: () => assert.fail('guide should not require desktop focus'),
  })
  Object.assign(guide.session.config, { desktop: true, guide: true })
  await guide.session.submit('Circle this')
  assert.equal(guide.session.state.phase, 'done')
  assert.equal(guide.actions[0].name, 'mark')
})

test('clicking into an inactive field replans text on the new window with a fresh approval', async () => {
  let focus = 1
  const text = { name: 'type', text: 'fresh' }
  const { session, planned, actions } = setup(
    ['before', 'focused', 'after'],
    [[first, { name: 'type', text: 'stale' }], [text]],
    {
      focusToken: () => focus,
      perform(a) {
        actions.push(a)
        if (a.name === 'click') focus = 2
      },
    },
  )
  Object.assign(session.config, { desktop: true, fastClicks: true })
  const pending = session.submit('Update a title in the second window')
  await tick()
  assert.equal(session.state.phase, 'review')
  assert.match(session.state.text, /fresh/)
  assert.deepEqual(planned, ['before', 'focused'])
  assert.deepEqual(actions, [first])
  session.review(session.state.id, true)
  await pending
  assert.equal(session.state.phase, 'done')
  assert.deepEqual(actions, [first, text])
})

test('a focus switch during motion, OCR or focus restoration blocks the native event', async () => {
  for (const action of [
    first,
    { ...first, [ocrTarget]: 'Start' },
    { ...first, name: 'scroll', dy: 10 },
    { name: 'type', text: 'title' },
  ]) {
    const display = { id: 1, scaleFactor: 1, bounds: { x: 0, y: 0, width: 1000, height: 1000 } }
    let focus = 1,
      point = { x: 0, y: 0 }
    const events = []
    const driver = {
      sample: () => ({ ...point }),
      foreground: () => focus,
      close() {},
      move(position) {
        point = position
        if (!action[ocrTarget]) focus = 2
      },
      button: () => events.push('button'),
      wheel: () => events.push('wheel'),
      type: () => events.push('type'),
    }
    const control = new Control(
      { screen: { getPrimaryDisplay: () => display } },
      { isFocused: () => false, getBounds: () => ({ x: 1, y: 1, width: 10, height: 10 }) },
      {
        locate() {
          focus = 2
          return action
        },
      },
      () => driver,
    )
    control.restore = async () => {
      focus = 2
    }
    try {
      const { session } = setup(['A', 'B'], [[action]], {
        focusToken: driver.foreground,
        perform: control.perform.bind(control),
      })
      session.publish = (s) => {
        if (s.phase === 'review') session.review(s.id, true)
      }
      Object.assign(session.config, { desktop: true, speed: 'fast' })
      await session.submit('Update the window')
      assert.match(session.state.text, /目标窗口/)
      assert.deepEqual(events, [])
    } finally {
      control.close()
    }
  }
})
