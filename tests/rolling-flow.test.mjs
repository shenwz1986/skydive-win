import test from 'node:test'
import assert from 'node:assert/strict'
import { VoiceFlow } from '../desktop/voice-flow.mjs'
import { Session, defaults } from '../src/session.mjs'

const click = () => ({ name: 'click', x: 210, y: 420 })
const two = 'Click on Appearance then click on Performance'
const three = two + ' then click on System'

async function first(t, prepareNext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const tick = (ms = 140) => t.mock.timers.tick(ms)
  const input = new AbortController()
  const calls = [],
    primes = []
  let owner = 1
  const flow = new VoiceFlow({
    config: { desktop: true, continuous: true, modelSlot: 'deepseek' },
    start() {},
    stop() {},
    stage() {},
    focus: () => owner,
    prime(after) {
      primes.push(after)
    },
    prepare(unit, signal, after) {
      calls.push({ unit, signal, after })
      if (after != null && prepareNext) return prepareNext()
      return { hash: 'frame' + calls.length, proposal: Promise.resolve({ actions: [click()] }) }
    },
  })
  flow.update(two)
  tick()
  await flow.wait(input.signal)
  assert.ok(flow.claim(flow.units[0], 'frame1'))
  flow.issue(flow.units[0], [click()])
  return { flow, calls, input, tick, primes, move: () => owner++ }
}

test('rolls through four clicks, overlapping read-only requests with speech but never with an unverified click', async (t) => {
  const {
    flow,
    calls,
    tick,
    input: { signal },
    primes,
  } = await first(t)
  flow.update(two + ' then')
  assert.equal(calls.length, 1)
  flow.acknowledge(click())
  assert.equal(calls.length, 1)
  flow.observed(50, signal)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].after, 50)
  assert.equal(calls[1].unit.label, 'Performance')
  flow.update(two + ' then cli')
  assert.throws(() => flow.issue(calls[1].unit, [click()]))
  flow.update(three)
  tick(139)
  assert.equal(flow.ready, 1)
  tick(1)
  await flow.wait(signal)
  const found = flow.claim(flow.units[1], 'frame2')
  assert.ok(found)
  assert.equal(flow.claim(flow.units[1], 'frame2'), undefined)
  const [review] = await flow.issueWhenReady(flow.units[1], (await found.proposal).actions, signal)
  assert.match(review.review, /Performance/)
  flow.acknowledge(review)
  flow.observed(100, signal)
  assert.deepEqual(primes, [100])
  assert.equal(calls.length, 2)
  flow.update(three + ' then')
  flow.update(three + ' then c')
  flow.update(three + ' then click Help')
  assert.equal(calls.length, 3)
  tick()
  await flow.wait(signal)
  assert.ok(flow.claim(flow.units[2], 'frame3'))
  flow.issue(flow.units[2], [click()])
  flow.acknowledge(click())
  flow.observed(150, signal)
  assert.equal(flow.ready, 3)
  flow.finish(three + ' then click Help')
  assert.equal(flow.ready, 4)
  assert.equal(calls.length, 3)
  flow.cancel()
})

for (const mode of ['focus', 'pixels', 'withdraw', 'revision', 'cancel', 'abort', 'late result']) {
  test('invalidates rolling lookup on ' + mode, async (t) => {
    const late = Promise.withResolvers()
    const { flow, calls, input, move } = await first(t, mode === 'late result' ? () => late.promise : null)
    flow.acknowledge(click())
    flow.observed(50, input.signal)
    flow.update(two + ' then')
    const { unit, signal } = calls[1]
    if (mode === 'focus') move()
    if (mode === 'pixels') assert.equal(flow.claim(unit, 'other'), undefined)
    if (mode === 'withdraw') flow.update(two + ' then stop')
    if (mode === 'revision') flow.update('Click on Appearance then click Help then')
    if (mode === 'cancel') flow.cancel()
    if (mode === 'abort') input.abort()
    if (mode === 'late result') {
      flow.update(two + ' actually')
      late.resolve({ hash: 'frame2' })
      await late.promise
    }
    assert.equal(flow.claim(unit, 'frame2'), undefined)
    assert.equal(signal.aborted, true)
    assert.equal(calls.length, 2)
    flow.cancel()
  })
}

test('a final speech verdict racing an in-flight proposal waits and checks the final unit', async (t) => {
  const {
    flow,
    input: { signal },
    tick,
  } = await first(t)
  flow.acknowledge(click())
  flow.observed(1, signal)
  flow.update(three)
  tick()
  await flow.wait(signal)
  const unit = flow.units[1]
  assert.ok(flow.claim(unit, 'frame2'))
  flow.freeze()
  flow.hold = true
  const issuing = flow.issueWhenReady(unit, [click()], signal)
  assert.equal(flow.issued, null)
  flow.finish(three)
  assert.match((await issuing)[0].review, /Performance/)
  flow.cancel()
})

for (const mode of ['during check', 'during travel']) {
  test('a speech hold released ' + mode + ' cannot reuse a stale preflight', async () => {
    let checks = 0,
      dispatched = 0
    const session = new Session(
      {
        focusToken: () => 1,
        plan(task) {
          task.observe({ hash: task.rounds })
          task.setReviewer(() => {})
          return task.history.length ? [{ name: 'done', text: 'ok' }] : [click()]
        },
        assessAction: (a) => a,
        revalidatePlan() {
          checks++
          if (mode === 'during check' && checks === 1) session.holdVoiceInput()()
          return true
        },
        perform(a, cfg, signal, check) {
          if (mode === 'during travel') session.holdVoiceInput()()
          check()
          dispatched++
        },
        recordAction() {},
      },
      (state) => {
        if (state.phase === 'review') queueMicrotask(() => session.review(state.id, true))
      },
    )
    session.config = {
      ...defaults,
      desktop: true,
      brain: 'dual',
      mode: 'vision',
      quick: false,
      fastDecision: true,
    }
    await session.submit('Find a tab')
    assert.equal(checks, mode === 'during check' ? 2 : 1)
    assert.equal(dispatched, mode === 'during check' ? 1 : 0)
    assert.equal(session.state.phase, mode === 'during check' ? 'done' : 'error')
  })
}

test('an aborted post-click observation cannot start a later read', async (t) => {
  const { flow, calls, input } = await first(t)
  flow.acknowledge(click())
  flow.observed(50, input.signal)
  input.abort()
  flow.update(two + ' then')
  assert.equal(calls.length, 1)
  flow.cancel()
})

test('a partial after a focus change retires an already prepared clause immediately', async (t) => {
  const { flow, calls, input, move } = await first(t)
  flow.acknowledge(click())
  flow.observed(50, input.signal)
  flow.update(two + ' then')
  assert.equal(calls[1].signal.aborted, false)
  move()
  flow.update(three)
  assert.equal(calls[1].signal.aborted, true)
  assert.equal(flow.lookup, null)
  flow.cancel()
})

test('a late classification cannot issue a prepared clause after a focus change', async (t) => {
  const { flow, input, tick, move } = await first(t)
  flow.acknowledge(click())
  flow.observed(50, input.signal)
  flow.update(three)
  tick()
  await flow.wait(input.signal)
  const unit = flow.units[1]
  assert.ok(flow.claim(unit, 'frame2'))
  flow.freeze()
  flow.hold = true
  const issuing = flow.issueWhenReady(unit, [click()], input.signal)
  move()
  flow.finish(three)
  await assert.rejects(issuing, /指令已更改/)
  assert.equal(flow.issued, null)
  flow.cancel()
})
