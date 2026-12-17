import test from 'node:test'
import assert from 'node:assert/strict'
import { Control } from '../desktop/control.mjs'

function harness(t, overrides = {}) {
  const display = { id: 1, scaleFactor: 1, bounds: { x: 0, y: 0, width: 1000, height: 1000 } }
  const state = {
    sample: { x: 200, y: 200, esc: false, typing: false, buttons: 0 },
    foreground: 10,
    panelBounds: { x: 400, y: 10, width: 200, height: 80 },
    panelFocused: false,
    events: [],
    escapes: 0,
    takes: [],
    closed: 0,
    activated: [],
  }
  const driver = {
    sample: () => ({ ...state.sample }),
    foreground: () => state.foreground,
    activate: (id) => state.activated.push(id),
    move: (pos) => {
      state.sample = { ...state.sample, x: pos.x, y: pos.y }
      state.events.push(['move', pos.x, pos.y])
    },
    button: (which, down, pos, count) => state.events.push(['button', which, down, pos.x, pos.y, count]),
    wheel: (dy) => state.events.push(['wheel', dy]),
    key: (name) => state.events.push(['key', name]),
    type: async (text) => state.events.push(['type', text]),
    close: () => state.closed++,
    ...overrides.driver,
  }
  const panel = {
    getBounds: () => state.panelBounds,
    isFocused: () => state.panelFocused,
    blur: () => {
      state.panelFocused = false
    },
    ...overrides.panel,
  }
  const control = new Control(
    { screen: { getPrimaryDisplay: () => display } },
    panel,
    {
      overlay: (a) => state.events.push(['overlay', a]),
      escape: () => state.escapes++,
      user: (info) => state.takes.push(info),
      fault: (msg) => state.events.push(['fault', msg]),
      ...overrides.callbacks,
    },
    () => driver,
    overrides.os,
  )
  t.after(() => control.close())
  return { state, control, driver }
}

test('Control closes the driver if constructor sampling fails or release throws on close', () => {
  let closed = 0
  assert.throws(
    () =>
      new Control(
        {
          screen: {
            getPrimaryDisplay: () => ({
              id: 1,
              scaleFactor: 1,
              bounds: { x: 0, y: 0, width: 1000, height: 1000 },
            }),
          },
        },
        { getBounds: () => ({ x: 0, y: 0, width: 10, height: 10 }), isFocused: () => false },
        { fault() {} },
        () => ({
          sample() {
            throw Error('sample boom')
          },
          close() {
            closed++
          },
        }),
      ),
    /sample boom/,
  )
  assert.equal(closed, 1)

  let closed2 = 0
  const ctrl = new Control(
    {
      screen: {
        getPrimaryDisplay: () => ({
          id: 1,
          scaleFactor: 1,
          bounds: { x: 0, y: 0, width: 1000, height: 1000 },
        }),
      },
    },
    { getBounds: () => ({ x: 0, y: 0, width: 10, height: 10 }), isFocused: () => false },
    { fault() {} },
    () => ({
      sample: () => ({ x: 0, y: 0, esc: false, typing: false, buttons: 0 }),
      foreground: () => 1,
      button() {
        throw Error('release boom')
      },
      close() {
        closed2++
      },
    }),
  )
  ctrl.held = { button: 'left', count: 1 }
  assert.throws(() => ctrl.close(), /release boom/)
  assert.equal(closed2, 1)
})

test('Control enforces panel occlusion, region bounds, guide mode, and restores focus for keys', async (t) => {
  const { state, control } = harness(t)
  await assert.rejects(
    control.perform(
      { name: 'click', x: 500, y: 50 },
      { guide: false, speed: 'fast' },
      new AbortController().signal,
    ),
    /遮挡/,
  )
  await assert.rejects(
    control.perform(
      { name: 'click', x: 500, y: 500 },
      { guide: true, speed: 'fast' },
      new AbortController().signal,
    ),
    /仅标注/,
  )
  await control.perform(
    { name: 'mark', x: 500, y: 500 },
    { guide: true, speed: 'fast' },
    new AbortController().signal,
  )
  assert.equal(state.events[0][0], 'overlay')

  state.panelFocused = true
  await control.perform(
    { name: 'key', key: 'enter' },
    { guide: false, speed: 'fast' },
    new AbortController().signal,
  )
  assert.deepEqual(state.activated, [10])
  assert.deepEqual(state.events.at(-1), ['key', 'enter'])
})

test('Control observes physical mouse button pressed during doubleClick inter-click gap', async (t) => {
  const { state, control } = harness(t)
  let clicks = 0
  const origButton = control.driver.button
  control.driver.button = (which, down, pos, count) => {
    origButton(which, down, pos, count)
    if (!down && ++clicks === 1) state.sample.buttons = 1
  }
  await assert.rejects(
    control.perform(
      { name: 'doubleClick', x: 300, y: 300 },
      { guide: false, speed: 'fast' },
      new AbortController().signal,
    ),
    /松开鼠标/,
  )
  assert.equal(state.events.filter((e) => e[0] === 'button' && e[2] === true).length, 1)
})

test('Control.restore activates target before blurring panel on win32', async (t) => {
  const calls = []
  const { state, control } = harness(t, {
    os: 'win32',
    driver: {
      activate(id) {
        assert.equal(state.panelFocused, true)
        calls.push(['activate', id])
        state.foreground = id
      },
    },
    panel: {
      blur() {
        calls.push(['blur'])
        state.panelFocused = false
      },
    },
  })
  state.panelFocused = true
  state.foreground = null
  await control.restore(new AbortController().signal)
  assert.deepEqual(calls, [['activate', 10], ['blur']])

  // When SetForegroundWindow synchronously deactivates the panel, skip redundant blur().
  const syncCalls = []
  const sync = harness(t, {
    os: 'win32',
    driver: {
      activate(id) {
        assert.equal(sync.state.panelFocused, true)
        syncCalls.push(['activate', id])
        sync.state.panelFocused = false
        sync.state.foreground = id
      },
    },
    panel: {
      blur() {
        syncCalls.push(['blur'])
        sync.state.panelFocused = false
      },
    },
  })
  sync.state.panelFocused = true
  sync.state.foreground = null
  await sync.control.restore(new AbortController().signal)
  assert.deepEqual(syncCalls, [['activate', 10]])
})

test('Control.restore preserves blur-before-activate order on non-win32 platforms', async (t) => {
  for (const os of ['darwin', 'linux']) {
    const calls = []
    const { state, control } = harness(t, {
      os,
      driver: {
        activate(id) {
          assert.equal(state.panelFocused, false)
          calls.push(['activate', id])
          state.foreground = id
        },
      },
      panel: {
        blur() {
          calls.push(['blur'])
          state.panelFocused = false
        },
      },
    })
    state.panelFocused = true
    state.foreground = null
    await control.restore(new AbortController().signal)
    assert.deepEqual(calls, [['blur'], ['activate', 10]])
  }
})

test('Control.restore handles unfocused panel, missing target, and activation failure safely', async (t) => {
  const calls = []
  const { state, control } = harness(t, {
    os: 'win32',
    driver: {
      activate(id) {
        calls.push(['activate', id])
      },
    },
    panel: {
      blur() {
        calls.push(['blur'])
        state.panelFocused = false
      },
    },
  })

  // Unfocused/hidden panel returns immediately without touching target, blur, or activate.
  state.panelFocused = false
  control.target = null
  await control.restore(new AbortController().signal)
  assert.deepEqual(calls, [])

  // Focused panel with missing target rejects before blur or activate.
  state.panelFocused = true
  await assert.rejects(control.restore(new AbortController().signal), /请先切换到需要操作的窗口/)
  assert.deepEqual(calls, [])
  assert.equal(state.panelFocused, true)

  // Activation failure on win32 propagates without blurring the panel.
  const failCalls = []
  const failing = harness(t, {
    os: 'win32',
    driver: {
      activate(id) {
        failCalls.push(['activate', id])
        throw Error('无法确认目标窗口，已取消输入')
      },
    },
    panel: {
      blur() {
        failCalls.push(['blur'])
        failing.state.panelFocused = false
      },
    },
  })
  failing.state.panelFocused = true
  await assert.rejects(failing.control.restore(new AbortController().signal), /无法确认目标窗口/)
  assert.deepEqual(failCalls, [['activate', 10]])
  assert.equal(failing.state.panelFocused, true)

  // Foreground mismatch after activation rejects cleanly.
  const mismatch = harness(t, {
    os: 'win32',
    driver: {
      activate() {
        mismatch.state.foreground = 99
      },
    },
  })
  mismatch.state.panelFocused = true
  await assert.rejects(mismatch.control.restore(new AbortController().signal), /无法确认目标窗口/)
})
