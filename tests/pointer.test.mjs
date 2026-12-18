import test from 'node:test'
import assert from 'node:assert/strict'
import { pointerAction, toNormalized } from '../src/actions.mjs'

const area = { x: 100, y: 50, width: 1920, height: 1080 }

test('toNormalized maps a DIP cursor position into the viewport and clamps', () => {
  assert.deepEqual(toNormalized({ x: 1060, y: 590 }, area), { x: 500, y: 500 })
  assert.deepEqual(toNormalized({ x: 0, y: 0 }, area), { x: 0, y: 0 })
  assert.deepEqual(toNormalized({ x: 5000, y: 5000 }, area), { x: 1000, y: 1000 })
  assert.equal(toNormalized({ x: 1, y: 1 }, null), null)
})

test('click here targets the current pointer and click it follows the last mark', () => {
  assert.deepEqual(pointerAction('点击这里', { point: { x: 1060, y: 590 }, area }), {
    name: 'click',
    x: 500,
    y: 500,
  })
  assert.deepEqual(pointerAction('Click here.', { point: { x: 100, y: 50 }, area }), {
    name: 'click',
    x: 0,
    y: 0,
  })
  assert.deepEqual(pointerAction('点击它', { lastMark: { x: 321, y: 654 } }), {
    name: 'click',
    x: 321,
    y: 654,
  })
  assert.equal(pointerAction('点击它', {}), null)
  assert.equal(pointerAction('随便说点什么', { point: { x: 1060, y: 590 }, area }), null)
})
