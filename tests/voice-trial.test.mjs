import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { voiceEnvironment } from '../tools/voice-trial.mjs'

function profile(t, lines) {
  const dir = mkdtempSync(join(tmpdir(), 'voice-trial-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'trial.env')
  writeFileSync(path, ['DEEPSEEK_API_KEY=planner-key', ...lines].join('\n'))
  return path
}

test('each native benchmark reads only its selected credentials and ignores profile routing defaults', (t) => {
  const path = profile(t, [
    'VALEN_API_URL=https://valen.example/v1',
    'VALEN_MODEL=test-valen',
    'VALEN_API_KEY=valen-key',
    'TYPESAFE_API_KEY=jev-key',
    'JEV_MODEL=test-jev',
    'DECISION_BASE_URL=http://localhost:9000',
    'DECISION_MODEL=test-decisions',
    'DECISION_API_KEY=decisions-key',
    'SKYDIVE_DUAL_DECIDER=jev',
    'VALEN_DISABLED=1',
    'BASE_URL=https://proxy.example',
    'AUTH_TOKEN=proxy-key',
  ])
  const baseline = voiceEnvironment(path, 'vision')
  assert.deepEqual(baseline, voiceEnvironment(path, 'vision', 'planner'))
  assert.equal(baseline.SKYDIVE_DUAL_DECIDER, 'planner')
  assert.equal(baseline.VALEN_DISABLED, '1')
  for (const decider of ['planner', 'valen', 'jev', 'decisions', 'proxy']) {
    const env = voiceEnvironment(path, 'vision', decider)
    assert.equal(env.SKYDIVE_DUAL_DECIDER, decider)
    assert.equal(env.DEEPSEEK_API_KEY, 'planner-key')
    assert.equal(env.BASE_URL, decider === 'proxy' ? 'https://proxy.example' : '')
    assert.equal(env.AUTH_TOKEN, decider === 'proxy' ? 'proxy-key' : '')
    assert.equal(env.VALEN_DISABLED, decider === 'valen' ? '0' : '1')
    assert.equal(env.VALEN_API_KEY, decider === 'valen' ? 'valen-key' : '')
    assert.equal(env.VALEN_API_URL, decider === 'valen' ? 'https://valen.example/v1' : '')
    assert.equal(env.VALEN_MODEL, decider === 'valen' ? 'test-valen' : '')
    assert.equal(env.TYPESAFE_API_KEY, decider === 'jev' ? 'jev-key' : '')
    assert.equal(env.JEV_MODEL, decider === 'jev' ? 'test-jev' : '')
    assert.equal(env.DECISION_BASE_URL, decider === 'decisions' ? 'http://localhost:9000' : '')
    assert.equal(env.DECISION_API_KEY, decider === 'decisions' ? 'decisions-key' : '')
    assert.equal(env.DECISION_MODEL, ['decisions', 'proxy'].includes(decider) ? 'test-decisions' : '')
  }
})

test('provider requirements allow keyless Valen and local decisions endpoints and support the Jev key alias', (t) => {
  const path = profile(t, ['JEV_API_KEY=alias-key', 'DECISION_BASE_URL=http://localhost:9000', 'DECISION_MODEL=local'])
  assert.equal(voiceEnvironment(path, 'vision', 'valen').VALEN_API_KEY, '')
  assert.equal(voiceEnvironment(path, 'vision', 'jev').JEV_API_KEY, 'alias-key')
  assert.equal(voiceEnvironment(path, 'vision', 'decisions').DECISION_API_KEY, '')
  assert.equal(voiceEnvironment(path, 'vision').JEV_API_KEY, '')
  const proxy = profile(t, ['BASE_URL=https://proxy.example', 'AUTH_TOKEN=proxy-key'])
  assert.equal(voiceEnvironment(proxy, 'vision', 'proxy').DECISION_MODEL, 'valen-4b')
})

test('missing, malformed and incompatible decider options never switch to a different provider', (t) => {
  const path = profile(t, ['DECISION_MODEL=local'])
  assert.throws(() => voiceEnvironment(path, 'vision', 'jev'), /Jev key/)
  assert.throws(() => voiceEnvironment(path, 'vision', 'decisions'), /URL or model/)
  assert.throws(() => voiceEnvironment(path, 'vision', 'proxy'), /URL or token/)
  assert.throws(() => voiceEnvironment(path, 'vision', 'constructor'), /Invalid voice decider/)
  assert.throws(() => voiceEnvironment(path, 'text', 'valen'), /Invalid voice decider/)
  assert.throws(() => voiceEnvironment(undefined, 'vision', 'valen'), /Invalid voice decider/)
  const malformed = profile(t, ['DECISION_BASE_URL=file:///tmp', 'DECISION_MODEL=local'])
  assert.throws(() => voiceEnvironment(malformed, 'vision', 'decisions'), /HTTP/)
})

test('internal Jev trials never inherit official credentials', (t) => {
  const path = profile(t, [
    'BASE_URL=https://proxy.example', 'AUTH_TOKEN=internal', 'JEV_MODEL=jev-latest',
    'TYPESAFE_API_KEY=official', 'JEV_API_KEY=official-alias',
  ])
  const env = voiceEnvironment(path, 'vision', 'jev-proxy')
  assert.equal(env.AUTH_TOKEN, 'internal')
  assert.equal(env.JEV_MODEL, 'jev-latest')
  assert.equal(env.TYPESAFE_API_KEY, '')
  assert.equal(env.JEV_API_KEY, '')
  assert.throws(() => voiceEnvironment(profile(t, ['TYPESAFE_API_KEY=official']), 'vision', 'jev-proxy'), /proxy URL or token/)
})
