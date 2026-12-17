import test from 'node:test'
import assert from 'node:assert/strict'
import { claimSingleInstance, revealWindow } from '../desktop/single-instance.mjs'

function fakeApp(locked) {
  const listeners = new Map()
  return {
    requestSingleInstanceLock: () => locked,
    on: (event, handler) => listeners.set(event, handler),
    listeners,
    emit: (event) => listeners.get(event)?.(),
  }
}

test('a second launch asks the primary instance to reveal its hidden window', () => {
  const app = fakeApp(true)
  let revealed = 0
  assert.equal(claimSingleInstance(app, () => revealed++), true)
  assert.equal(app.listeners.has('second-instance'), true)
  app.emit('second-instance')
  assert.equal(revealed, 1)

  const denied = fakeApp(false)
  let called = 0
  assert.equal(claimSingleInstance(denied, () => called++), false)
  assert.equal(denied.listeners.has('second-instance'), false)
  denied.emit('second-instance')
  assert.equal(called, 0)
})

test('revealWindow restores, shows and focuses the existing window', () => {
  const calls = []
  const hidden = {
    isDestroyed: () => false,
    isMinimized: () => true,
    restore: () => calls.push('restore'),
    isVisible: () => false,
    show: () => calls.push('show'),
    focus: () => calls.push('focus'),
  }
  assert.equal(revealWindow(hidden), true)
  assert.deepEqual(calls, ['restore', 'show', 'focus'])

  const visible = {
    isDestroyed: () => false,
    isMinimized: () => false,
    isVisible: () => true,
    focus: () => calls.push('focus-again'),
  }
  assert.equal(revealWindow(visible), true)
  assert.deepEqual(calls, ['restore', 'show', 'focus', 'focus-again'])

  assert.equal(revealWindow(undefined), false)
  assert.equal(revealWindow({ isDestroyed: () => true }), false)
})
