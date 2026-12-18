#!/usr/bin/env node
// Explicit read-only macOS AX probe & synthetic scenario runner.
// Never invokes a model, moves the mouse, modifies AXManualAccessibility,
// or prints raw UI text, window titles, or page content.
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { createAxCollector } from '../desktop/ax.mjs'
import { createMacAxReader, macAxApi } from '../desktop/ax-macos.mjs'
import { makeFakeAxApi } from './ax-test-helpers.mjs'

function parseArgs(argv) {
  const opts = {
    syntheticOnly: false,
    liveOnly: false,
    apps: ['Google Chrome', 'Finder', 'System Settings'],
    pid: null,
    runs: 5,
    budgetMs: 150,
    allowMainWindow: true,
    verifyHitTest: true,
    expectTargets: [],
    sentinel: '',
    contentTopOffset: 0,
    area: null,
    saveBinding: '',
    checkBinding: '',
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--synthetic-only') opts.syntheticOnly = true
    else if (a === '--live-only') opts.liveOnly = true
    else if (a === '--no-hit-test') opts.verifyHitTest = false
    else if (a === '--strict-focused-only') opts.allowMainWindow = false
    else if (a === '--pid') {
      opts.pid = Number(argv[++i])
      if (!Number.isSafeInteger(opts.pid) || opts.pid <= 0) throw Error('Expected --pid <positive integer>')
    } else if (a === '--apps' && argv[i + 1]) opts.apps = argv[++i].split(',').map((s) => s.trim()).filter(Boolean)
    else if (a === '--runs' && argv[i + 1]) opts.runs = Math.max(1, Number(argv[++i]))
    else if (a === '--budget' && argv[i + 1]) opts.budgetMs = Math.max(15, Number(argv[++i]))
    else if (a === '--area') {
      const parts = (argv[++i] ?? '').split(',').map((s) => s.trim() ? Number(s) : NaN)
      const [x, y, width, height] = parts
      if (parts.length !== 4 || !parts.every(Number.isFinite) || width <= 0 || height <= 0)
        throw Error('Expected --area x,y,width,height')
      opts.area = { x, y, width, height }
    } else if (a === '--expect-targets' && argv[i + 1]) {
      opts.expectTargets = argv[++i].split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    } else if (a === '--sentinel' && argv[i + 1]) opts.sentinel = argv[++i]
    else if (a === '--content-top-offset' && argv[i + 1]) opts.contentTopOffset = Math.max(0, Number(argv[++i]))
    else if (a === '--save-binding' && argv[i + 1]) opts.saveBinding = argv[++i]
    else if (a === '--check-binding' && argv[i + 1]) opts.checkBinding = argv[++i]
    else throw Error('Unknown probe option or missing argument')
  }
  return opts
}

function percentile(values, p) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] * 100) / 100
}

function findPidByName(name) {
  try {
    const out = execFileSync('pgrep', ['-x', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    const first = Number(out.split('\n')[0])
    return Number.isInteger(first) && first > 0 ? first : null
  } catch {
    return null
  }
}

function readAppVersion(pid) {
  try {
    const comm = execFileSync('ps', ['-o', 'comm=', '-p', String(pid)], { encoding: 'utf8' }).trim()
    const idx = comm.indexOf('.app/')
    if (idx < 0) return null
    const plist = comm.slice(0, idx + 4) + '/Contents/Info.plist'
    const shortVer = execFileSync('defaults', ['read', plist, 'CFBundleShortVersionString'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return shortVer || null
  } catch {
    return null
  }
}

async function runSyntheticSuite() {
  const results = []
  const SENTINEL = 'SENTINEL_SECRET_9911'

  // 1. Permission denied
  {
    const api = makeFakeAxApi({ trusted: false, pid: 4242 })
    const r = createMacAxReader(api).snapshot({ pid: 4242, area: { x: 0, y: 0, width: 1000, height: 700 } })
    results.push({
      scenario: 'permission_denied',
      passed: !r.ok && r.reason === 'permission_denied' && api.activeRefs === 0,
      reason: r.reason,
      elapsedMs: r.stats.elapsedMs,
    })
  }

  // 2. Password subrole, half-clipped, moving panel, duplicate rows, same-PID two windows
  {
    const nodes = new Map([
      ['app', { AXRole: 'AXApplication' }],
      [
        'win1',
        {
          cgWinId: 101,
          AXRole: 'AXWindow',
          rect: { x: 0, y: 0, width: 1000, height: 700 },
          children: ['grpProfile', 'grpBilling', 'pwd', 'halfClipped', 'panelCovered', 'dupRowA', 'dupRowB'],
        },
      ],
      ['grpProfile', { parent: 'win1', window: 'win1', AXRole: 'AXGroup', AXTitle: 'Profile', rect: { x: 20, y: 20, width: 400, height: 120 }, children: ['btnSave1'] }],
      ['btnSave1', { parent: 'grpProfile', window: 'win1', AXRole: 'AXButton', AXTitle: 'Save', AXIdentifier: 'save-btn', AXEnabled: true, rect: { x: 40, y: 50, width: 80, height: 30 } }],
      ['grpBilling', { parent: 'win1', window: 'win1', AXRole: 'AXGroup', AXTitle: 'Billing', rect: { x: 20, y: 160, width: 400, height: 120 }, children: ['btnSave2'] }],
      ['btnSave2', { parent: 'grpBilling', window: 'win1', AXRole: 'AXButton', AXTitle: 'Save', AXEnabled: true, rect: { x: 40, y: 190, width: 80, height: 30 } }],
      ['pwd', { parent: 'win1', window: 'win1', AXRole: 'AXTextField', AXSubrole: 'AXSecureTextField', AXTitle: SENTINEL, AXValue: SENTINEL, AXEnabled: true, rect: { x: 40, y: 300, width: 200, height: 30 } }],
      ['halfClipped', { parent: 'win1', window: 'win1', AXRole: 'AXButton', AXTitle: SENTINEL + '_CLIPPED', AXEnabled: true, rect: { x: 960, y: 50, width: 80, height: 30 } }],
      ['panelCovered', { parent: 'win1', window: 'win1', AXRole: 'AXButton', AXTitle: SENTINEL + '_PANEL', AXEnabled: true, rect: { x: 500, y: 50, width: 80, height: 30 } }],
      ['dupRowA', { parent: 'win1', window: 'win1', AXRole: 'AXButton', AXTitle: 'Delete', AXEnabled: true, rect: { x: 40, y: 400, width: 80, height: 30 } }],
      ['dupRowB', { parent: 'win1', window: 'win1', AXRole: 'AXButton', AXTitle: 'Delete', AXEnabled: true, rect: { x: 40, y: 450, width: 80, height: 30 } }],
    ])
    const windows = [
      { id: 101, pid: 4242, layer: 0, alpha: 1, rect: { x: 0, y: 0, width: 1000, height: 700 } },
      { id: 102, pid: 4242, layer: 0, alpha: 1, rect: { x: 100, y: 100, width: 800, height: 500 } },
    ]
    const hitMap = new Map([
      ['80,65', 'btnSave1'],
      ['80,205', 'btnSave2'],
    ])
    const api = makeFakeAxApi({ pid: 4242, windows, nodes, rootId: 'win1', hitMap })
    const reader = createMacAxReader(api)
    const snap = reader.snapshot({
      pid: 4242,
      area: { x: 0, y: 0, width: 1000, height: 700 },
      panels: [
        { x: 480, y: 40, width: 120, height: 50 },
        { x: 520, y: 40, width: 120, height: 50 },
      ],
    })
    const serialized = JSON.stringify(snap)
    const hit1 = snap.ok
      ? reader.hitTest({
          binding: snap.observation.bindings.c1,
          point: { x: 80, y: 65 },
          area: { x: 0, y: 0, width: 1000, height: 700 },
        })
      : { ok: false }
    // Verify same nativeId fails if parent context changes.
    nodes.get('grpProfile').AXTitle = 'Other'
    const hitCtxChanged = snap.ok
      ? reader.hitTest({
          binding: snap.observation.bindings.c1,
          point: { x: 80, y: 65 },
          area: { x: 0, y: 0, width: 1000, height: 700 },
        })
      : { ok: true }
    results.push({
      scenario: 'core_filters_and_same_pid_two_windows',
      passed:
        snap.ok &&
        snap.observation.windowId === '4242:101' &&
        snap.observation.candidates.length === 2 &&
        snap.observation.protectedRects.length === 1 &&
        snap.stats.skippedClipped === 1 &&
        snap.stats.skippedOccluded === 1 &&
        snap.stats.skippedAmbiguous === 2 &&
        !serialized.includes(SENTINEL) &&
        hit1.ok &&
        !hitCtxChanged.ok &&
        hitCtxChanged.reason === 'context_mismatch' &&
        api.activeRefs === 0,
      exported: snap.stats.exported,
      protectedCount: snap.stats.protectedCount,
      skippedAmbiguous: snap.stats.skippedAmbiguous,
      elapsedMs: snap.stats.elapsedMs,
    })
  }

  // 3. Canvas-only window (no actionable AX controls)
  {
    const nodes = new Map([
      ['app', { AXRole: 'AXApplication' }],
      ['win1', { cgWinId: 201, AXRole: 'AXWindow', rect: { x: 0, y: 0, width: 800, height: 600 }, children: ['cvs'] }],
      ['cvs', { parent: 'win1', window: 'win1', AXRole: 'AXImage', rect: { x: 0, y: 0, width: 800, height: 600 } }],
    ])
    const api = makeFakeAxApi({
      pid: 4242,
      windows: [{ id: 201, pid: 4242, layer: 0, alpha: 1, rect: { x: 0, y: 0, width: 800, height: 600 } }],
      nodes,
      rootId: 'win1',
    })
    const snap = createMacAxReader(api).snapshot({ pid: 4242, area: { x: 0, y: 0, width: 800, height: 600 } })
    results.push({
      scenario: 'canvas_no_ax',
      passed: snap.ok && snap.observation.candidates.length === 0 && api.activeRefs === 0,
      exported: snap.stats.exported,
      elapsedMs: snap.stats.elapsedMs,
    })
  }

  // 4. Worker timeout, stall-skip, late-drop, recovery & clean close
  {
    let spawned = 0
    class FakeWorker extends EventEmitter {
      constructor() {
        super()
        spawned++
      }
      postMessage(msg) {
        if (msg.type === 'close') {
          setImmediate(() => this.emit('exit', 0))
          return
        }
        const delay = msg.request?.slow ? 80 : 5
        setTimeout(() => {
          this.emit('message', {
            id: msg.id,
            result: { ok: true, observation: { observationId: 'obs-' + msg.id, candidates: [] }, stats: { elapsedMs: delay } },
          })
        }, delay)
      }
      terminate() {
        this.emit('exit', 0)
        return Promise.resolve(0)
      }
    }
    const collector = createAxCollector({ platform: 'darwin', WorkerType: FakeWorker, defaultBudgetMs: 30 })
    const rTimeout = await collector.snapshot({ slow: true, budgetMs: 25 })
    const rStalled = await collector.snapshot({ slow: false, budgetMs: 50 })
    await new Promise((r) => setTimeout(r, 90))
    const rRecovered = await collector.snapshot({ slow: false, budgetMs: 50 })
    const ac = new AbortController()
    const pAbort = collector.snapshot({ slow: true, budgetMs: 100 }, ac.signal)
    ac.abort()
    const rAbort = await pAbort
    await collector.close()
    results.push({
      scenario: 'worker_timeout_stall_recovery_abort_exit',
      passed:
        !rTimeout.ok &&
        rTimeout.reason === 'timeout' &&
        !rStalled.ok &&
        rStalled.reason === 'collector_stalled' &&
        rRecovered.ok &&
        !rAbort.ok &&
        rAbort.reason === 'aborted' &&
        spawned === 1 &&
        collector.status().closed,
      spawnedWorkers: spawned,
    })
  }

  return results
}

async function probeLiveApp({ name, pid, api, collector, opts }) {
  if (!pid) return { app: name, running: false, ok: false, reason: 'not_running' }
  const appVersion = readAppVersion(pid)
  const onScreen = api.onScreenWindows()
  const normalWins = onScreen.filter((w) => w.layer === 0 && w.alpha > 0.05 && w.rect.width >= 50 && w.rect.height >= 50)
  const frontmostLayer0 = normalWins[0] ?? null
  const wins = normalWins.filter((w) => w.pid === pid)
  if (!wins.length) {
    return { app: name, appVersion, running: true, onScreenWindows: 0, ok: false, reason: 'no_onscreen_window' }
  }
  const targetWin = wins[0]
  const area = opts.area ?? targetWin.rect
  const isFrontmost = frontmostLayer0?.pid === pid && frontmostLayer0?.id === targetWin.id

  const timings = []
  let last = null
  let sentinelLeaked = opts.sentinel ? false : undefined
  let okCount = 0
  const reasons = {}

  for (let i = 0; i < opts.runs; i++) {
    const res = await collector.snapshot({
      pid,
      excludePid: process.pid,
      area,
      budgetMs: opts.budgetMs,
      allowMainWindow: opts.allowMainWindow,
    })
    if (opts.sentinel && JSON.stringify(res).includes(opts.sentinel)) sentinelLeaked = true
    last = res
    timings.push(res.stats?.totalMs ?? res.stats?.elapsedMs ?? 0)
    if (res.ok) okCount++
    else reasons[res.reason] = (reasons[res.reason] ?? 0) + 1
  }

  const bindings = last?.ok ? last.observation.bindings : {}
  const candidates = last?.ok ? last.observation.candidates : []

  // Anonymous hit-test over ALL exported candidates (no raw text emitted).
  let hitChecked = 0
  let hitMatched = 0
  const hitFailReasons = {}
  const hitMatchedIds = new Set()
  if (opts.verifyHitTest && candidates.length > 0) {
    for (const c of candidates) {
      const binding = bindings[c.id]
      const pt = {
        x: Math.round(binding.rawRect.x + binding.rawRect.width / 2),
        y: Math.round(binding.rawRect.y + binding.rawRect.height / 2),
      }
      const ht = await collector.hitTest({ binding, point: pt, area, budgetMs: opts.budgetMs })
      hitChecked++
      if (ht.ok && ht.matched) {
        hitMatched++
        hitMatchedIds.add(c.id)
      } else {
        hitFailReasons[ht.reason] = (hitFailReasons[ht.reason] ?? 0) + 1
      }
    }
  }

  // Optional predetermined target check (anonymous counts only, never prints labels).
  let expectedCheck
  if (opts.expectTargets.length > 0) {
    let found = 0
    let matched = 0
    for (const expected of opts.expectTargets) {
      const hit = candidates.find((c) => c.name.toLowerCase().includes(expected))
      if (hit) {
        found++
        if (hitMatchedIds.has(hit.id)) matched++
      }
    }
    expectedCheck = { expectedCount: opts.expectTargets.length, foundCount: found, hitMatchedCount: matched }
  }

  // Optional toolbar vs content split for browser windows.
  let regionSplit
  if (opts.contentTopOffset > 0 && last?.ok) {
    const splitY = area.y + opts.contentTopOffset
    let toolbarExported = 0
    let toolbarHit = 0
    let contentExported = 0
    let contentHit = 0
    for (const c of candidates) {
      const cy = bindings[c.id].rawRect.y + bindings[c.id].rawRect.height / 2
      if (cy < splitY) {
        toolbarExported++
        if (hitMatchedIds.has(c.id)) toolbarHit++
      } else {
        contentExported++
        if (hitMatchedIds.has(c.id)) contentHit++
      }
    }
    regionSplit = {
      contentTopOffset: opts.contentTopOffset,
      toolbar: { exported: toolbarExported, hitMatched: toolbarHit },
      content: { exported: contentExported, hitMatched: contentHit },
    }
  }

  // Optional save/cross-window verification of a binding to a local temp file (never printed).
  if (opts.saveBinding && last?.ok && candidates.length > 0) {
    const chosenId = candidates.find((c) => hitMatchedIds.has(c.id))?.id ?? candidates[0].id
    const chosen = bindings[chosenId]
    writeFileSync(
      opts.saveBinding,
      JSON.stringify({
        windowId: last.observation.windowId,
        binding: chosen,
        area,
        preSwitchHitMatched: hitMatchedIds.has(chosenId),
      }),
      { mode: 0o600, flag: 'wx' },
    )
  }
  let crossWindowCheck
  if (opts.checkBinding) {
    const saved = JSON.parse(readFileSync(opts.checkBinding, 'utf8'))
    const pt = {
      x: Math.round(saved.binding.rawRect.x + saved.binding.rawRect.width / 2),
      y: Math.round(saved.binding.rawRect.y + saved.binding.rawRect.height / 2),
    }
    // Always revalidate against the binding's original authorized area (never widen scope or substitute B's rect).
    const ht = await collector.hitTest({ binding: saved.binding, point: pt, area: saved.area, budgetMs: opts.budgetMs })
    crossWindowCheck = {
      distinctWindowId: Boolean(last?.ok && last.observation.windowId !== saved.windowId),
      preSwitchHitMatched: Boolean(saved.preSwitchHitMatched),
      oldBindingRejected: !ht.ok,
      oldBindingReason: ht.reason ?? null,
      rejectedByFocusChange: !ht.ok && ht.reason === 'window_changed',
    }
  }

  // Anonymous role breakdown (counts only).
  const roleCounts = {}
  for (const c of candidates) roleCounts[c.role] = (roleCounts[c.role] ?? 0) + 1

  return {
    app: name,
    appVersion,
    running: true,
    isFrontmost,
    onScreenWindows: wins.length,
    samePidMultiWindow: wins.length > 1,
    runs: opts.runs,
    okCount,
    coldMs: timings[0] ?? null,
    warmP50Ms: percentile(timings.slice(1), 50),
    warmP95Ms: percentile(timings.slice(1), 95),
    windowIdPresent: Boolean(last?.observation?.windowId),
    roleCounts,
    stats: last?.stats ?? null,
    hitTest: opts.verifyHitTest ? { checked: hitChecked, matched: hitMatched, failReasons: hitFailReasons } : undefined,
    expectedCheck,
    regionSplit,
    sentinelLeaked,
    crossWindowCheck,
    reasons: Object.keys(reasons).length ? reasons : undefined,
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const report = { platform: process.platform, arch: process.arch, budgetMs: opts.budgetMs }

  if (!opts.liveOnly) {
    report.synthetic = await runSyntheticSuite()
  }

  if (!opts.syntheticOnly) {
    if (process.platform !== 'darwin') {
      report.live = { skipped: true, reason: 'requires_darwin' }
    } else {
      const api = macAxApi()
      const trusted = api.isTrusted()
      const collector = createAxCollector({ platform: 'darwin', defaultBudgetMs: opts.budgetMs })
      try {
        report.live = { trusted, targets: [] }
        if (!trusted) {
          report.live.reason = 'permission_denied'
        } else if (opts.pid) {
          report.live.targets.push(await probeLiveApp({ name: `pid:${opts.pid}`, pid: opts.pid, api, collector, opts }))
        } else {
          for (const app of opts.apps) {
            const pid = findPidByName(app)
            report.live.targets.push(await probeLiveApp({ name: app, pid, api, collector, opts }))
          }
        }
      } finally {
        await collector.close()
        api.close()
      }
    }
  }

  console.log(JSON.stringify(report, null, 2))
  if (report.synthetic?.some((s) => !s.passed)) process.exitCode = 1
}

main().catch((err) => {
  console.error(err?.message || String(err))
  process.exitCode = 1
})
