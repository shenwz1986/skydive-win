import { randomUUID } from 'node:crypto'
import { discardErrorBody } from './action-stream.mjs'

export const DEFAULT_JEV_URL = 'https://api.typesafe.ai/v1/systemone'
export const DEFAULT_JEV_MODEL = 'jev-latest'
export const isJevModel = (model) => /(?:^|[^a-z0-9])jev(?:$|[^a-z])/i.test(model ?? '')

const unit = (n) => Number.isFinite(n) && n >= 0 && n <= 1
const nonempty = (s) => typeof s === 'string' && s.trim().length > 0
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function jevState(text, image) {
  let state = text
  // The shared decision interface serializes structured observations as JSON.
  if (text && typeof text !== 'string') throw Error('Jev 输入无效')
  if (text?.trimStart().startsWith('{')) {
    try {
      state = JSON.parse(text)
    } catch {
      // Plain text can also begin with a brace.
    }
  }
  if (!image) {
    if (!nonempty(text)) throw Error('Jev 需要文字或截图')
    return { state }
  }
  const match = typeof image === 'string' && /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image)
  if (!match || match[2].length % 4 || Buffer.byteLength(match[2], 'base64') > 16 * 1024 * 1024)
    throw Error('Jev 需要有效的 PNG 或 JPEG 截图')

  // TypeSafe expands asset references anywhere inside a string, including OCR text.
  const id = randomUUID()
  return {
    state: { ...(object(state) ? state : { text }), screenshot: id },
    assets: { [id]: { type: 'image', format: match[1], data_base64: match[2] } },
  }
}

function jevQuestions(questions, allowBox) {
  if (!Array.isArray(questions) || !questions.length) throw Error('Jev 缺少判断问题')
  const batch = Object.create(null)
  for (const q of questions) {
    if (!nonempty(q?.name) || !nonempty(q.instructions) || Object.hasOwn(batch, q.name))
      throw Error('Jev 问题无效或重名')
    if (q.type === 'bbox') {
      if (!allowBox || (q.image != null && q.image !== 0)) continue
      const visible = q.name + '_visible'
      if (Object.hasOwn(batch, visible)) throw Error('Jev 问题重名')
      // A Box always has edges, even for absent targets. Ask about presence separately.
      batch[q.name] = { type: 'box', instructions: 'In the `screenshot`: ' + q.instructions }
      batch[visible] = {
        type: 'noul',
        instructions: 'Is exactly one matching target clearly visible in the `screenshot` for this request? ' + q.instructions,
      }
      continue
    }
    if (q.type !== 'choice' || !Array.isArray(q.choices) || q.choices.length < 2 || q.choices.length > 255)
      throw Error('Jev 需要 2 到 255 个选项')
    const criteria = Object.create(null)
    for (const option of q.choices) {
      if (!nonempty(option?.value) || Object.hasOwn(criteria, option.value)) throw Error('Jev 选项无效或重复')
      criteria[option.value] = option.description ?? null
    }
    batch[q.name] = { type: 'choice', instructions: q.instructions, criteria }
  }
  return batch
}

function readBox(name, answer, visible) {
  const { left, top, right, bottom } = answer?.box ?? {}
  const bbox = [left, top, right, bottom]
  if (visible?.type !== 'noul' || !unit(visible.noul) || visible.noul < 0.9 ||
      answer?.type !== 'box' || !unit(answer.confidence) ||
      !bbox.every(unit) || left >= right || top >= bottom) return null
  return {
    name, type: 'bbox', bbox, point: [(left + right) / 2, (top + bottom) / 2], confidence: answer.confidence,
  }
}

function readChoice(name, criteria, answer) {
  const { type, choice, probabilities: scores } = answer ?? {}
  const values = Object.keys(criteria)
  if (type !== 'choice' || typeof choice !== 'string' || !Object.hasOwn(criteria, choice) ||
      !object(scores) || Object.keys(scores).length !== values.length) return null
  const probabilities = values.map((value) => ({ value, probability: scores[value] }))
  if (probabilities.some(({ probability }) => !unit(probability) || probability > scores[choice]) ||
      Math.abs(probabilities.reduce((sum, p) => sum + p.probability, 0) - 1) > 0.001) return null
  return { name, type, choice, probabilities }
}

// OCR and native vision share the same official transport. No base URL,
// planner key or redirect can change where the TypeSafe key is sent.
export function officialJev({ typesafeKey, jevModel }) {
  if (!nonempty(typesafeKey)) return null
  return {
    name: 'TypeSafe', endpoint: new URL(DEFAULT_JEV_URL).origin, model: jevModel || DEFAULT_JEV_MODEL,
    post: (init, send) => send(DEFAULT_JEV_URL, {
      ...init, headers: { ...init.headers, Authorization: 'Bearer ' + typesafeKey.trim() },
    }),
  }
}

export async function requestJev(client, payload, signal, send = fetch) {
  signal?.throwIfAborted()
  const body = JSON.stringify({ model: client.model, ...payload })
  if (Buffer.byteLength(body) > 32 * 1024 * 1024) throw Error('Jev 请求过大')
  const headers = { 'Content-Type': 'application/json' }
  if (payload.assets) headers['TypeSafe-Danger-Zone-Images'] = 'true'
  const timeout = AbortSignal.timeout(30000)
  const limit = signal ? AbortSignal.any([signal, timeout]) : timeout
  let res, data
  try {
    res = await client.post({ method: 'POST', headers, body, redirect: 'error', signal: limit }, send)
    if (res.ok) data = await res.json()
    else void discardErrorBody(res)
  } catch {
    limit.throwIfAborted()
    throw Error('TypeSafe Jev 连接失败或响应无效')
  }
  limit.throwIfAborted()
  if (!res.ok) throw Error(`TypeSafe Jev 请求失败 (HTTP ${res.status})`)
  if (!object(data?.answers)) throw Error('TypeSafe Jev 返回了无效响应')
  return data
}

export async function queryJev(client, { image, text, questions }, signal, send = fetch) {
  signal?.throwIfAborted()
  const batch = jevQuestions(questions, image && !/^jev-1\.13(?:\.|$)/.test(client.model))
  if (!Object.keys(batch).length) return { answers: [], usage: undefined }
  const data = await requestJev(client, { ...jevState(text, image), questions: batch }, signal, send)
  const answers = []
  for (const [name, q] of Object.entries(batch)) {
    if (q.type === 'noul') continue
    const answer = data.answers[name]
    const result = q.type === 'box'
      ? readBox(name, answer, data.answers[name + '_visible'])
      : readChoice(name, q.criteria, answer)
    if (result) answers.push(result)
  }
  return { answers, usage: data.usage }
}
