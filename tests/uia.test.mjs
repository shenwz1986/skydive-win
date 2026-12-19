import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { isClickHereGoal, isClickItGoal } from '../src/actions.mjs'
import { createWindowsUiaCollector, snapObservationPoint, UIA_SNAP_ROLES } from '../desktop/uia.mjs'

const area = { x: 0, y: 0, width: 1000, height: 1000 }

function observation(candidates) {
  return {
    observationId: 'obs',
    windowId: '100:200',
    candidates: candidates.map((c) => ({ disabled: false, ...c })),
    bindings: Object.fromEntries(candidates.map((c) => [c.id, { id: c.id, rawRect: c.rawRect }])),
  }
}

test('snapObservationPoint centers a point on an activation-only UIA control', () => {
  const obs = observation([
    { id: 'c1', role: 'Button', name: 'Save', x: 200, y: 150, rawRect: { x: 150, y: 100, width: 100, height: 50 } },
  ])
  const snapped = snapObservationPoint(obs, { x: 170, y: 120 }, area)
  assert.equal(snapped.x, 200)
  assert.equal(snapped.y, 150)
  assert.equal(snapped.inside, true)
  assert.equal(snapped.role, 'Button')
})

test('snapObservationPoint ignores edits, sliders, custom surfaces and disabled controls', () => {
  for (const role of ['Edit', 'Slider', 'Custom', 'Document', 'List', 'Pane', 'ScrollBar']) {
    const obs = observation([
      { id: 'c1', role, name: 'field', x: 500, y: 500, rawRect: { x: 100, y: 100, width: 800, height: 800 } },
    ])
    assert.equal(snapObservationPoint(obs, { x: 500, y: 500 }, area), null, role)
  }
  const disabled = observation([
    { id: 'c1', role: 'Button', name: 'Off', x: 200, y: 150, rawRect: { x: 150, y: 100, width: 100, height: 50 }, disabled: true },
  ])
  assert.equal(snapObservationPoint(disabled, { x: 200, y: 150 }, area), null)
})

test('snapObservationPoint has a small edge tolerance and picks the smallest containing control', () => {
  const outer = { id: 'c1', role: 'ListItem', name: 'Row', x: 500, y: 500, rawRect: { x: 100, y: 100, width: 800, height: 800 } }
  const inner = { id: 'c2', role: 'Button', name: 'Open', x: 300, y: 300, rawRect: { x: 250, y: 250, width: 100, height: 100 } }
  const obs = observation([outer, inner])
  assert.equal(snapObservationPoint(obs, { x: 300, y: 300 }, area).id, 'c2')
  // Outside the inner button, the containing ListItem remains the best match.
  assert.equal(snapObservationPoint(obs, { x: 600, y: 300 }, area).id, 'c1')
  const solo = observation([inner])
  assert.equal(snapObservationPoint(solo, { x: 245, y: 300 }, area)?.id, 'c2') // 5 DIP left of the edge
  assert.equal(snapObservationPoint(solo, { x: 230, y: 300 }, area), null) // 20 DIP left
})

test('pointer goal helpers distinguish click here from click it', () => {
  for (const text of ['点击这里', '点这里', 'Click here.', 'click cursor']) assert.equal(isClickHereGoal(text), true, text)
  for (const text of ['点击它', '点它', 'Click it', 'click that!']) assert.equal(isClickItGoal(text), true, text)
  assert.equal(isClickHereGoal('点击它'), false)
  assert.equal(isClickItGoal('点击这里'), false)
  assert.equal(isClickHereGoal('点击这里然后保存'), false)
})

function fakeChild(onRequest) {
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.stdin = new PassThrough()
  child.killed = false
  let buffer = ''
  child.stdin.setEncoding('utf8')
  child.stdin.on('data', (chunk) => {
    buffer += chunk
    for (;;) {
      const i = buffer.indexOf('\n')
      if (i < 0) break
      const line = buffer.slice(0, i)
      buffer = buffer.slice(i + 1)
      if (!line.trim()) continue
      const req = JSON.parse(line)
      if (req.type === 'shutdown') {
        child.emit('exit', 0)
        return
      }
      onRequest(req, (msg) => child.stdout.write(JSON.stringify(msg) + '\n'))
    }
  })
  child.kill = () => {
    child.killed = true
  }
  child.start = () => {
    setImmediate(() => child.stdout.write(JSON.stringify({ ok: true, ready: true, backend: 'uia' }) + '\n'))
  }
  return child
}

test('Windows UIA collector speaks the snapshot/hitTest/pointer protocol', async () => {
  let child
  const spawnImpl = () => {
    child = fakeChild((req, reply) => {
      if (req.type === 'snapshot') {
        reply({
          id: req.id,
          ok: true,
          observation: {
            observationId: 'uia-obs',
            windowId: '100:200',
            candidates: [{ id: 'c1', role: 'Button', name: 'Save', x: 200, y: 150, width: 100, height: 50 }],
            bindings: { c1: { id: 'c1', rawRect: { x: 150, y: 100, width: 100, height: 50 } } },
          },
          stats: { elapsedMs: 1, exported: 1 },
        })
      } else if (req.type === 'hitTest') {
        reply({ id: req.id, ok: true, matched: true, reason: 'matched', stats: { elapsedMs: 1 } })
      } else if (req.type === 'pointer') {
        reply({ id: req.id, ok: true, matched: true, name: 'Save', role: 'Button', x: 200, y: 150, runtimeId: '1.2', rawRect: { x: 150, y: 100, width: 100, height: 50 } })
      }
    })
    child.start()
    return child
  }
  const collector = createWindowsUiaCollector({ platform: 'win32', spawnImpl, defaultBudgetMs: 500, coldStartGraceMs: 0 })
  const snap = await collector.snapshot({ target: '100:200', area, display: { scaleFactor: 1 } })
  assert.equal(snap.ok, true)
  assert.equal(snap.observation.windowId, '100:200')
  assert.equal(snap.stats.totalMs >= 0, true)
  const hit = await collector.hitTest({ binding: { nativeId: '1.2' }, point: { x: 200, y: 150 }, scale: 1 })
  assert.equal(hit.ok, true)
  assert.equal(hit.matched, true)
  const pointer = await collector.pointer({ target: '100:200', point: { x: 200, y: 150 } })
  assert.equal(pointer.ok, true)
  assert.equal(pointer.control.name, 'Save')
  await collector.close()
  assert.equal(collector.status().closed, true)
})

test('Windows UIA collector times out cleanly when the helper stops answering', async () => {
  let child
  const spawnImpl = () => {
    child = fakeChild(() => {})
    child.start()
    return child
  }
  const collector = createWindowsUiaCollector({ platform: 'win32', spawnImpl, defaultBudgetMs: 120, coldStartGraceMs: 0 })
  const started = Date.now()
  const res = await collector.snapshot({ target: '100:200', area })
  assert.equal(res.ok, false)
  assert.equal(res.reason, 'timeout')
  assert.equal(Date.now() - started < 1000, true)
  assert.equal(collector.status().ready, false)
})
