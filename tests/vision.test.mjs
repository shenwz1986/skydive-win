import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig, modelMenu, selectModel } from '../desktop/config.mjs'
import { infer } from '../desktop/vision.mjs'
import { defaults } from '../src/session.mjs'

const task = { goal: 'show me', config: defaults, history: [], memory: [], rounds: 1 }
const config = loadConfig('/no-such-env', {
  BASE_URL: 'http://localhost:6000/v1/',
  AUTH_TOKEN: 'proxy-only',
  OPENAI_API_KEY: 'other-key',
})

test('provider URLs, store policy and separate credentials', async () => {
  const result = await infer(
    config,
    task,
    'data:image/jpeg;base64,AAAA',
    new AbortController().signal,
    async (url, options) => {
      assert.equal(url.href, 'http://localhost:6000/v1/responses')
      assert.equal(options.headers.Authorization, 'Bearer proxy-only')
      assert.equal(options.redirect, 'error')
      assert.equal(JSON.parse(options.body).store, false)
      assert.equal(options.body.includes('other-key'), false)
      const text = JSON.stringify({ actions: [{ name: 'done', text: 'OK' }] })
      return Response.json({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
      })
    },
  )
  assert.doesNotMatch(JSON.stringify(config), /other-key/)
  assert.equal(result[0].text, 'OK')
})
test('HTTP errors do not leak the server body', async () => {
  await assert.rejects(
    infer(
      config,
      task,
      '',
      new AbortController().signal,
      async () => new Response('proxy-only', { status: 401 }),
    ),
    (e) => e.message.includes('401') && !e.message.includes('proxy-only'),
  )
  assert.equal(
    loadConfig('/missing', { BASE_URL: 'https://proxy.invalid', OPENAI_API_KEY: 'other-key' }).token,
    undefined,
  )
})

test('switching is explicit, uses one endpoint and never changes the default OCR path', () => {
  const pair = loadConfig('/missing', {
    BASE_URL: 'https://example.invalid/private/deployment',
    AUTH_TOKEN: 'proxy-only',
    OPENAI_API_KEY: 'other-key',
    SKYDIVE_ALTERNATE_MODEL: 'gpt-6-luna',
  })
  assert.equal(selectModel(pair).model, 'deepseek-v4.1-flash')
  assert.equal(selectModel(pair).textOnly, true)
  const alternate = selectModel(pair, 'alternate')
  assert.equal(alternate.model, 'gpt-6-luna')
  assert.equal(alternate.textOnly, false)
  assert.equal(alternate.effort, 'low')
  assert.equal(alternate.responses, pair.responses)
  assert.equal(alternate.token, 'proxy-only')
  assert.equal(selectModel(pair, 'primary').textOnly, true)
  assert.equal(pair.effort, undefined)
  assert.throws(() => selectModel(pair, 'gpt-6-luna'), /未配置/)
  assert.deepEqual(modelMenu(pair), {
    model: 'deepseek-v4.1-flash',
    textOnly: true,
    vision: true,
    valen: { model: 'valen-2b', textOnly: false, endpoint: 'https://api.valen-team.workers.dev' },
    endpoint: 'https://example.invalid',
    alternate: { model: 'gpt-6-luna', textOnly: false },
  })
})

test('alternate is opt-in and does not change an existing image model or provider credentials', () => {
  const env = { BASE_URL: 'https://example.invalid', SKYDIVE_MODEL: 'gpt-6-luna', OPENAI_API_KEY: 'other' }
  for (const name of [undefined, '', '  ', env.SKYDIVE_MODEL]) {
    const single = loadConfig('/missing', { ...env, SKYDIVE_ALTERNATE_MODEL: name })
    assert.equal(single.textOnly, false)
    assert.equal(modelMenu(single).alternate, null)
    assert.throws(() => selectModel(single, 'alternate'), /未配置/)
  }
  const pair = loadConfig('/missing', { ...env, SKYDIVE_ALTERNATE_MODEL: 'deepseek-v4.1-flash' })
  assert.equal(selectModel(pair, 'alternate').textOnly, true)
  assert.equal(selectModel(pair, 'alternate').effort, undefined)
  assert.equal(selectModel(pair, 'alternate').token, undefined)
  assert.equal(modelMenu(pair).vision, false)
  assert.equal(selectModel(loadConfig('/missing', {})).model, 'gpt-5-mini')
})

test('only plain or four-digit DeepSeek Flash IDs route both model slots to OCR', () => {
  for (const [suffix, textOnly] of [
    ['', true],
    ['-1017', true],
    ['-20261017', false],
    ['-1017-image', false],
  ]) {
    const model = 'deepseek-v4.1-flash' + suffix
    const primary = loadConfig('/missing', { SKYDIVE_MODEL: model })
    const pair = loadConfig('/missing', { SKYDIVE_ALTERNATE_MODEL: model })
    assert.equal(selectModel(primary).textOnly, textOnly, 'primary ' + model)
    assert.equal(selectModel(pair, 'alternate').textOnly, textOnly, 'alternate ' + model)
  }
})
