import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { modelName } from '../desktop/speech.mjs'
import { installVoice, resolveTarCommand } from '../tools/voice-install.mjs'

test('resolveTarCommand selects System32\\tar.exe on Windows when present and falls back safely', () => {
  assert.equal(
    resolveTarCommand({
      platform: 'win32',
      env: { SystemRoot: 'C:\\Windows' },
      exists: (file) => file === 'C:\\Windows\\System32\\tar.exe',
    }),
    'C:\\Windows\\System32\\tar.exe',
  )

  assert.equal(
    resolveTarCommand({
      platform: 'win32',
      env: { windir: 'D:\\Win' },
      exists: (file) => file === 'D:\\Win\\System32\\tar.exe',
    }),
    'D:\\Win\\System32\\tar.exe',
  )

  assert.equal(
    resolveTarCommand({
      platform: 'win32',
      env: { SystemRoot: 'C:\\Windows' },
      exists: () => false,
    }),
    'tar',
  )

  let probed = false
  for (const platform of ['linux', 'darwin']) {
    assert.equal(
      resolveTarCommand({
        platform,
        env: { SystemRoot: 'C:\\Windows' },
        exists: () => {
          probed = true
          return true
        },
      }),
      'tar',
    )
  }
  assert.equal(probed, false)
})

test('installVoice verifies the built-in download, selects the system tar and hides its window', async () => {
  const payload = Buffer.from('mock-voice-archive')
  const sha = createHash('sha256').update(payload).digest('hex')

  for (const [platform, expectedTar] of [
    ['win32', 'C:\\Windows\\System32\\tar.exe'],
    ['linux', 'tar'],
  ]) {
    const root = mkdtempSync(join(tmpdir(), 'skydive-voice-test-'))
    try {
      const target = join(root, modelName)
      const calls = []
      const exec = (cmd, args, options) => {
        calls.push({ cmd, args, options })
        const dest = args[args.indexOf('-C') + 1]
        const extracted = join(dest, modelName)
        mkdirSync(extracted, { recursive: true })
        writeFileSync(join(extracted, 'tokens.txt'), 'a\n')
        writeFileSync(join(extracted, 'encoder.onnx'), '')
        writeFileSync(join(extracted, 'decoder.onnx'), '')
        writeFileSync(join(extracted, 'joiner.onnx'), '')
      }

      const envFile = join(root, '.env')
      writeFileSync(envFile, 'SKYDIVE_VOICE_URL=https://downloads.example/pack.tar.bz2\n')
      const urls = []
      const installed = await installVoice({
        exec,
        envFile,
        fetchImpl: async (url) => {
          urls.push(String(url))
          return new Response(payload)
        },
        platform,
        env: { SystemRoot: 'C:\\Windows' },
        exists: (file) => file === 'C:\\Windows\\System32\\tar.exe',
        home: root,
        target,
        expectedSha256: sha,
        log: () => {},
      })

      assert.equal(installed, true)
      assert.equal(existsSync(join(target, 'tokens.txt')), true)
      assert.deepEqual(urls, ['https://downloads.example/pack.tar.bz2'])
      assert.equal(calls.length, 1)
      assert.equal(calls[0].cmd, expectedTar)
      assert.equal(calls[0].options.windowsHide, true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
})

test('corrupt downloads and offline archives never reach extraction', async () => {
  const home = mkdtempSync(join(tmpdir(), 'skydive-hash-test-'))
  try {
    const envFile = join(home, '.env')
    const archive = join(home, 'offline.tar.bz2')
    writeFileSync(envFile, 'SKYDIVE_VOICE_URL=https://ignored.example/file\n')
    writeFileSync(archive, 'invalid')
    const urls = []
    let extracts = 0
    const options = {
      home,
      target: join(home, modelName),
      envFile,
      env: { SKYDIVE_VOICE_URL: 'https://explicit.example/file' },
      fetchImpl: async (url) => {
        urls.push(String(url))
        return new Response('invalid')
      },
      exec: () => extracts++,
      log() {},
    }
    await assert.rejects(installVoice({ ...options, archive }), /校验失败/)
    assert.equal(urls.length, 0)
    await assert.rejects(installVoice(options))
    assert.ok(urls.length > 0 && urls.every((url) => url === 'https://explicit.example/file'))
    assert.equal(extracts, 0)
    assert.equal(existsSync(archive), true)
    assert.equal(existsSync(options.target), false)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
