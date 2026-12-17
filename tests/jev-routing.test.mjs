import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stageApp } from '../tools/stage-app.mjs'
import { loadConfig } from '../desktop/config.mjs'
import { decisionProvider, developmentDecisions } from '../desktop/decision-provider.mjs'
import { createGoalVerifier, nativeGoalVerifier } from '../desktop/goal-check.mjs'

const options = {
  BASE_URL: 'https://proxy.invalid/service/v1/responses', AUTH_TOKEN: 'internal-only',
  TYPESAFE_API_KEY: 'official-only', JEV_API_KEY: 'other-jev-key', JEV_MODEL: 'jev-latest',
  DECISION_BASE_URL: 'https://custom.invalid', DECISION_API_KEY: 'custom-only',
  VALEN_API_URL: 'https://valen.invalid', VALEN_API_KEY: 'valen-only',
  SKYDIVE_DUAL_DECIDER: 'jev', SKYDIVE_GOAL_DECIDER: 'jev',
  JEV_BASE_URL: 'https://ignored.invalid', JEV_RELAY_URL: 'https://ignored.invalid',
}
const evidence = { goal: 'Select red', visibleState: { selection: 'blue' } }
const signal = new AbortController().signal
const reply = () => Response.json({ answers: {
  goal_status: { type: 'choice', choice: 'incomplete', probabilities: { complete: 0, incomplete: 1, unknown: 0 } },
} })
const official = 'https://api.typesafe.ai/v1/systemone'
const internal = 'https://proxy.invalid/service/v1/systemone'

async function checkRoute(verifier, url, token) {
  let calls = 0
  const result = await verifier.decide(evidence, signal, async (endpoint, init) => {
    calls++
    assert.equal(endpoint, url)
    assert.equal(init.headers.Authorization, 'Bearer ' + token)
    assert.equal(init.redirect, 'error')
    const body = JSON.parse(init.body)
    assert.equal(body.model, 'jev-latest')
    assert.equal(body.questions.goal_status.type, 'choice')
    assert.ok(body.state)
    assert.doesNotMatch(init.body, /-only|ignored.invalid/)
    return reply()
  })
  assert.equal(result.choice, 'incomplete')
  assert.equal(calls, 1)
}

test('only explicit source profiles can use the internal Jev transport, separately for OCR and Dual', async () => {
  for (const [dual, goal] of [['jev-proxy', 'jev'], ['jev', 'jev-proxy'], ['proxy', 'jev-proxy']]) {
    const config = loadConfig(devNull, {
      ...options, SKYDIVE_DUAL_DECIDER: dual, SKYDIVE_GOAL_DECIDER: goal, DECISION_MODEL: 'jev-latest',
    })
    assert.equal(await developmentDecisions(config), undefined)
    const dev = await developmentDecisions(config, false)
    const fast = decisionProvider(config, dev)
    assert.doesNotMatch(JSON.stringify(fast), /-only/)
    await checkRoute(nativeGoalVerifier(fast), dual === 'jev' ? official : internal,
      dual === 'jev' ? 'official-only' : 'internal-only')
    await checkRoute(createGoalVerifier(config, dev), goal === 'jev' ? official : internal,
      goal === 'jev' ? 'official-only' : 'internal-only')
  }
  const config = loadConfig(devNull, {
    ...options, SKYDIVE_DUAL_DECIDER: 'jev-proxy', BASE_URL: '', OPENAI_API_KEY: 'other-key',
  })
  assert.equal(await developmentDecisions(config, false), undefined)
  assert.equal(decisionProvider(config), null)
})

test('the actual staged app contains only the official Jev transport, even with inherited proxy credentials', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skydive-distribution-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  stageApp(process.platform + '-' + process.arch, dir)
  for (const path of ['.env', 'tools/internal-decisions.mjs']) assert.equal(existsSync(join(dir, path)), false)
  const load = (name) => import(pathToFileURL(join(dir, 'desktop', name + '.mjs')).href)
  const { loadConfig } = await load('config')
  const { decisionProvider, developmentDecisions } = await load('decision-provider')
  const { createGoalVerifier, nativeGoalVerifier } = await load('goal-check')
  const config = loadConfig(devNull, options)
  const dev = await developmentDecisions(config, true)
  assert.equal(dev, undefined)
  const fast = decisionProvider(config, dev)
  const ocr = createGoalVerifier(config, dev)
  assert.equal(fast.endpoint, 'https://api.typesafe.ai')
  for (const verifier of [nativeGoalVerifier(fast), ocr]) {
    await checkRoute(verifier, official, 'official-only')
    const calls = []
    await assert.rejects(verifier.decide(evidence, signal, async (url) => {
      calls.push(url)
      return new Response('unavailable', { status: 451 })
    }), /451/)
    assert.deepEqual(calls, [official])
  }
  const missing = loadConfig(devNull, { ...options, TYPESAFE_API_KEY: '', JEV_API_KEY: '' })
  assert.equal(decisionProvider(missing), null)
  assert.equal(createGoalVerifier(missing), null)
  for (const profile of ['proxy', 'jev-proxy', 'decisions', 'valen']) {
    const model = 'TypeSafe/JEV-1.14.0'
    const conf = loadConfig(devNull, {
      ...options, SKYDIVE_DUAL_DECIDER: profile, SKYDIVE_GOAL_DECIDER: profile,
      VALEN_MODEL: model, DECISION_MODEL: model,
    })
    const disabled = await developmentDecisions(conf, true)
    assert.equal(disabled, undefined)
    assert.equal(decisionProvider(conf, disabled), null)
    assert.equal(createGoalVerifier(conf, disabled), null)
  }
})
