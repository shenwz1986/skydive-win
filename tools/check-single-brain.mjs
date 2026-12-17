// Exercise the actual worklet, ASR, planner and canvas. No desktop control.
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { _electron } from 'playwright-core'
import { openPractice } from './launch-practice.mjs'
import { voiceEnvironment, voiceOptions, voiceProfile } from './voice-trial.mjs'
import { voiceIntent } from '../desktop/voice-intent.mjs'

const usage = [
  'node tools/check-single-brain.mjs --audio click-sunset.wav [--env .env --route vision|text]',
  '  [--brain single|dual] [--baseline | --plan-only | --continuous] [--sequence dusk,forest,star]',
  'Use a synthetic "Click Sunset" WAV with trailing silence and the installed local speech pack.',
  'Without --env this uses the offline text fixture. With --env, native DeepSeek Vision is the default.',
  'DeepSeek receives text and practice canvas images. Dual mode adds an independent visual check.',
  '--route text uses one text planner with practice control labels. Provider charges apply with --env.',
  'Vision runs continuously by default. --plan-only waits for the endpoint before acting.',
  '--baseline disables incremental planning. All trials use Fast speed.',
  '--sequence lists expected DOM targets in order (sea, dusk, forest, star, reset, title). Multi-step trials require --env.',
  'steps records each actual DOM click relative to the last audible packet and the interval since the previous click. A negative offset means speech was still in progress.',
  'ms reports elapsed times from the microphone button. timings reports individual app durations.',
  'fromFirstVoiceMs and fromLastVoiceMs measure from the first/last audible PCM packet received by Electron (10 ms packets, RMS >= 0.01). Negative values precede the packet.',
].join('\n')

const report = { route: 'mock', stage: 'arguments', ms: {}, timings: {} }
let app, server, profile, firstReceipt
function check(ok, stage) {
  if (!ok) {
    report.stage = stage
    throw Error()
  }
}

// Install a passive observer in the test process only. All trials use
// the 16 kHz worklet. Keep packet timing and counts, never samples or text.
async function meterAudio({ ipcMain, BrowserWindow }, url) {
  const target = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === url).webContents
  // The main process and renderer have different performance.now() origins.
  // Bracket a renderer timestamp and prefer the least contended round trip.
  async function sync() {
    let best
    for (let i = 0; i < 7; i++) {
      const before = performance.now()
      const renderer = await target.executeJavaScript('performance.now()')
      const after = performance.now()
      const rtt = after - before
      if (!best || rtt < best.rtt) best = { rtt, offset: (before + after) / 2 - renderer }
    }
    return best
  }
  const before = await sync()
  const pcm = { thresholdRms: 0.01, packets: 0, voicedPackets: 0 }
  const events = {}
  function observe(event, samples) {
    if (event.sender !== target || !(samples instanceof Float32Array) || !samples.length) return
    const now = performance.now()
    events.firstPcm ??= now
    events.lastPcm = now
    pcm.packets++
    pcm.packetMs ??= samples.length / 16
    let energy = 0
    for (const sample of samples) energy += sample * sample
    if (energy < samples.length * pcm.thresholdRms ** 2) return
    events.firstVoice ??= now
    events.lastVoice = now
    pcm.voicedPackets++
  }
  ipcMain.on('pcm', observe)
  return async (playbackMs = 0) => {
    // If a model reports done prematurely, keep listening through the end
    // of the recording. Otherwise the last packet would be truncated.
    if (playbackMs && events.firstPcm != null) {
      const remaining = events.firstPcm + playbackMs + 250 - performance.now()
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining))
    }
    ipcMain.off('pcm', observe)
    const after = await sync()
    const { offset, rtt } = before.rtt < after.rtt ? before : after
    pcm.syncRttMs = Number(rtt.toFixed(3))
    pcm.syncShiftMs = Number(Math.abs(after.offset - before.offset).toFixed(3))
    for (const name of Object.keys(events)) events[name] -= offset
    return { pcm, events }
  }
}

function addAudioMetrics({ pcm, events }, start, clicks, dispatches) {
  report.pcm = pcm
  const ms = report.ms
  for (const [name, time] of Object.entries(events)) ms[name] = time - start
  report.steps = clicks.map(({ target, time }, i) => ({
    target,
    dispatchFromLastVoiceMs:
      ms.lastVoice != null && dispatches[i] != null ? Math.round(dispatches[i] - ms.lastVoice) : null,
    fromLastVoiceMs: ms.lastVoice != null ? Math.round(time - ms.lastVoice) : null,
    intervalMs: i ? Math.round(time - clicks[i - 1].time) : null,
    beforeSpeechEnd: ms.lastVoice != null ? time < ms.lastVoice : null,
  }))
  report.clickedBeforeSpeechEnd = ms.lastVoice != null ? report.steps.some((s) => s.beforeSpeechEnd) : null
  // Subtract before rounding. In particular, no assumed ASR silence window
  // or microphone startup delay contributes to the end-of-speech latency.
  for (const origin of ['firstVoice', 'lastVoice']) {
    if (ms[origin] == null) continue
    const out = (report[origin === 'firstVoice' ? 'fromFirstVoiceMs' : 'fromLastVoiceMs'] = {})
    for (const name of ['firstPartial', 'preview', 'earlyRequest', 'endpoint', 'dispatch', 'click', 'done']) {
      if (ms[name] != null) out[name] = Math.round(ms[name] - ms[origin])
    }
  }
  for (const name of Object.keys(ms)) ms[name] = Math.round(ms[name])
}

async function fixture() {
  report.fixtureRequests = 0
  server = createServer(async (req, res) => {
    try {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      const { currentRequest, practiceCanvasControls: canvas } = JSON.parse(body.messages.at(-1).content)
      const intent = voiceIntent(currentRequest)
      if (
        req.url !== '/v1/chat/completions' ||
        req.headers.authorization !== 'Bearer fixture-only' ||
        body.model !== 'deepseek-v4.1-flash' ||
        intent?.target !== 'dusk' ||
        intent.gesture !== 'click' ||
        !canvas?.dusk ||
        !['sea', 'dusk'].includes(canvas.selected)
      )
        throw Error()
      firstReceipt ??= Date.now()
      report.fixtureRequests++
      const actions =
        canvas.selected === 'dusk'
          ? [{ name: 'done', text: 'Sunset is selected.' }]
          : [{ name: 'click', target: 'dusk' }]
      const choices = [{ finish_reason: 'stop', message: { content: JSON.stringify({ actions }) } }]
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices }))
    } catch {
      report.unexpectedRequest = true
      res.writeHead(400).end()
    }
  })
  await new Promise((ready, reject) => server.once('error', reject).listen(0, '127.0.0.1', ready))
  return { BASE_URL: 'http://127.0.0.1:' + server.address().port, AUTH_TOKEN: 'fixture-only' }
}

async function run(options) {
  const { audio, env, sequence = 'dusk' } = options
  const { route, brain, baseline, continuous } = voiceProfile(options)
  const expected = sequence.split(',').map((key) => key.trim())
  check(
    audio &&
      (env || sequence === 'dusk') &&
      expected.every((key) => ['sea', 'dusk', 'forest', 'star', 'reset', 'title'].includes(key)),
    'arguments',
  )
  report.route = env ? route : 'mock'
  report.brain = brain
  report.incremental = !baseline
  report.continuous = continuous
  report.expected = expected
  report.completed = false
  report.stage = 'audio fixture'
  const wave = await readFile(audio)
  check(
    wave.length > 44 && wave.toString('ascii', 0, 4) === 'RIFF' && wave.toString('ascii', 8, 12) === 'WAVE',
    'invalid WAV',
  )
  report.stage = 'configuration'
  const childEnv = voiceEnvironment(env, route)
  if (!env) Object.assign(childEnv, await fixture())
  profile = await mkdtemp(join(tmpdir(), 'skydive-single-brain-'))
  const flags = [
    '--user-data-dir=' + profile,
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + resolve(audio) + '%noloop',
  ]
  if (process.platform === 'darwin') flags.push('--use-mock-keychain')
  if (process.env.SKYDIVE_TEST_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const exe = process.env.SKYDIVE_TEST_EXECUTABLE
  report.stage = 'Electron launch'
  app = await _electron.launch({
    executablePath: exe || createRequire(import.meta.url)('electron'),
    args: exe ? flags : [...flags, '.'],
    env: childEnv,
    timeout: 30000,
  })
  app.on('console', (message) => {
    const match = /^timing ([a-zA-Z]+) (\d+)$/.exec(message.text())
    if (match) report.timings[match[1]] ??= Number(match[2])
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  const $ = (id) => page.locator('#' + id)
  await openPractice(page)
  await page.bringToFront()
  report.stage = 'practice setup'
  const boot = () => page.evaluate(() => window.sky.call('boot'))
  const before = await boot()
  check(!before.settings.desktop && before.voice, 'practice or speech pack unavailable')
  await $('config').press('Enter')
  check((await $('target').inputValue()) === 'lab', 'desktop mode blocked')
  await $('mode').selectOption(route === 'vision' ? 'deepseek' : 'vision')
  if (route === 'vision') await $('brain').selectOption(brain)
  await $('speed').selectOption('fast')
  await $('incremental').setChecked(!baseline)
  if (route === 'vision' && !baseline) await $('continuous').setChecked(continuous)
  await $('apply').press('Enter')
  await $('settings').waitFor({ state: 'hidden' })
  const { settings } = await boot()
  if (route === 'vision') check(settings.modelSlot === 'deepseek' && !settings.localOcr, 'vision profile')
  check(
    !settings.desktop &&
      settings.brain === brain &&
      settings.incremental === !baseline &&
      !!settings.continuous === continuous &&
      !settings.verifyGoal &&
      settings.speed === 'fast',
    'unexpected voice profile',
  )
  check((await page.locator('.poster').getAttribute('data-theme')) === 'sea', 'initial canvas')
  const playbackMs =
    continuous || expected.length > 1
      ? await page.evaluate(async (wav) => {
          const ctx = new OfflineAudioContext(1, 1, 16000)
          const data = Uint8Array.from(atob(wav), (c) => c.charCodeAt(0))
          return (await ctx.decodeAudioData(data.buffer)).duration * 1000
        }, wave.toString('base64'))
      : 0
  report.stage = 'PCM clock sync'
  const meter = await app.evaluateHandle(meterAudio, page.url())
  report.stage = 'speech'
  await page.evaluate(() => {
    const trace = (window.trace = { ms: {}, hits: [], dispatches: [], doneCount: 0 })
    let start
    const at = (name) => (trace.ms[name] ??= performance.now() - start)
    document.querySelector('#mic').addEventListener(
      'click',
      () => {
        trace.wallStart = Date.now()
        trace.start = start = performance.now()
      },
      { once: true, capture: true },
    )
    document.querySelector('#scene').addEventListener(
      'click',
      (event) => {
        const time = performance.now() - start
        trace.ms.click ??= time
        trace.hits.push({ target: event.target.closest('[data-target]')?.dataset.target ?? null, time })
      },
      true,
    )
    window.sky.listen((op, data) => {
      if (start === undefined) return
      if (op === 'transcript') at(data.final ? 'endpoint' : 'firstPartial')
      if (op === 'voiceStage' && data === 'planning') at('earlyRequest')
      if (op === 'voicePreview' && data.name === 'mark') at('preview')
      if (op === 'request' && data.op === 'perform' && data.value.action.name === 'click') {
        const time = performance.now() - start
        trace.ms.dispatch ??= time
        trace.dispatches.push(time)
        if (document.querySelector('#ink .preview')) trace.stalePreview = true
      }
      if (op === 'state' && data.phase === 'done') {
        at('done')
        trace.doneCount++
        trace.requests = data.report?.requests?.length
      }
      if (op === 'state' && data.phase === 'idle' && data.text) trace.interrupted = 'stopped'
      if (op === 'state' && ['error', 'paused', 'review'].includes(data.phase)) trace.interrupted = data.phase
    })
  })
  await $('mic').press('Enter')
  const finished = await page
    .waitForFunction(
      () =>
        window.trace.ms.done != null ||
        window.trace.interrupted ||
        ['error', 'review', 'paused'].includes(document.querySelector('#feedback').dataset.phase),
      null,
      { timeout: 60000 * Math.min(expected.length, 3) },
    )
    .then(
      () => true,
      () => false,
    )
  const measurement = await meter.evaluate((stop, duration) => stop(duration), playbackMs)
  await meter.dispose()
  const { wallStart, start, hits, dispatches, ...trace } = await page.evaluate(() => window.trace)
  Object.assign(report, trace)
  report.clicks = hits.length
  report.wrongTarget = hits.some(({ target }, i) => target !== expected[i])
  const ordered = hits.every(
    ({ time }, i) =>
      dispatches[i] <= time && (!i || hits[i - 1].time <= dispatches[i]) && time <= trace.ms.done,
  )
  addAudioMetrics(measurement, start, hits, dispatches)
  const ms = report.ms
  // The localhost fixture records when the POST actually arrives, including
  // in baseline mode where no pre-endpoint planning event is emitted.
  if (firstReceipt != null) ms.fixtureReceived = firstReceipt - wallStart
  check(
    finished && ms.done != null && report.doneCount === 1 && !report.interrupted,
    'speech or planner failed',
  )
  check(report.pcm.voicedPackets > 0 && Number.isFinite(ms.lastVoice), 'no audible PCM received')
  check(
    !report.stalePreview &&
      !report.wrongTarget &&
      hits.length === expected.length &&
      dispatches.length === hits.length,
    'unexpected canvas action',
  )
  check(
    ordered &&
      ms.lastVoice <= ms.done &&
      ms.endpoint <= ms.done &&
      (continuous || ms.endpoint <= ms.dispatch),
    'invalid speech or action order',
  )
  let theme = 'sea'
  let favorite = false
  for (const target of expected) {
    if (['sea', 'dusk', 'forest'].includes(target)) theme = target
    if (target === 'star') favorite = !favorite
    if (target === 'reset') {
      theme = 'sea'
      favorite = false
    }
  }
  check(
    (await page.locator('.poster').getAttribute('data-theme')) === theme &&
      (await $('star').getAttribute('aria-pressed')) === String(favorite) &&
      (await $('feedback').getAttribute('data-phase')) === 'done',
    'unexpected final canvas state',
  )
  if (baseline) {
    check(
      ms.preview == null && ms.earlyRequest == null && report.timings.earlyMatch == null,
      'unexpected early plan in baseline',
    )
  } else if (!continuous && sequence === 'dusk') {
    check(
      ms.firstPartial <= ms.preview && ms.preview <= ms.earlyRequest && ms.earlyRequest < ms.endpoint,
      'missing early plan',
    )
    check(report.timings.earlyMatch != null, 'draft not reused')
  }
  if (!env)
    check(
      !report.unexpectedRequest && report.fixtureRequests === (baseline ? 2 : 1),
      'unexpected model request count',
    )
  if ((await $('mic').getAttribute('aria-pressed')) === 'true') await $('mic').press('Enter')
  report.stage = 'passed'
  report.completed = true
}

try {
  const { values } = parseArgs({ options: voiceOptions })
  if (values.help) console.log(usage)
  else await run(values)
} catch {
  // Never forward launch errors, provider responses or transcribed content.
  if (report.stage === 'arguments') console.error(usage)
  process.exitCode = 1
} finally {
  await app?.close()
  server?.close()
  server?.closeAllConnections()
  if (profile) await rm(profile, { recursive: true, force: true })
  if (process.exitCode || report.stage === 'passed') console.log(JSON.stringify(report))
}
