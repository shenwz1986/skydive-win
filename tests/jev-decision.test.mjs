import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { officialJev, queryJev } from '../desktop/jev-decision.mjs'

const key = ' test-only-key '
const provider = officialJev({ typesafeKey: key, jevUrl: 'https://untrusted.example/v1/systemone' })
const image = 'data:image/jpeg;base64,' + readFileSync(new URL('./note.jpg', import.meta.url)).toString('base64')
const question = {
  name: 'target', type: 'choice', instructions: 'Which button opens the menu?',
  choices: [{ value: 'menu', description: 'Menu' }, { value: 'none', description: 'No match' }],
}
const box = { name: 'target_bbox', type: 'bbox', image: 0, instructions: 'Locate the menu button.' }
const choice = { type: 'choice', choice: 'menu', confidence: 0.99, probabilities: { none: 0.25, menu: 0.75 } }
const location = { type: 'box', box: { top: 0.5, bottom: 1, left: 0, right: 0.5 }, confidence: 0.76 }
const visible = { type: 'noul', noul: 0.98 }
const usage = { input_tokens: 935, output_tokens: 3 }
const reply = (answers) => Response.json({ answers, usage })

test('Jev batches decisions against structured state and returns option probabilities in request order', async () => {
  const input = { speech: { text: '打开菜单' } }
  const questions = [question, { ...question, name: 'other' }]
  let calls = 0, request
  const data = await queryJev(provider, { text: JSON.stringify(input), questions }, undefined, async (url, options) => {
    calls++
    request = { url, ...options }
    return reply({ other: choice, target: choice })
  })
  assert.equal(calls, 1)
  assert.equal(request.url, 'https://api.typesafe.ai/v1/systemone')
  assert.equal(request.method, 'POST')
  assert.equal(request.redirect, 'error')
  assert.deepEqual(request.headers, { Authorization: 'Bearer test-only-key', 'Content-Type': 'application/json' })
  const wire = { type: 'choice', instructions: question.instructions, criteria: { menu: 'Menu', none: 'No match' } }
  assert.deepEqual(JSON.parse(request.body), { model: 'jev-latest', state: input, questions: { target: wire, other: wire } })
  assert.deepEqual(data, {
    usage,
    answers: ['target', 'other'].map((name) => ({
      name, type: 'choice', choice: 'menu',
      probabilities: [{ value: 'menu', probability: 0.75 }, { value: 'none', probability: 0.25 }],
    })),
  })
})

test('Jev shares one screenshot between Choice, Box and a separate target-presence check', async () => {
  let request
  const data = await queryJev(provider, { text: 'open menu', image, questions: [question, box] }, undefined, async (_, options) => {
    request = options
    return reply({ target: choice, target_bbox: location, target_bbox_visible: visible })
  })
  assert.equal(request.headers['TypeSafe-Danger-Zone-Images'], 'true')
  const { state, assets, questions } = JSON.parse(request.body)
  assert.equal(state.text, 'open menu')
  assert.deepEqual(Object.keys(assets), [state.screenshot])
  assert.deepEqual(assets[state.screenshot], { type: 'image', format: 'jpeg', data_base64: image.split(',')[1] })
  assert.equal(questions.target.type, 'choice')
  assert.equal(questions.target_bbox.type, 'box')
  assert.equal(questions.target_bbox_visible.type, 'noul')
  assert.match(questions.target_bbox.instructions, /screenshot/)
  assert.equal(data.answers.length, 2)
  assert.deepEqual(data.answers[1], {
    name: 'target_bbox', type: 'bbox', bbox: [0, 0.5, 0.5, 1], point: [0.25, 0.75], confidence: 0.76,
  })
})

test('Jev withholds absent, ambiguous, unscored or invalid regions even if a box is returned', async () => {
  const check = async (region, presence) => {
    const data = await queryJev(provider, { image, questions: [box] }, undefined, async () =>
      reply({ target_bbox: region, target_bbox_visible: presence }))
    return data.answers
  }
  assert.equal((await check(location, visible)).length, 1)
  for (const presence of [undefined, { ...visible, noul: 0.6 }, { ...visible, noul: 1.5 }, { type: 'choice', noul: 1 }])
    assert.deepEqual(await check(location, presence), [])
  for (const region of [
    { ...location, confidence: undefined }, { ...location, confidence: -1 },
    { ...location, box: { ...location.box, top: 1 } }, { ...location, box: { ...location.box, left: -0.1 } },
  ]) assert.deepEqual(await check(region, visible), [])
})

test('Jev skips unsupported boxes without losing other decisions or sending an empty batch', async () => {
  const legacy = { ...provider, model: 'jev-1.13.0' }
  let calls = 0, request
  const send = async (_, options) => {
    calls++
    request = JSON.parse(options.body)
    return reply({ target: choice, target_bbox: location, target_bbox_visible: visible })
  }
  const { answers } = await queryJev(legacy, { image, questions: [question, box] }, undefined, send)
  assert.equal(request.model, legacy.model)
  assert.deepEqual(Object.keys(request.questions), ['target'])
  assert.deepEqual(answers.map((a) => a.name), ['target'])
  await queryJev(legacy, { image, questions: [box] }, undefined, send)
  await queryJev(provider, { text: 'no image', questions: [box] }, undefined, send)
  assert.equal(calls, 1)
})

test('Jev abstains on malformed choices and refuses duplicate labels, ambiguous request ids and remote images', async () => {
  const input = { text: 'open menu', questions: [question] }
  for (const invalid of [
    { ...choice, choice: 'other' }, { ...choice, type: 'box' }, { ...choice, choice: 'none' },
    { ...choice, probabilities: { menu: 1 } }, { ...choice, probabilities: { menu: 1.1, none: -0.1 } },
    { ...choice, probabilities: { menu: 0.8, none: 0.8 } }, { ...choice, probabilities: { menu: '1', none: 0 } },
  ]) {
    const { answers } = await queryJev(provider, input, undefined, async () => reply({ target: invalid }))
    assert.deepEqual(answers, [])
  }
  let calls = 0
  const send = async () => { calls++ }
  for (const extra of [
    { image: 'https://example.org/screen' }, { image: 'data:image/png;base64,%%%' },
    { questions: [question, question] }, { questions: [{ ...question, choices: [question.choices[0], question.choices[0]] }] },
    { image, questions: [box, { ...question, name: 'target_bbox_visible' }] },
  ]) await assert.rejects(queryJev(provider, { ...input, ...extra }, undefined, send), /Jev/)
  assert.equal(calls, 0)
})

test('Jev keeps credentials and provider errors private and respects cancellation before and after the request', async () => {
  const input = { text: 'open menu', questions: [question] }
  let calls = 0
  const send = async () => { calls++ }
  assert.equal(officialJev({ typesafeKey: ' ' }), null)
  assert.doesNotMatch(JSON.stringify(provider), /test-only-key|untrusted/)
  await assert.rejects(queryJev(provider, input, AbortSignal.abort(), send), { name: 'AbortError' })
  assert.equal(calls, 0)
  for (const failed of [
    async () => { throw Error(key) },
    async () => new Response(key, { status: 401 }),
    async () => new Response(key),
  ]) await assert.rejects(queryJev(provider, input, undefined, failed), (e) => /Jev/.test(e.message) && !e.message.includes('test-only-key'))
  const control = new AbortController()
  await assert.rejects(queryJev(provider, input, control.signal, async () => {
    control.abort()
    return reply({ target: choice })
  }), { name: 'AbortError' })
})
