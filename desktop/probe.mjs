import { draftConfig } from './setup.mjs'
import { selectModel } from './config.mjs'
import { ANTHROPIC_URL } from './anthropic.mjs'

// Only constant result codes may cross IPC. Never echo a server body, URL or network error.
function failure(status) {
  if (status === 401 || status === 403) return 'access'
  if (status === 402 || status === 429) return 'quota'
  if (status >= 500) return 'service'
  return 'model'
}

async function checkText(config, signal, send) {
  const deepseek = !!config.deepseekKey
  const anthropic = !!config.anthropicKey
  const chatApi = !!config.chatUrl
  const { model, textOnly } = deepseek
    ? selectModel(config, 'deepseek')
    : anthropic
      ? selectModel(config, 'anthropic')
      : chatApi
        ? selectModel(config, 'chat')
        : config
  const chat = deepseek || chatApi || textOnly
  const endpoint = deepseek
    ? new URL('https://api.deepseek.com/chat/completions')
    : anthropic
      ? new URL(ANTHROPIC_URL)
      : chatApi
        ? new URL(config.chatUrl)
        : new URL(config.responses)
  if (!deepseek && !anthropic && !chatApi && textOnly) {
    endpoint.pathname = endpoint.pathname.replace(/responses$/, 'chat/completions')
  }
  const prompt = 'Reply with OK.'
  const body = anthropic
    ? { model, max_tokens: 16, messages: [{ role: 'user', content: prompt }] }
    : chat
      ? {
          model,
          messages: [{ role: 'user', content: prompt }],
          ...(deepseek || textOnly ? { thinking: { type: 'disabled' } } : {}),
          max_tokens: 16,
        }
      : { model, input: prompt, max_output_tokens: 128, store: false }
  const headers = { 'Content-Type': 'application/json' }
  if (anthropic) {
    headers['x-api-key'] = config.anthropicKey
    headers['anthropic-version'] = '2023-06-01'
  } else {
    const bearer = config.deepseekKey || config.chatKey || config.token
    if (bearer) headers.Authorization = 'Bearer ' + bearer
  }
  const res = await send(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    redirect: 'error',
    signal,
  })
  if (!res.ok) {
    await res.body?.cancel()
    return failure(res.status)
  }
  // A custom endpoint may serve a login page or an unbounded stream.
  if (!res.body) return 'invalid'
  let size = 0
  let tooLarge = false
  const chunks = []
  for await (const chunk of res.body) {
    size += chunk.byteLength
    if (size > 65536) {
      tooLarge = true
      break
    }
    chunks.push(chunk)
  }
  if (tooLarge) {
    await res.body.cancel?.()
    return 'invalid'
  }
  let result
  try {
    result = JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    return 'invalid'
  }
  const nonempty = (value) => typeof value === 'string' && value.trim().length > 0
  const choice = result?.choices?.[0]
  const chatContent = choice?.message?.content
  const chatText = Array.isArray(chatContent)
    ? chatContent
        .filter((b) => b?.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('')
    : chatContent
  const completed = anthropic
    ? Array.isArray(result?.content) && result.content.some((b) => b?.type === 'text' && nonempty(b.text))
    : chat
      ? (choice?.finish_reason === 'stop' ||
          (!deepseek && choice?.finish_reason === 'end_turn') ||
          (chatApi && !choice?.finish_reason)) &&
        nonempty(chatText)
      : result?.status === 'completed' &&
        Array.isArray(result.output) &&
        result.output.some(
          (item) =>
            item?.type === 'message' &&
            Array.isArray(item.content) &&
            item.content.some((part) => part?.type === 'output_text' && nonempty(part.text)),
        )
  return completed ? 'text' : 'invalid'
}

// Validate the draft without accessing a saved connection, desktop, history, or microphone.
export async function probeConnection(input, { send = fetch, timeout = 12000 } = {}) {
  const config = draftConfig(input)
  const controller = new AbortController()
  const { signal } = controller
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    return await checkText(config, signal, send)
  } catch {
    if (signal.aborted) return 'timeout'
    return 'network'
  } finally {
    clearTimeout(timer)
  }
}
