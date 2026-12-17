// Offline replay: node tools/benchmark-speech.mjs command.wav another.wav
// Only initialization uses a wall clock. Endpoint positions are lengths of PCM
// already delivered to the recognizer, quantized by the desktop's 20 ms frames.
import { execFileSync } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Speech, endpointSilence } from '../desktop/speech.mjs'

const sampleRate = 16000
const frameSamples = sampleRate / 50
const silenceSamples = 2 * sampleRate
const pcmMs = (samples) => (samples * 1000) / sampleRate

function decodeFile(path) {
  // Only allow the already-open input on stdin. Even playlists can't fetch URLs.
  const fd = openSync(path, 'r')
  try {
    const bytes = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        '-protocol_whitelist',
        'pipe',
        '-i',
        'pipe:0',
        '-map',
        '0:a:0',
        '-ac',
        '1',
        '-ar',
        String(sampleRate),
        '-f',
        'f32le',
        'pipe:1',
      ],
      { stdio: [fd, 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 },
    )
    if (!bytes.length || bytes.length % 4) throw Error('Invalid or empty PCM: ' + basename(path))
    return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  } finally {
    closeSync(fd)
  }
}

function makeRunner(speed, create) {
  let consumed, finals, pending
  const start = performance.now()
  const speech = create(speed, (text, final) => {
    pending = final ? '' : text
    if (final) finals.push({ text, pcmSamples: consumed, pcmMs: pcmMs(consumed) })
  })
  const initMs = Math.round(performance.now() - start)
  function run(pcm) {
    if (finals) speech.reset()
    finals = []
    pending = ''
    for (let offset = 0; offset < pcm.length; offset += frameSamples) {
      consumed = Math.min(offset + frameSamples, pcm.length)
      speech.push(pcm.subarray(offset, consumed))
    }
    return { finals, pending }
  }
  return { run, initMs, silenceMs: Math.round(endpointSilence(speed) * 1000) }
}

function createSpeech(speed, onText) {
  return new Speech(process.env.SKYDIVE_ASR_DIR, onText, speed)
}

export function compareSpeech(paths, { decode = decodeFile, create = createSpeech } = {}) {
  if (!paths.length) throw Error('Usage: node tools/benchmark-speech.mjs FILE [FILE ...]')
  const normal = makeRunner('normal', create)
  const fast = makeRunner('fast', create)
  const files = paths.map((path) => {
    const source = decode(path)
    const pcm = new Float32Array(source.length + silenceSamples)
    pcm.set(source)
    const a = normal.run(pcm)
    const b = fast.run(pcm)
    // Do not report a speedup if faster endpointing changed or split a command.
    const matched =
      a.finals.length > 0 &&
      !a.pending &&
      !b.pending &&
      a.finals.length === b.finals.length &&
      a.finals.every(({ text }, i) => text === b.finals[i].text)
    return {
      file: basename(path),
      sourceSamples: source.length,
      normal: a,
      fast: b,
      matched,
      firstEndpointSavedPcmMs: matched ? a.finals[0].pcmMs - b.finals[0].pcmMs : null,
    }
  })
  return {
    sampleRate,
    frameMs: pcmMs(frameSamples),
    appendedSilenceMs: pcmMs(silenceSamples),
    // The second initializer can reuse cached modules and model files.
    initialization: [
      { speed: 'normal', initMs: normal.initMs, silenceMs: normal.silenceMs },
      { speed: 'fast', initMs: fast.initMs, silenceMs: fast.silenceMs },
    ],
    files,
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(JSON.stringify(compareSpeech(process.argv.slice(2)), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
