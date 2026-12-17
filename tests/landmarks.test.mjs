import test from 'node:test'
import assert from 'node:assert/strict'
import { landmarks, numberRegions } from '../desktop/landmarks.mjs'
import { indexDeepSeek, planDeepSeek } from '../desktop/deepseek-vision.mjs'
import { visualReviewer } from '../desktop/native-route.mjs'

const config = { deepseekKey: 'fixture' }
const signal = new AbortController().signal
const image = 'data:image/jpeg;base64,AAAA'
const task = {
  config: {},
  goal: 'Click Reports',
  label: 'Reports',
  landmarks: [
    { x: 412, y: 612 },
    { x: 424, y: 612 },
  ],
  history: [],
  memory: [],
}
const respond = (data) =>
  Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(data) } }] })

test('numbering uses separated patches with horizontal contrast and ignores flat areas, dividers and broken frames', () => {
  const pixels = Buffer.alloc(200 * 100 * 4, 255)
  const id = (x, y) => 4 * (200 * y + x)
  const paint = (x, y) => pixels.fill(8, id(x, y), id(x, y) + 3)
  for (let y = 0; y < 100; y++) paint(100, y)
  assert.deepEqual(numberRegions(pixels, 199, 100), [])
  assert.deepEqual(numberRegions(pixels, 200, 100), [])
  for (const start of [30, 150])
    for (let y = 46; y <= 54; y++) for (let x = start; x < start + 20; x += 2) paint(x, y)
  const before = Buffer.from(pixels)
  const points = numberRegions(pixels, 200, 100)
  assert.deepEqual(points, [
    { x: 195, y: 500 },
    { x: 795, y: 500 },
  ])
  assert.notDeepEqual(pixels, before)
  assert.deepEqual(pixels.subarray(id(0, 45)), before.subarray(id(0, 45)))
  const outlined = Buffer.from(before)
  assert.deepEqual(numberRegions(outlined, 200, 100, true), points)
  for (const start of [30, 150]) {
    assert.deepEqual([...outlined.subarray(id(start, 44), id(start, 44) + 3)], [176, 0, 110])
    for (let y = 46; y <= 54; y++)
      assert.deepEqual(outlined.subarray(id(start, y), id(start + 20, y)),
        before.subarray(id(start, y), id(start + 20, y)))
  }
})

test('a provider may only select one local ID and has no access to the private coordinate map', async () => {
  const send = async (_, request) => {
    const body = JSON.parse(request.body)
    assert.deepEqual(body.thinking, { type: 'disabled' })
    assert.equal(body.max_tokens, 40)
    assert.equal(body.messages[1].content[1].image_url.url, image)
    assert.doesNotMatch(request.body, /412|612|424/)
    return respond({ id: 1 })
  }
  const [click] = await planDeepSeek(config, task, image, signal, send)
  assert.deepEqual(click, { name: 'click', x: 412, y: 612 })
  for (const data of [
    { id: 0 },
    { id: 3 },
    { id: '1' },
    { id: 1.1 },
    { id: 1, x: 10 },
    { id: 1, actions: [{ name: 'click' }] },
    {},
  ]) {
    await assert.rejects(
      planDeepSeek(config, task, image, signal, async () => respond(data)),
      /唯一/,
    )
  }
  const check = (id) =>
    visualReviewer(
      (request, frame, s) => planDeepSeek(config, request, frame, s, async () => respond({ id })),
      task,
      image,
      signal,
    )
  await check(1)(click, signal)
  await assert.rejects(check(2)(click, signal), /不一致/)
})

test('prelocation maps only known IDs and ignores injected provider coordinates', async () => {
  const list = await indexDeepSeek(
    config,
    image,
    signal,
    async () =>
      respond({
        controls: [
          { label: 'Reports', x: 1, y: 2, id: 2 },
          { label: 'News', id: 3, x: 1, y: 2 },
        ],
      }),
    { image, points: task.landmarks },
  )
  assert.deepEqual(list, [{ label: 'Reports', x: 424, y: 612 }, { label: 'News' }])
})

test('landmarks returns null for empty or zero-sized frames without reading bitmap', () => {
  let bitmapCalls = 0
  const empty = landmarks(
    {
      createFromDataURL: () => ({
        isEmpty: () => true,
        getSize: () => ({ width: 0, height: 0 }),
        toBitmap: () => {
          bitmapCalls++
          return Buffer.alloc(0)
        },
      }),
    },
    'data:image/jpeg;base64,',
  )
  assert.equal(empty, null)
  assert.equal(bitmapCalls, 0)
})
