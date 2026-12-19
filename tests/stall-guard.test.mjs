import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRealtimeGuard,
  observeRealtimeTurn,
  realtimeActionsSignature,
  realtimeGuardFeedback,
  realtimeGuardStopError,
  realtimeInputActions,
} from '../src/stall-guard.mjs'

const click = { name: 'click', x: 100, y: 200 }
const click2 = [
  { name: 'click', x: 100, y: 200 },
  { name: 'click', x: 100, y: 100 },
  { name: 'wait', ms: 1200 },
]

function turn(state, hash, actions, extra = {}) {
  return observeRealtimeTurn(state, { hash, actions, ...extra })
}

test('realtime guard allows the first action, gives feedback once, then stops on the same unchanged action', () => {
  const state = createRealtimeGuard()
  assert.equal(turn(state, 'h1', [click]).decision, 'allow')
  assert.equal(turn(state, 'h1', [click]).decision, 'feedback')
  // After the feedback turn, validationFeedback is present on the next plan.
  assert.equal(turn(state, 'h1', [click], { feedbackGiven: true }).decision, 'stop')
})

test('a visible change resets the repeat history and allows the same action again', () => {
  const state = createRealtimeGuard()
  assert.equal(turn(state, 'h1', [click]).decision, 'allow')
  assert.equal(turn(state, 'h2', [click]).decision, 'allow')
  assert.equal(turn(state, 'h2', [click]).decision, 'feedback')
  assert.equal(turn(state, 'h3', [click], { feedbackGiven: true }).decision, 'allow')
})

test('a different action after an unchanged screen is allowed; only exact repeats are guarded', () => {
  const state = createRealtimeGuard()
  assert.equal(turn(state, 'h1', [click]).decision, 'allow')
  assert.equal(turn(state, 'h1', [{ name: 'click', x: 101, y: 200 }]).decision, 'allow')
  // A changed action is now the previous one; its own repeat gets feedback.
  assert.equal(turn(state, 'h1', [{ name: 'click', x: 101, y: 200 }]).decision, 'feedback')
})

test('wait turns neither reset an unchanged previous action nor count as repeats themselves', () => {
  const state = createRealtimeGuard()
  assert.equal(turn(state, 'h1', [click]).decision, 'allow')
  assert.equal(turn(state, 'h1', [{ name: 'wait', ms: 900 }]).decision, 'allow')
  assert.equal(turn(state, 'h1', [{ name: 'wait', ms: 900 }]).decision, 'allow')
  assert.equal(turn(state, 'h1', [click]).decision, 'feedback')
})

test('a changed frame during wait clears the previous action history', () => {
  const state = createRealtimeGuard()
  assert.equal(turn(state, 'h1', [click]).decision, 'allow')
  assert.equal(turn(state, 'h2', [{ name: 'wait', ms: 900 }]).decision, 'allow')
  assert.equal(turn(state, 'h2', [click]).decision, 'allow')
})

test('click2 signature ignores its trailing wait and is stable across turns', () => {
  const state = createRealtimeGuard()
  assert.equal(turn(state, 'h1', click2).decision, 'allow')
  assert.equal(turn(state, 'h1', click2).decision, 'feedback')
  assert.equal(turn(state, 'h1', click2, { feedbackGiven: true }).decision, 'stop')
  assert.equal(
    realtimeActionsSignature(click2),
    realtimeActionsSignature([{ name: 'click', x: 100, y: 200 }, { name: 'click', x: 100, y: 100 }]),
  )
  assert.notEqual(realtimeActionsSignature(click2), realtimeActionsSignature([click]))
  assert.equal(realtimeInputActions(click2).length, 2)
})

test('missing frame hashes cannot trigger a stop; the history resets safely', () => {
  const state = createRealtimeGuard()
  assert.equal(turn(state, null, [click]).decision, 'allow')
  assert.equal(turn(state, null, [click]).decision, 'allow')
  assert.equal(turn(state, 'h1', [click]).decision, 'allow')
  assert.equal(turn(state, 'h1', [click]).decision, 'feedback')
})

test('perceptual evidence changes take precedence over noisy frame hashes', () => {
  const state = createRealtimeGuard()
  assert.equal(observeRealtimeTurn(state, { hash: 'h1', actions: [click] }).decision, 'allow')
  // The JPEG hash changed, but the visual evidence says the screen is unchanged.
  assert.equal(observeRealtimeTurn(state, { hash: 'h2', changed: false, actions: [click] }).decision, 'feedback')
  // Visual evidence says the screen changed even though the hash happens to match.
  assert.equal(observeRealtimeTurn(state, { hash: 'h2', changed: true, actions: [click], feedbackGiven: true }).decision, 'allow')
  assert.equal(observeRealtimeTurn(state, { hash: 'h2', changed: false, actions: [click] }).decision, 'feedback')
})

test('guard feedback and stop errors are generic and describe the rejected action', () => {
  const feedback = realtimeGuardFeedback('点击 (100, 200) → 点击 (100, 100)')
  assert.match(feedback.reason, /画面没有变化/)
  assert.match(feedback.reason, /不要重复/)
  assert.equal(feedback.rejectedAction, '点击 (100, 200) → 点击 (100, 100)')
  const error = realtimeGuardStopError('点击 (100, 200)')
  assert.match(error.message, /重复的无效动作/)
  assert.match(error.message, /已停止/)
})
