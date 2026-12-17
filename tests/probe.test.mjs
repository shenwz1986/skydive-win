import assert from 'node:assert/strict'
import test from 'node:test'
import { probeConnection } from '../desktop/probe.mjs'

const draft = {
  provider: 'proxy',
  token: 'mock-new-secret',
  baseUrl: 'https://service.invalid/custom/v1',
  model: 'example-vision',
  alternate: 'another-model',
  instructions: 'private text',
  screenshot: 'private picture',
  persist: true,
}
const response = {
  status: 'completed',
  output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }],
}
const chat = { choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] }

test('a probe uses only the selected model, fixed text and draft credentials', async () => {
  for (const [provider, model, url, reply] of [
    ['deepseek', 'deepseek-flash', 'https://api.deepseek.com/chat/completions', chat],
    ['openai', 'example-vision', 'https://api.openai.com/v1/responses', response],
    ['proxy', draft.model, 'https://service.invalid/custom/v1/responses', response],
    ['proxy', 'deepseek-v4.1-flash', 'https://service.invalid/custom/v1/chat/completions', chat],
  ]) {
    const requests = []
    const send = async (target, init) => {
      requests.push([target.href, init])
      return Response.json(reply)
    }
    const input = { ...draft, provider, model: provider === 'deepseek' ? 'ignored' : model }
    const before = structuredClone(input)
    assert.equal(await probeConnection(input, { send }), 'text')
    assert.deepEqual(input, before)
    assert.equal(requests.length, 1)
    const [[endpoint, init]] = requests
    assert.equal(endpoint, url)
    assert.equal(init.redirect, 'error')
    assert.equal(init.headers.Authorization, 'Bearer ' + draft.token)
    assert.doesNotMatch(init.body, /private|secret|another-model|audio|image|screenshot/)
    const body = JSON.parse(init.body)
    assert.equal(body.model, model)
    assert.equal(body.messages?.[0].content ?? body.input, 'Reply with OK.')
  }
})

test('invalid drafts never fall back to the active service or send a request', async () => {
  let calls = 0
  for (const fields of [
    { baseUrl: 'http://service.invalid' },
    { baseUrl: 'https://user:secret@service.invalid' },
    { token: '' },
    { token: 'line\nbreak' },
    { model: 'bad id' },
  ]) {
    await assert.rejects(probeConnection({ ...draft, ...fields }, { send: () => calls++ }), /valid|HTTPS/)
  }
  assert.equal(calls, 0)
})

test('test replies cannot echo credentials, redirects, server messages or unbounded data', async () => {
  for (const [status, result] of [
    [403, 'access'],
    [401, 'access'],
    [402, 'quota'],
    [429, 'quota'],
    [404, 'model'],
    [307, 'model'],
    [503, 'service'],
    [200, 'invalid'],
  ]) {
    const send = async () => new Response(draft.token, { status })
    assert.equal(await probeConnection(draft, { send }), result)
  }
  for (const value of [{}, { ...response, status: 'failed' }, { ...response, large: '.'.repeat(65537) }])
    assert.equal(await probeConnection(draft, { send: async () => Response.json(value) }), 'invalid')
  const send = async () => {
    throw Error(draft.token)
  }
  assert.equal(await probeConnection(draft, { send }), 'network')
})

test('a slow HTTP request is aborted', async () => {
  const send = (_, { signal }) =>
    new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(Error('timeout')), { once: true }),
    )
  assert.equal(await probeConnection(draft, { send, timeout: 10 }), 'timeout')
})

test('native vision connection probe needs one API key and sends no user data', async () => {
  const calls = []
  const send = async (url, options) => {
    calls.push({ endpoint: url.href, body: JSON.parse(options.body) })
    return Response.json(chat)
  }
  assert.equal(await probeConnection({ provider: 'deepseek', token: draft.token }, { send }), 'text')
  assert.deepEqual(calls, [
    {
      endpoint: 'https://api.deepseek.com/chat/completions',
      body: {
        model: 'deepseek-flash',
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        thinking: { type: 'disabled' },
        max_tokens: 16,
      },
    },
  ])
  await assert.rejects(probeConnection({ ...draft, provider: 'gemini' }, { send }), /provider/)
  assert.equal(calls.length, 1)
})

test('chat probe accepts end_turn, keyless local Ollama, and cancels oversized streams', async () => {
  const openrouterReply = {
    choices: [{ message: { content: [{ type: 'text', text: 'OK' }] }, finish_reason: 'end_turn' }],
  }
  assert.equal(
    await probeConnection(
      { provider: 'openrouter', token: draft.token, model: 'anthropic/claude-sonnet-4.5' },
      { send: async () => Response.json(openrouterReply) },
    ),
    'text',
  )

  // A native DeepSeek vision response needs stop, even if a chat adapter accepts end_turn.
  assert.equal(
    await probeConnection(
      { provider: 'deepseek', token: draft.token },
      { send: async () => Response.json(openrouterReply) },
    ),
    'invalid',
  )

  let authHeader = 'unset'
  let targetUrl = ''
  assert.equal(
    await probeConnection(
      { provider: 'ollama', token: '', model: 'qwen2.5vl' },
      {
        send: async (url, init) => {
          targetUrl = url.href
          authHeader = init.headers.Authorization
          return Response.json({ choices: [{ message: { content: 'OK' } }] })
        },
      },
    ),
    'text',
  )
  assert.equal(targetUrl, 'http://127.0.0.1:11434/v1/chat/completions')
  assert.equal(authHeader, undefined)

  let cancelled = 0
  const large = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(40000))
    },
    cancel() {
      cancelled++
    },
  })
  assert.equal(
    await probeConnection(draft, { send: async () => new Response(large, { status: 200 }) }),
    'invalid',
  )
  assert.equal(cancelled, 1)
})
