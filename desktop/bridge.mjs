import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { action } from '../src/actions.mjs'

const MAX_BODY = 64 * 1024
export const overlayActions = new Set(['mark', 'arrow', 'draw', 'clear'])

function digest(value) {
  return createHash('sha256').update(String(value)).digest()
}

function authorized(req, expected) {
  const header = req.headers.authorization || ''
  if (!header.startsWith('Bearer ')) return false
  return timingSafeEqual(digest(header.slice(7)), expected)
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let failed = false
    req.on('data', (chunk) => {
      if (failed) return
      size += chunk.length
      if (size > MAX_BODY) {
        failed = true
        const err = Error('Request body too large')
        err.status = 413
        reject(err)
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (failed) return
      if (!chunks.length) return resolve({})
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(Error('Expected a JSON object body'))
        }
        resolve(parsed)
      } catch {
        reject(Error('Invalid JSON body'))
      }
    })
    req.on('error', (err) => {
      if (!failed) reject(err)
    })
  })
}

function send(res, status, payload) {
  if (res.headersSent || res.destroyed) return
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

export function startBridge({
  port = 0,
  token,
  host = '127.0.0.1',
  status,
  observe,
  annotate,
  act,
  submit,
  stop,
}) {
  if (!['127.0.0.1', '::1'].includes(host)) throw Error('Bridge must bind to a loopback address')
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Bridge port must be 0..65535')
  if (typeof token !== 'string' || !token.trim()) throw Error('Bridge token is required')
  const expected = digest(token.trim())

  const server = createServer(async (req, res) => {
    if (!authorized(req, expected)) return send(res, 401, { error: 'Unauthorized' })
    const ac = new AbortController()
    res.on('close', () => {
      if (!res.writableEnded) ac.abort(Error('Client disconnected'))
    })
    try {
      const path = new URL(req.url || '/', 'http://127.0.0.1').pathname
      if (req.method === 'GET' && path === '/v1/status') {
        return send(res, 200, { ok: true, ...(await status?.()) })
      }
      if (req.method === 'GET' && path === '/v1/observe') {
        const image = await observe(ac.signal)
        return send(res, 200, { ok: true, image })
      }
      if (req.method === 'POST' && path === '/v1/annotate') {
        const body = await readJson(req)
        const raw = Array.isArray(body.actions) ? body.actions : [body.action ?? body]
        if (!raw.length || raw.length > 8) return send(res, 400, { error: 'Expected 1 to 8 visual actions' })
        const list = raw.map(action)
        if (list.some((a) => !overlayActions.has(a.name))) {
          return send(res, 400, { error: 'Only mark, arrow, draw and clear actions are allowed' })
        }
        for (const item of list) await annotate(item)
        return send(res, 200, { ok: true, count: list.length })
      }
      if (req.method === 'POST' && path === '/v1/act') {
        const body = await readJson(req)
        if (body.actions !== undefined && body.command !== undefined)
          return send(res, 400, { error: 'Provide either actions or command, not both' })
        if (typeof body.command === 'string' && body.command.trim()) {
          if (!submit) return send(res, 400, { error: 'Command submission is unavailable on this bridge' })
          const state = await submit(body.command.trim())
          return send(res, 200, { ok: true, command: body.command.trim(), state })
        }
        if (!Array.isArray(body.actions) || !body.actions.length || body.actions.length > 8) {
          return send(res, 400, { error: 'Expected 1 to 8 actions or a command string' })
        }
        const list = body.actions.map(action)
        const state = await act(list, typeof body.goal === 'string' ? body.goal : 'MCP action')
        return send(res, 200, { ok: true, count: list.length, state })
      }
      if (req.method === 'POST' && path === '/v1/stop') {
        const body = await readJson(req)
        await stop({ clear: body.clear !== false })
        return send(res, 200, { ok: true })
      }
      return send(res, 404, { error: 'Not found' })
    } catch (e) {
      return send(res, e?.status || 400, { error: e?.message || 'Bridge request failed' })
    }
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      const addr = server.address()
      resolve({
        server,
        port: typeof addr === 'object' && addr ? addr.port : port,
        close: () => new Promise((done) => server.close(() => done())),
      })
    })
  })
}
