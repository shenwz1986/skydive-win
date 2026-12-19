// Windows UI Automation bridge. A persistent Windows PowerShell helper reads
// the control tree through .NET UIAutomationClient; the Node side keeps the
// protocol, timeouts and the pure click-snapping rules testable without UIA.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const HELPER_PATH = fileURLToPath(new URL('./uia-helper.ps1', import.meta.url))
const DEFAULT_BUDGET_MS = 1600
const COLD_START_GRACE_MS = 1500

// Only controls whose whole purpose is activation are snapped to their center.
// Edits, sliders, documents, scroll containers and custom canvases are left
// alone so a precise click inside them is never moved.
export const UIA_SNAP_ROLES = new Set([
  'Button',
  'SplitButton',
  'Hyperlink',
  'MenuItem',
  'TabItem',
  'CheckBox',
  'RadioButton',
  'ListItem',
  'TreeItem',
  'ComboBox',
])

export const UIA_POINTER_ROLES = UIA_SNAP_ROLES

function finiteRect(r) {
  return (
    !!r &&
    Number.isFinite(r.x) &&
    Number.isFinite(r.y) &&
    Number.isFinite(r.width) &&
    Number.isFinite(r.height) &&
    r.width > 0 &&
    r.height > 0
  )
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
}

// Return the control center for a normalized click when the click is on (or
// within a small tolerance of) an activation-only UIA control. The tolerance is
// deliberately tiny (<= 10 DIP, and <= 35% of the control's shorter side).
export function snapObservationPoint(observation, point, area) {
  if (!observation || !Array.isArray(observation.candidates) || !area) return null
  if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return null
  const px = area.x + (point.x / 1000) * (area.width - 1)
  const py = area.y + (point.y / 1000) * (area.height - 1)
  let best = null
  for (const c of observation.candidates) {
    if (!c || !UIA_SNAP_ROLES.has(c.role) || c.disabled === true) continue
    const r = observation.bindings?.[c.id]?.rawRect
    if (!finiteRect(r)) continue
    const dx = Math.max(r.x - px, 0, px - (r.x + r.width))
    const dy = Math.max(r.y - py, 0, py - (r.y + r.height))
    const distance = Math.hypot(dx, dy)
    const tolerance = Math.min(10, Math.max(3, Math.min(r.width, r.height) * 0.35))
    if (distance > tolerance) continue
    const size = r.width * r.height
    if (best && (size > best.size || (size === best.size && distance >= best.distance))) continue
    best = {
      x: c.x,
      y: c.y,
      width: c.width,
      height: c.height,
      id: c.id,
      name: c.name,
      role: c.role,
      inside: distance === 0,
      distance: Math.round(distance * 10) / 10,
      size,
    }
  }
  if (!best) return null
  return {
    x: best.x,
    y: best.y,
    id: best.id,
    name: best.name,
    role: best.role,
    inside: best.inside,
    distance: best.distance,
  }
}

function powershellPath(env = process.env) {
  const root = env.SystemRoot || env.windir
  if (root) {
    const candidate = `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    if (existsSync(candidate)) return candidate
  }
  return 'powershell.exe'
}

export function createWindowsUiaCollector({
  platform = process.platform,
  helperPath = HELPER_PATH,
  powershell = powershellPath(),
  scriptArgs = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', helperPath],
  spawnImpl = spawn,
  defaultBudgetMs = DEFAULT_BUDGET_MS,
  coldStartGraceMs = COLD_START_GRACE_MS,
  now = () => performance.now(),
} = {}) {
  const supported = platform === 'win32'
  let child = null
  let ready = false
  let starting = null
  let warmed = false
  let closed = false
  let nextId = 1
  let stderrText = ''
  let buffer = ''
  const pending = new Map()
  let closePromise = null
  let lastError = null

  function round(n) {
    return Math.round(n * 10) / 10
  }

  function failAll(reason, detail) {
    for (const entry of [...pending.values()]) {
      entry.resolve({ ok: false, reason, ...(detail ? { error: detail } : {}), stats: { elapsedMs: round(now() - entry.startedAt) } })
    }
  }

  function killChild(reason = 'helper_exit') {
    const old = child
    child = null
    ready = false
    starting = null
    lastError = lastError ?? reason
    failAll(reason)
    try {
      old?.kill?.()
    } catch {}
  }

  function attach(w) {
    w.stdout.setEncoding('utf8')
    w.stdout.on('data', (chunk) => {
      buffer += chunk
      for (;;) {
        const i = buffer.indexOf('\n')
        if (i < 0) break
        const line = buffer.slice(0, i).replace(/\r$/, '')
        buffer = buffer.slice(i + 1)
        if (!line.trim()) continue
        let msg
        try {
          msg = JSON.parse(line)
        } catch {
          continue
        }
        if (!msg || typeof msg !== 'object') continue
        if (msg.ready === true) {
          if (msg.ok === false) {
            lastError = msg.reason || 'uia_unavailable'
            if (child === w) killChild(lastError)
          } else {
            ready = true
            warmed = true
          }
          continue
        }
        const entry = pending.get(msg.id)
        if (!entry) continue
        entry.resolve(msg)
      }
    })
    w.stderr.setEncoding('utf8')
    w.stderr.on('data', (chunk) => {
      stderrText = (stderrText + chunk).slice(-4000)
    })
    w.on('error', (err) => {
      lastError = err?.message || 'helper_error'
      if (child === w) killChild('helper_error')
    })
    w.on('exit', () => {
      if (child === w) killChild('helper_exit')
    })
  }

  function ensureStarted(budgetMs) {
    if (closed || !supported) return Promise.resolve(false)
    if (child && ready) return Promise.resolve(true)
    if (starting) return starting
    const w = spawnImpl(powershell, scriptArgs, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, SKYDIVE_UIA_HELPER: '1' },
    })
    child = w
    ready = false
    buffer = ''
    stderrText = ''
    let settled = false
    starting = new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        lastError = 'helper_start_timeout'
        if (child === w) killChild('helper_start_timeout')
        resolve(false)
      }, Math.max(200, budgetMs))
      const check = () => {
        if (settled) return
        if (ready) {
          settled = true
          clearTimeout(timer)
          resolve(true)
          return
        }
        if (child !== w) {
          settled = true
          clearTimeout(timer)
          resolve(false)
          return
        }
        setTimeout(check, 25)
      }
      check()
    }).finally(() => {
      starting = null
    })
    attach(w)
    return starting
  }

  async function request(type, body, signal, budgetOverride) {
    if (closed) return { ok: false, reason: 'closed', stats: { elapsedMs: 0 } }
    if (!supported) return { ok: false, reason: 'unsupported_platform', stats: { elapsedMs: 0 } }
    if (signal?.aborted) return { ok: false, reason: 'aborted', stats: { elapsedMs: 0 } }
    if (pending.size) return { ok: false, reason: 'busy', stats: { elapsedMs: 0 } }
    const startedAt = now()
    const budget = Math.max(
      30,
      budgetOverride != null ? budgetOverride : defaultBudgetMs + (warmed ? 0 : coldStartGraceMs),
    )
    const deadline = startedAt + budget
    const started = await ensureStarted(Math.max(100, Math.min(budget, 2500)))
    if (!started || !child || !ready) {
      return { ok: false, reason: lastError || 'helper_unavailable', stats: { elapsedMs: round(now() - startedAt) } }
    }
    const remaining = deadline - now()
    if (remaining <= 15) return { ok: false, reason: 'timeout', stats: { elapsedMs: round(now() - startedAt) } }
    const id = String(nextId++)
    return new Promise((resolve) => {
      const entry = { id, signal, startedAt, timer: null, settled: false, onAbort: null }
      entry.resolve = (result) => {
        if (entry.settled) return
        entry.settled = true
        pending.delete(id)
        clearTimeout(entry.timer)
        try {
          entry.signal?.removeEventListener?.('abort', entry.onAbort)
        } catch {}
        const stats = { ...(result.stats || {}), totalMs: round(now() - startedAt) }
        resolve({ ...result, stats })
      }
      pending.set(id, entry)
      entry.timer = setTimeout(() => {
        if (entry.settled) return
        lastError = 'timeout'
        const w = child
        child = null
        ready = false
        starting = null
        try {
          w?.kill?.()
        } catch {}
        entry.resolve({ ok: false, reason: 'timeout', stats: { elapsedMs: round(now() - startedAt), budgetExceeded: true } })
      }, Math.max(20, remaining))
      entry.onAbort = () => {
        entry.resolve({ ok: false, reason: 'aborted', stats: { elapsedMs: round(now() - startedAt) } })
      }
      if (signal) signal.addEventListener('abort', entry.onAbort, { once: true })
      try {
        child.stdin.write(JSON.stringify({ id, type, request: body ?? {} }) + '\n')
      } catch {
        entry.resolve({ ok: false, reason: 'helper_write_failed', stats: { elapsedMs: round(now() - startedAt) } })
      }
    })
  }

  return {
    backend: 'uia',
    warmup() {
      if (closed || !supported) return false
      if (child && ready) return true
      void ensureStarted(3000)
      return true
    },
    async snapshot(body = {}, signal) {
      const r = await request('snapshot', body, signal, body.budgetMs)
      if (!r.ok) return r
      return { ok: true, observation: r.observation, stats: r.stats, ...(r.reason ? { reason: r.reason } : {}) }
    },
    async hitTest(body = {}, signal) {
      const r = await request('hitTest', body, signal, body.budgetMs)
      return { ok: r.ok === true, matched: r.matched === true, ...(r.reason ? { reason: r.reason } : {}), ...(r.error ? { error: r.error } : {}), stats: r.stats }
    },
    async pointer(body = {}, signal) {
      const r = await request('pointer', body, signal, body.budgetMs)
      if (!r.ok) return { ok: false, matched: false, ...(r.reason ? { reason: r.reason } : {}), ...(r.debug ? { debug: r.debug } : {}), stats: r.stats }
      const { id: _id, ok: _ok, matched: _matched, stats, ...control } = r
      return { ok: true, matched: r.matched === true, control, stats }
    },
    status() {
      return { active: Boolean(child), ready, busy: pending.size > 0, warmed, closed, supported, lastError, stderr: stderrText.slice(-500) }
    },
    close() {
      if (closePromise) return closePromise
      closed = true
      const w = child
      child = null
      ready = false
      starting = null
      failAll('closed')
      closePromise = new Promise((resolve) => {
        if (!w) return resolve()
        let done = false
        const finish = () => {
          if (done) return
          done = true
          resolve()
        }
        try {
          w.stdin.write(JSON.stringify({ type: 'shutdown' }) + '\n')
          w.stdin.end()
        } catch {}
        const timer = setTimeout(() => {
          try {
            w.kill()
          } catch {}
          finish()
        }, 250)
        timer.unref?.()
        w.once('exit', finish)
      })
      return closePromise
    },
  }
}
