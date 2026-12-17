import assert from 'node:assert/strict'
import test from 'node:test'
import { loadConfig } from '../desktop/config.mjs'
import { decisionProvider, developmentDecisions } from '../desktop/decision-provider.mjs'
import { checkRisk, createDecider, decisionReviewer } from '../desktop/dual-brain.mjs'
import { nativeGoalVerifier, planWithGoalCheck, requiresSave } from '../desktop/goal-check.mjs'

const signal = new AbortController().signal
const env = {
  BASE_URL: 'https://proxy.invalid/api/v1/responses',
  AUTH_TOKEN: 'private-proxy',
  VALEN_API_URL: 'https://original.invalid',
  VALEN_API_KEY: 'private-original',
  DECISION_BASE_URL: 'https://custom.invalid/prefix/v1',
  DECISION_MODEL: 'custom-fast',
  DECISION_API_KEY: 'private-custom',
  JEV_API_KEY: 'private-jev',
  JEV_MODEL: 'jev-1.14',
}
const select = (opts) => decisionProvider(loadConfig('/missing', opts))
async function source(opts) {
  const config = loadConfig('/missing', opts)
  return decisionProvider(config, await developmentDecisions(config, false))
}
const negative = { type: 'choice', choice: 'incomplete', probabilities: { complete: 0.01, incomplete: 0.99, unknown: 0 } }
const normalized = {
  ...negative,
  name: 'goal_status',
  probabilities: Object.entries(negative.probabilities).map(([value, probability]) => ({ value, probability })),
}

test('native providers use only the selected credential, model and URL for goal decisions', async () => {
  for (const [id, url, model, key] of [
    ['valen', 'https://original.invalid/v1/decisions', 'valen-4b', 'private-original'],
    ['proxy', 'https://proxy.invalid/api/v1/decisions', 'custom-fast', 'private-proxy'],
    ['decisions', 'https://custom.invalid/prefix/v1/decisions', 'custom-fast', 'private-custom'],
    ['jev', 'https://api.typesafe.ai/v1/systemone', 'jev-1.14', 'private-jev'],
  ]) {
    const provider = await source({ ...env, SKYDIVE_DUAL_DECIDER: id })
    assert.doesNotMatch(JSON.stringify(provider), /private-/)
    const result = await nativeGoalVerifier(provider).decide(
      { goal: 'Select red', visibleState: { selection: 'Blue' } },
      signal,
      async (endpoint, init) => {
        assert.equal(endpoint, url)
        assert.equal(init.headers.Authorization, 'Bearer ' + key)
        assert.equal(init.redirect, 'error')
        assert.equal(JSON.parse(init.body).model, model)
        assert.doesNotMatch(init.body, /private-/)
        return Response.json({ answers: id === 'jev' ? { goal_status: negative } : [normalized] })
      },
    )
    assert.equal(result.choice, 'incomplete')
    assert.equal(result.probability, 0.99)
  }
})

test('explicit profiles never silently use another service, and no unrelated URL can break startup', async () => {
  for (const id of ['proxy', 'decisions', 'jev', 'planner', 'constructor'])
    assert.equal(select({ SKYDIVE_DUAL_DECIDER: id, OPENAI_API_KEY: 'not-a-decision-key' }), null)
  assert.equal(select({ ...env, DECISION_BASE_URL: 'invalid' }).name, 'Valen')
  assert.equal(select({ VALEN_DISABLED: '1' }), null)
  assert.equal((await source({ ...env, VALEN_DISABLED: '1', SKYDIVE_DUAL_DECIDER: 'proxy' })).name, 'llm-proxy')
  assert.equal((await source({ ...env, SKYDIVE_DUAL_DECIDER: 'proxy', DECISION_MODEL: '' })).model, 'valen-4b')
  assert.equal(requiresSave('先别保存'), false)
  assert.equal(requiresSave('分别保存'), true)
})

test('custom deciders can decline risk and conflicting votes do not authorize low risk', async () => {
  const provider = { async query() {
    return { answers: [{ name: 'risk', type: 'choice', choice: 'low',
      probabilities: [{ value: 'low', probability: 1 }, { value: 'needs_review', probability: 1 }] }] }
  } }
  const result = await checkRisk(createDecider(provider), {
    action: { name: 'click', x: 30, y: 50 }, scene: { state: {}, frame: 'frame' }, signal,
  })
  assert.equal(result, 'unknown')
})

const box = { type: 'bbox', name: 'target_bbox', bbox: [0.03, 0.397, 0.181, 0.441], point: [0.105, 0.419], confidence: 0.97 }
const text = { x: 70, y: 412 }
const task = { goal: 'Click on Appearance', landmarks: [text, { x: 70, y: 450 }] }
const noFallback = () => assert.fail('No fallback expected')

test('an explicit click starts one independent read before proposal and cannot transfer a cancelled read', async () => {
  let calls = 0
  const decide = async ({ input, image }) => {
    calls++
    assert.equal(input.point, null)
    assert.equal(image, 'unmarked')
    return [box]
  }
  const review = decisionReviewer(decide, task, 'unmarked', null, noFallback, null, signal)
  assert.equal(calls, 1)
  await review(text, signal)
  assert.equal(calls, 1)
  const draft = new AbortController()
  const cancelled = decisionReviewer(decide, task, 'unmarked', null, noFallback, null, draft.signal)
  draft.abort()
  await assert.rejects(cancelled(text, signal), { name: 'AbortError' })
})

test('row boxes can select a single local landmark but never excuse a second candidate or a shifted proposal', async () => {
  const review = (view, b) => decisionReviewer(async () => [b], view, 'raw', null, noFallback)
  await review(task, box)(text, signal)
  await assert.rejects(review(task, box)({ ...text, x: 74 }, signal), /不一致/)
  await assert.rejects(review({ ...task, landmarks: [text, { x: 152, y: 417 }] }, box)(text, signal), /不一致/)
  await assert.rejects(review(task, { ...box, confidence: 0.79 })(text, signal), /不一致/)
  await assert.rejects(review(task, { ...box, bbox: [0, 0, 1, 1] })(text, signal), /不一致/)
})

const vote = (name, choice) => ({ name, type: 'choice', choice, probabilities: [{ value: choice, probability: 0.99 }] })

test('early risk only covers the identical click, focus and frame of an active spoken step', async () => {
  const controller = new AbortController()
  const calls = []
  const review = decisionReviewer(async ({ questions, input }) => {
    calls.push(questions[0].name)
    if (questions[0].name === 'target_bbox') return [box]
    assert.deepEqual(input.proposed_action.point, [0.07, 0.412])
    return [vote('risk', 'low')]
  }, { ...task, unit: true }, 'raw', null, noFallback, null, controller.signal)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls, ['target_bbox', 'risk'])
  const click = { name: 'click', ...text }
  const scene = { frame: 'raw', state: {} }
  await review(click, signal)
  assert.equal(await review.preparedRisk(click, scene), 'low')
  assert.equal(review.preparedRisk(click, { ...scene, frame: 'changed' }), undefined)
  assert.equal(review.preparedRisk(click, { ...scene, state: { focusedTarget: 'Send' } }), undefined)
  assert.equal(review.preparedRisk({ ...click, x: 71 }, scene), undefined)
  assert.equal(review.preparedRisk({ ...click, name: 'double_click' }, scene), undefined)
  controller.abort()
  assert.equal(review.preparedRisk(click, scene), undefined)
})

test('one native request checks the step and goal, and a failed step overrides a positive goal', async () => {
  const requests = [], plans = []
  const verifier = nativeGoalVerifier({ async query(request) {
    requests.push(request)
    return { answers: [vote('goal_status', 'complete'), vote('step_done', 'not_applied')] }
  } })
  const effect = 'Appearance is selected'
  await assert.rejects(planWithGoalCheck({
    verifier, task: { ...task, canVerifyGoal: () => true }, visibleState: {}, image: 'after', signal,
    outcome: { observation: { expected_effect: effect }, effect },
    async plan(_, feedback) { plans.push(feedback); return [{ name: 'done' }] },
  }), /无法确认/)
  assert.deepEqual(plans, [undefined, { result: 'not_applied', expectedEffect: effect }])
  assert.equal(requests.length, 1)
  assert.equal(requests[0].image, 'after')
  assert.deepEqual(requests[0].questions.map((q) => q.name), ['goal_status', 'step_done'])
})

test('a pending save asks only about the last step and ignores unsolicited goal votes', async () => {
  const requests = []
  const verifier = nativeGoalVerifier({ async query(request) {
    requests.push(request.questions.map((q) => q.name))
    return { answers: [vote('goal_status', 'complete'), vote('step_done', 'applied')] }
  } })
  await assert.rejects(planWithGoalCheck({
    verifier, task: { goal: 'Save the draft', canVerifyGoal: () => true }, signal,
    visibleState: { ocrRows: [['Save']] }, outcome: { observation: { expected_effect: 'Title filled' } },
    async plan() { return [{ name: 'done' }] },
  }), /无法确认/)
  assert.deepEqual(requests, [['step_done']])
})
