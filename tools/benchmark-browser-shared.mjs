import { createRequire } from 'node:module'
import { _electron } from 'playwright-core'
import { voiceEnvironment } from './voice-trial.mjs'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'

export const xdo = (...args) =>
  execFileSync('xdotool', args.map(String), {
    timeout: 3000,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

export async function privateDisplay(report, check) {
  report.stage = 'private Xvfb required'
  const display = process.env.DISPLAY
  check(
    process.platform === 'linux' &&
      process.getuid() > 0 &&
      process.geteuid() > 0 &&
      /^:[0-9]+$/.test(display) &&
      display === process.env.SKYDIVE_PRIVATE_XVFB,
    report.stage,
  )
  const pid = (await readFile('/tmp/.X' + display.slice(1) + '-lock', 'utf8')).trim()
  check(/^\d+$/.test(pid), report.stage)
  const proc = '/proc/' + pid
  const name = (await readFile(proc + '/comm', 'utf8')).trim()
  const args = (await readFile(proc + '/cmdline', 'utf8')).split('\0')
  check(
    ['Xvfb', 'Xvfb-local'].includes(name) &&
      args.includes(display) &&
      (await stat(proc)).uid === process.getuid(),
    report.stage,
  )
  check(/^\d+ \d+$/.test(xdo('getdisplaygeometry')), 'display unavailable')
  const visible = spawnSync('xdotool', ['search', '--onlyvisible', '--name', '.'], {
    timeout: 3000,
    encoding: 'utf8',
  })
  check(visible.status === 1 && !visible.stdout.trim() && !visible.stderr.trim(), 'nonempty Xvfb')
}

// Observe packets passively in the main process. The same host wall clock
// timestamps the IPC receipt, the review UI and the actual fixture click.
export function observeAudio({ ipcMain, BrowserWindow }, url) {
  const sender = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === url).webContents
  const audio = { packets: 0, voiced: 0 }
  const listen = (event, samples) => {
    if (event.sender !== sender || !(samples instanceof Float32Array)) return
    audio.packets++
    let energy = 0
    for (const sample of samples) energy += sample * sample
    if (!samples.length || energy < samples.length * 0.01 ** 2) return
    audio.voiced++
    audio.lastVoice = Date.now()
    audio.firstVoice ??= audio.lastVoice
  }
  ipcMain.on('pcm', listen)
  return () => {
    ipcMain.off('pcm', listen)
    return audio
  }
}
// Replace only microphone acquisition. Screen capture, AudioWorklet and local ASR stay intact.
export async function injectAudio(wav) {
  const trace = (window.trace = { times: {}, reviews: [], dispatches: [], results: 0 })
  const at = (key) => (trace.times[key] ??= Date.now())
  if (wav) await installAudio(wav)
  async function installAudio(wav) {
    const ctx = new AudioContext({ sampleRate: 16000 })
    const source = ctx.createBufferSource()
    source.buffer = await ctx.decodeAudioData(Uint8Array.from(atob(wav), (c) => c.charCodeAt(0)).buffer)
    if (source.buffer.duration > 30) throw Error()
    source.onended = () => {
      trace.audioEnded = true
    }
    const dest = ctx.createMediaStreamDestination()
    source.connect(dest)
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async (constraints) => {
        if (!constraints.audio || constraints.video || trace.opened) throw Error()
        trace.opened = true
        return dest.stream
      },
    })
    window.playFixture = async () => {
      await ctx.resume()
      trace.playing = true
      trace.audioStart = Date.now() + 100
      source.start(ctx.currentTime + 0.1)
    }
  }
  window.sky.listen((op, data) => {
    // Entering desktop mode first resets the session and emits a nonempty idle state.
    if (!trace.playing) return
    if (op === 'transcript') at(data.final ? 'endpoint' : 'firstPartial')
    if (op === 'voiceStage' && data === 'planning') at('earlyRequest')
    if (op === 'voiceStage' && data === 'located') at('earlyTarget')
    if (op === 'error') trace.result = 'error'
    if (op !== 'state') return
    if (data.phase === 'review') {
      at('proposal')
      const match = /^点击 \((\d{1,4}), (\d{1,4})\)$/.exec(data.text)
      trace.reviews.push({
        proposal: Date.now(),
        id: data.id,
        countdown: data.countdownMs,
        point: match ? { x: +match[1], y: +match[2] } : null,
      })
    }
    if (data.phase === 'running' && data.kind === 'click') {
      at('dispatch')
      trace.dispatches.push(Date.now())
    }
    if (['done', 'error', 'paused'].includes(data.phase) || (data.phase === 'idle' && data.text)) {
      trace.results++
      trace.result = data.phase
      trace.reason = [
        '目标已变化',
        '未能确认目标变化',
        '界面已变化',
        '指令未确认',
        '独立定位失败',
        '未观察到界面变化',
        '语音步骤尚未就绪',
        '屏幕帧已过期',
        '视觉核验未完成',
        '两次定位不一致',
        '快脑定位与计划不一致',
        '无法确认目标已完成',
        '已点击一次',
        '指令已更改',
        '无法确认目标窗口',
        '检测到连续重复',
        '没有听清',
        '操作与当前语音步骤不符',
      ].find((reason) => data.text?.startsWith(reason))
      trace.requests = data.report?.requests?.length
      at('result')
    }
  })
}

export async function readWave(audio, check) {
  check((await stat(audio)).size < 6_000_000, 'WAV too large')
  const wav = await readFile(audio)
  check(wav.toString('ascii', 0, 4) === 'RIFF' && wav.toString('ascii', 8, 12) === 'WAVE', 'invalid WAV')
  return wav
}

export async function launchAgent(env, profile, report) {
  report.stage = 'configuration'
  const childEnv = { ...voiceEnvironment(env, 'vision', report.decider), XDG_SESSION_TYPE: 'x11' }
  const flags = [
    '--user-data-dir=' + profile,
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--ozone-platform=x11',
    '--autoplay-policy=no-user-gesture-required',
  ]
  if (process.env.SKYDIVE_TEST_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const exe = process.env.SKYDIVE_TEST_EXECUTABLE
  report.stage = 'Electron launch'
  return _electron.launch({
    executablePath: exe || createRequire(import.meta.url)('electron'),
    args: exe ? flags : [...flags, '.'],
    env: childEnv,
    timeout: 30000,
  })
}
