import test from 'node:test'
import assert from 'node:assert/strict'
import { action, realtimeClick2First } from '../src/actions.mjs'
import { parseRealtimeAction, parseRealtimeActions } from '../desktop/realtime-video.mjs'

test('realtime click2 expands into two clicks and a settle wait', () => {
  const actions = parseRealtimeActions('{"action":"click2","x":"59","y":655,"x2":59,"y2":561,"wait":1300}')
  assert.deepEqual(actions, [
    { name: 'click', x: 59, y: 655 },
    { name: 'click', x: 59, y: 561 },
    { name: 'wait', ms: 1300 },
  ])
})

test('realtime click2 accepts from/to arrays and defaults to a 1200 ms wait', () => {
  const actions = parseRealtimeActions('{"action":"move_piece","from":[170,940],"to":[283,749]}')
  assert.deepEqual(actions, [
    { name: 'click', x: 170, y: 940 },
    { name: 'click', x: 283, y: 749 },
    { name: 'wait', ms: 1200 },
  ])
})

test('click2 first click keeps a hidden marker through action() copies', () => {
  const actions = parseRealtimeActions('{"action":"click2","x":59,"y":655,"x2":59,"y2":561,"wait":1300}')
  assert.deepEqual(actions[0][realtimeClick2First], {
    waitMs: 1300,
    from: { x: 59, y: 655 },
    to: { x: 59, y: 561 },
  })
  const copied = action(actions[0])
  assert.equal(copied[realtimeClick2First].waitMs, 1300)
  assert.equal(JSON.stringify(copied), '{"name":"click","x":59,"y":655}')
  assert.equal(actions[1][realtimeClick2First], undefined)
})

test('plain realtime actions keep their single-action shape', () => {
  assert.deepEqual(parseRealtimeActions('{"action":"click","x":500,"y":400}'), [
    { name: 'click', x: 500, y: 400 },
  ])
  assert.deepEqual(parseRealtimeAction('```json\n{"action":"done","text":"ok"}\n```'), {
    name: 'done',
    text: 'ok',
  })
})
