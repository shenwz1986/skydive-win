// Optional, uncut Xvfb recording. The audio is the very same fixture played to
// the microphone, synchronized to its scheduled start on the host wall clock.
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join, resolve } from 'node:path'

export async function record(profile, { width, height }, options) {
  const env = {}
  for (const name of ['DISPLAY', 'PATH', 'XAUTHORITY', 'LD_LIBRARY_PATH'])
    if (process.env[name]) env[name] = process.env[name]
  const temp = join(profile, 'screen.mkv')
  const recorder = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'info',
      '-f',
      'x11grab',
      '-draw_mouse',
      '1',
      '-video_size',
      width + 'x' + height,
      '-framerate',
      '24',
      '-i',
      env.DISPLAY,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '20',
      '-threads',
      '2',
      '-pix_fmt',
      'yuv420p',
      '-an',
      temp,
    ],
    { env, stdio: ['pipe', 'ignore', 'pipe'] },
  )
  recorder.stdin.on('error', () => {})
  const closed = new Promise((resolve) => {
    recorder.once('close', (code) => resolve(code === 0))
    recorder.once('error', () => resolve(false))
  })
  let epoch
  const ready = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 8500)
    const done = (success) => {
      clearTimeout(timer)
      resolve(success)
    }
    closed.then(() => done(false))
    let log = ''
    recorder.stderr.setEncoding('utf8')
    recorder.stderr.on('data', (chunk) => {
      log = (log + chunk).slice(-4096)
      const match = /start: (\d+\.\d+)/.exec(log)
      if (match) epoch = Math.round(Number(match[1]) * 1000)
      if (log.includes('Output #0')) done(epoch && Math.abs(Date.now() - epoch) < 10000)
    })
  })
  if (!ready) {
    recorder.kill('SIGKILL')
    await closed
    throw Error('Unable to capture Xvfb with ffmpeg')
  }
  return async function finish(start) {
    recorder.stdin.end('q\n')
    const timer = setTimeout(() => recorder.kill('SIGKILL'), 9000)
    const ok = await closed
    clearTimeout(timer)
    if (!ok || !start || start < epoch) return null
    const offsetMs = start - epoch
    await promisify(execFile)(
      'ffmpeg',
      [
        '-nostdin',
        '-loglevel',
        'error',
        '-n',
        '-i',
        temp,
        '-i',
        resolve(options.audio),
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-af',
        'adelay=' + offsetMs + ':all=1',
        '-c:a',
        'aac',
        '-movflags',
        '+faststart',
        resolve(options.record),
      ],
      { env, timeout: 40000 },
    )
    return { audioOffsetMs: offsetMs }
  }
}
