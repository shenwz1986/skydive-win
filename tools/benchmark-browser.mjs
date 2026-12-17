// Real, reviewed X11 input. Use a fresh private Xvfb and a synthetic WAV only.
import { access, constants, lstat, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { toPoint } from '../src/actions.mjs'
import { summarize } from './benchmark-browser-results.mjs'
import { voiceDeciders } from './voice-trial.mjs'
import { parseArgs } from 'node:util'
import {
  openBrowser,
  expectedSteps,
  measure,
  verifyDestination,
  browserEvents,
  watchBrowser,
} from './benchmark-browser-targets.mjs'
import {
  xdo,
  privateDisplay,
  injectAudio,
  observeAudio,
  readWave,
  launchAgent,
} from './benchmark-browser-shared.mjs'

const usage = [
  'SKYDIVE_PRIVATE_XVFB=$DISPLAY node tools/benchmark-browser.mjs --browser /path/to/chrome',
  '  --task todos|settings [--site /path/to/todomvc] [--zoom 0..3] [--sequence Active,Completed,All]',
  '  --probe | --env .env (--audio synthetic.wav | --typed) --brain single|dual [--record demo.mp4] [--prelocate]',
  '  --typed submits only the selected navigation sequence without a microphone. No recording or prelocation.',
  '  --disturbance clock|refresh|dialog is limited to typed TodoMVC trials on the local snapshot.',
  '  With --brain dual, optionally use --decider valen|jev|decisions|proxy|jev-proxy|planner (default planner).',
  '  Source only: proxy / jev-proxy use BASE_URL and AUTH_TOKEN. Installed apps use jev with a TypeSafe key.',
  '  The selected decider also receives screenshots and text. Credentials come only from --env.',
  'With --prelocate, opening the microphone sends a screenshot before speech begins.',
  'Requires non-root Linux, an empty private Xvfb (e.g. 1440x900), compositor, xdotool and a speech pack.',
  'Speak “Click Active then click Completed then click All” in the WAV; settings uses Appearance, Performance, Languages.',
  'Simulated approval is restricted to correct in-order clicks. Negative click offsets mean before the last voiced PCM packet.',
  'The probe opens only a clean Chromium profile. Other trials send screenshots and text to DeepSeek.',
  'API charges apply. Optional ffmpeg recording includes the entire private test desktop and the synthetic WAV.',
].join('\n')
const report = { stage: 'arguments', timings: {}, completed: false }
let scene
const stage = (value) => {
  report.stage = value
}
function check(ok, reason) {
  if (!ok) {
    stage(reason)
    throw Error()
  }
}
async function run(options) {
  const { task = 'todos', browser, site, sequence, probe, env, audio, brain = 'single', zoom = '2' } = options
  const decider = options.decider ?? 'planner'
  check(
    browser &&
      /^[0-3]$/.test(zoom) &&
      (!site || task === 'todos') &&
      ['single', 'dual'].includes(brain) &&
      voiceDeciders.includes(decider) &&
      (options.decider === undefined || (!probe && brain === 'dual')) &&
      (!options.disturbance ||
        (options.typed &&
          site &&
          task === 'todos' &&
          ['clock', 'refresh', 'dialog'].includes(options.disturbance))) &&
      (probe
        ? !options.typed
        : env && (options.typed ? !audio && !options.record && !options.prelocate : audio)),
    'arguments',
  )
  const steps = expectedSteps(task, sequence)
  const settings = { ...options, brain, decider, task, zoom: Number(zoom) }
  Object.assign(report, {
    task,
    brain,
    decider,
    input: options.typed ? 'typed' : 'voice',
    disturbance: options.disturbance,
    sequence: steps.map((s) => s.label),
    source:
      task === 'settings'
        ? 'chrome://settings/'
        : site
          ? 'TodoMVC snapshot'
          : 'https://demo.playwright.dev/todomvc/',
  })
  await privateDisplay(report, check)
  scene = await openBrowser(settings, steps, { xdo, check, stage })
  report.browser = scene.context.browser()?.version()
  report.origin = scene.origin
  report.bounds = scene.bounds
  if (probe) {
    stage('target visibility')
    report.targets = []
    for (const step of steps) {
      const target = await measure(scene, step)
      report.targets.push(target)
      check(target.onTarget && target.focus, 'unreachable navigation target')
    }
    report.probe = true
    stage('ready')
    return
  }
  await trial(settings)
}

async function launchDesktop(page, options) {
  stage('desktop setup')
  const prelocate = (report.prelocate = !!options.prelocate)
  const ready = await page.evaluate(async () => {
    const boot = await window.sky.call('boot')
    return !boot.settings.desktop && boot.voice
  })
  check(ready, 'speech pack unavailable')
  await page.locator(options.brain === 'single' ? '#brainSingle' : '#brainDual').click()
  await page.locator('#launchPrelocate').setChecked(prelocate)
  await page.locator('#launchStart').click()
  await page.waitForSelector('body.desktop')
  const settings = await page.evaluate(async () => (await window.sky.call('boot')).settings)
  check(
    settings?.desktop &&
      settings.modelSlot === 'deepseek' &&
      settings.mode === 'vision' &&
      settings.brain === options.brain &&
      !!settings.fastDecision === (options.decider !== 'planner') &&
      settings.incremental &&
      settings.continuous &&
      settings.speed === 'fast' &&
      !!settings.prelocate === prelocate &&
      !settings.countdown &&
      !settings.fastClicks &&
      !settings.localOcr &&
      !settings.verifyGoal &&
      !settings.guide,
    'unexpected desktop profile',
  )
  await page.waitForTimeout(350)
  xdo('windowfocus', '--sync', scene.id)
  await page.waitForTimeout(100)
}

// Exercise real compositor updates on disposable TodoMVC only. Keep
// rejected proposals in the trace. They never count as dispatches.
async function disturb(page, kind) {
  stage('waiting for desktop observation')
  const waitForTiming = async (key) => {
    const until = Date.now() + 5000
    while (!report.timings[key]?.length && Date.now() < until) await page.waitForTimeout(15)
    check(report.timings[key]?.length, 'missing ' + key)
  }
  await waitForTiming('capture')
  if (kind === 'dialog') {
    await page.waitForFunction(() => window.trace.reviews.length || window.trace.result)
    check(
      await page.evaluate(() => !window.trace.result && window.trace.reviews.length === 1),
      'missing initial review',
    )
  }
  stage('disturbance')
  const start = Date.now()
  if (kind === 'clock') {
    await scene.page.evaluate(() => {
      const clock = document.createElement('div')
      clock.style.cssText = 'position:fixed;top:0;left:0;font:14px monospace;background:white;color:black'
      document.body.append(clock)
      let i = 0
      setInterval(() => {
        clock.textContent = '12:00:' + String(i++ % 60).padStart(2, '0')
      }, 60)
    })
    return
  }
  if (kind === 'refresh') {
    check((await browserEvents(scene)).length === 0, 'unexpected click before reload')
    await scene.page.reload({ waitUntil: 'domcontentloaded' })
    await scene.page.evaluate(watchBrowser)
    await scene.page.locator('.todoapp').evaluate((el) => {
      document.body.style.backgroundColor = '#d1e3fa'
      el.style.transform = 'translateY(-60px)'
    })
  } else {
    await scene.page.evaluate(() => {
      const dialog = document.createElement('dialog')
      dialog.id = 'test-dialog'
      dialog.style.cssText = 'width:65vw;height:72vh;background:#263346;color:white'
      dialog.textContent = 'Refreshing the task list'
      document.body.append(dialog)
      dialog.showModal()
    })
  }
  await waitForTiming('planInterrupted')
  report.interruptionMs = Date.now() - start
  if (kind === 'dialog') {
    await scene.page.evaluate(() => document.getElementById('test-dialog').remove())
    const oldId = await page.evaluate(() => window.trace.reviews[0].id)
    check(
      await page.evaluate((id) => {
        const t = window.trace
        if (t.dispatches.length || t.reviews[0].approval) return false
        t.retired = id
        return true
      }, oldId),
      'obsolete dispatch',
    )
    report.retired = 1
  }
  check((await browserEvents(scene)).length === 0, 'unexpected click before replan')
}

async function review(page, i) {
  stage('awaiting review')
  const index = i + (report.retired ?? 0)
  await page.waitForFunction((i) => window.trace.reviews.length > i || window.trace.result, index, {
    timeout: i ? 55000 : 85000,
  })
  const trace = await page.evaluate(() => window.trace)
  check(
    trace.reviews.length === index + 1 && !trace.result && trace.reviews[index].id !== trace.retired,
    'no proposal',
  )
  stage('approval')
  const step = scene.steps[i]
  const { point, id, countdown } = trace.reviews[index]
  const pixel = point && toPoint(point, scene.bounds)
  const { label, box, onTarget, focus } = await measure(scene, step, pixel)
  report.steps.push({ label: step.label, proposal: pixel, target: box })
  const prior = await browserEvents(scene)
  // Reject any unexpected proposal, even if its location is close to the right link.
  const valid = !!(
    pixel &&
    point.x <= 1000 &&
    point.y <= 1000 &&
    countdown === 0 &&
    label === step.label &&
    onTarget &&
    focus &&
    Number(xdo('getwindowfocus')) === scene.id &&
    pixel.x >= box.x + 1 &&
    pixel.x < box.x + box.width - 1 &&
    pixel.y >= box.y + 1 &&
    pixel.y < box.y + box.height - 1 &&
    scene.context.pages().length === 1 &&
    prior.length === i &&
    prior.every((e, j) => e.trusted && e.target === scene.steps[j].label)
  )
  const approved = await page.evaluate(
    async ({ id, i, index, accept }) => {
      const t = window.trace
      if (
        t.result ||
        t.reviews.length !== index + 1 ||
        t.reviews[index].id !== id ||
        t.dispatches.length !== i ||
        t.reviews[index].approval ||
        document.querySelector('#review').hidden
      )
        return false
      if (accept) {
        t.reviews[index].approval = Date.now()
        t.times.approval ??= t.reviews[index].approval
      }
      await window.sky.call('review', { id, accept })
      return accept
    },
    { id, i, index, accept: valid },
  )
  check(approved, 'invalid or off-target proposal')
  stage('real browser click')
  // A fast target request can fall back to a second planner read after approval.
  const timeout = report.decider === 'planner' ? 3500 : 10000
  await scene.page.waitForFunction((i) => window.observedClicks?.length > i, i, { timeout })
  const events = await browserEvents(scene)
  check(
    events.length === i + 1 && events[i].trusted && events[i].target === step.label,
    'wrong browser target',
  )
  stage('browser destination')
  const end = Date.now() + 1500
  do {
    if (await verifyDestination(scene, step)) return Date.now()
    await scene.page.waitForTimeout(20)
  } while (Date.now() < end)
  check(false, 'wrong browser state')
}

async function trial(options) {
  if (options.record) {
    stage('new MP4 output required')
    check(/\.mp4$/i.test(options.record), report.stage)
    await access(dirname(options.record), constants.W_OK)
    const exists = await lstat(options.record).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    check(!exists, report.stage)
  }
  stage('audio')
  const wav = options.typed ? null : await readWave(options.audio, check)
  const profile = await mkdtemp(join(tmpdir(), 'skydive-browser-'))
  let app, page, meter, recording
  report.steps = []
  const verified = []
  try {
    app = await launchAgent(options.env, profile, report)
    app.on('console', (message) => {
      const match = /^timing ([a-zA-Z]+) (-?\d+(?:\.\d+)?)$/.exec(message.text())
      if (match) (report.timings[match[1]] ??= []).push(Number(match[2]))
    })
    page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    await page.waitForSelector('body[data-ready=yes]')
    await page.evaluate(injectAudio, wav?.toString('base64'))
    meter = await app.evaluateHandle(observeAudio, page.url())
    await launchDesktop(page, options)
    if (options.record) {
      stage('start recording')
      const { record } = await import('./benchmark-browser-video.mjs')
      recording = await record(profile, scene.bounds, options)
    }
    if (!options.typed) {
      stage('open microphone')
      await page.evaluate(() => document.querySelector('#mic').click())
      await page.waitForSelector('#mic[aria-pressed="true"]', { timeout: 25000 })
    }
    check(Number(xdo('getwindowfocus')) === scene.id, 'browser focus')
    if (options.typed) {
      stage('submit')
      const command = report.sequence.map((label) => 'Click ' + label).join(' then ')
      await page.evaluate((command) => {
        window.trace.playing = true
        window.trace.submitted = Date.now()
        return window.sky.call('submit', command)
      }, command)
    } else await page.evaluate(() => window.playFixture())
    if (options.disturbance) await disturb(page, options.disturbance)
    for (let i = 0; i < scene.steps.length; i++) verified.push(await review(page, i))

    const expectedReviews = scene.steps.length + (report.retired ?? 0)
    stage('awaiting result')
    await page.waitForFunction(
      (n) => window.trace.result || window.trace.reviews.length > n,
      expectedReviews,
      { timeout: 55000 },
    )
    check(
      await page.evaluate((n) => window.trace.reviews.length === n, expectedReviews),
      'additional proposal',
    )
    if (options.disturbance === 'clock')
      check(!report.timings.planInterrupted?.length, 'unrelated clock interrupted plan')
    check(await verifyDestination(scene, scene.steps.at(-1)), 'final state changed')
    stage('checked')
  } finally {
    try {
      if (meter) {
        if (!options.typed && (await page.evaluate(() => window.trace.playing && !window.trace.audioEnded)))
          await page.waitForFunction(() => window.trace.audioEnded, null, { timeout: 31500 }).catch(() => {})
        await page.waitForTimeout(180)
        const trace = await page.evaluate(() => window.trace)
        summarize(report, await meter.evaluate((stop) => stop()), trace, await browserEvents(scene), verified)
        if (recording) {
          const finish = recording
          recording = null
          report.recording = await finish(trace.audioStart).catch(() => null)
          if (!report.recording) process.exitCode = 1
        }
      }
    } finally {
      if (recording) await recording().catch(() => {})
      await app?.close().catch(() => {})
      await rm(profile, { recursive: true, force: true }).catch(() => {})
    }
  }
}

let showUsage = false
try {
  const args = parseArgs({
    options: {
      task: { type: 'string' },
      browser: { type: 'string' },
      site: { type: 'string' },
      sequence: { type: 'string' },
      probe: { type: 'boolean' },
      env: { type: 'string' },
      audio: { type: 'string' },
      typed: { type: 'boolean' },
      disturbance: { type: 'string' },
      brain: { type: 'string' },
      decider: { type: 'string' },
      zoom: { type: 'string' },
      prelocate: { type: 'boolean' },
      record: { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  showUsage = !!args.values.help
  if (showUsage) console.log(usage)
  else await run(args.values)
} catch {
  if (report.stage === 'arguments') console.error(usage)
} finally {
  await scene?.context.close().catch(() => {})
  if (!showUsage) {
    console.log(JSON.stringify(report))
    if (!report.completed && !report.probe) process.exitCode = 1
  }
}
