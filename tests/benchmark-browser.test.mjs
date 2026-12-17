import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expectedSteps } from '../tools/benchmark-browser-targets.mjs'
import { summarize } from '../tools/benchmark-browser-results.mjs'

test('browser benchmark limits approvals to distinct in-scope navigation targets', () => {
  assert.deepEqual(
    expectedSteps('todos').map((s) => s.href),
    ['active', 'completed', ''].map((s) => 'https://demo.playwright.dev/todomvc/#/' + s),
  )
  assert.deepEqual(
    expectedSteps('settings', 'Languages, Appearance').map((s) => s.href),
    ['languages', 'appearance'].map((s) => 'chrome://settings/' + s),
  )
  for (const args of [
    ['todos', 'All'],
    ['todos', 'Active,Active'],
    ['todos', 'constructor'],
    ['todos', 'Active,delete'],
    ['settings', 'reset'],
    ['settings', 'System,Appearance,Languages,Performance'],
    ['constructor'],
  ])
    assert.throws(() => expectedSteps(...args))
})

test('browser probe never opens a browser without an explicit private display', () => {
  const script = fileURLToPath(new URL('../tools/benchmark-browser.mjs', import.meta.url))
  assert.throws(
    () =>
      execFileSync(process.execPath, [script, '--probe', '--browser', 'not-a-real-browser'], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, DISPLAY: ':99' },
        stdio: 'pipe',
      }),
    (error) => error.status === 1 && JSON.parse(error.stdout).stage === 'private Xvfb required',
  )
})

test('browser deciders are opt-in for dual voice runs and are recorded before launch', () => {
  const script = fileURLToPath(new URL('../tools/benchmark-browser.mjs', import.meta.url))
  const trial = ['--env', 'unused', '--audio', 'unused', '--brain', 'dual']
  for (const [options, decider] of [
    [trial, 'planner'],
    [[...trial, '--decider', 'jev'], 'jev'],
    [[...trial, '--decider', 'other'], null],
    [['--env', 'unused', '--audio', 'unused', '--decider', 'valen'], null],
    [['--probe', '--brain', 'dual', '--decider', 'decisions'], null],
  ]) {
    assert.throws(
      () =>
        execFileSync(process.execPath, [script, '--browser', 'unused', ...options], {
          env: { PATH: process.env.PATH },
          encoding: 'utf8',
          stdio: 'pipe',
        }),
      (error) => {
        const result = JSON.parse(error.stdout)
        return (
          error.status === 1 &&
          (decider
            ? result.stage === 'private Xvfb required' && result.decider === decider
            : result.stage === 'arguments')
        )
      },
    )
  }
})

function sample() {
  const sequence = ['Active', 'Completed']
  return {
    report: {
      sequence,
      steps: sequence.map((label) => ({ label })),
      stage: 'checked',
      brain: 'single',
      timings: {},
    },
    audio: { packets: 210, voiced: 170, firstVoice: 1000, lastVoice: 3000 },
    trace: {
      reviews: [
        { proposal: 1540, approval: 1580 },
        { proposal: 3150, approval: 3180 },
      ],
      dispatches: [1600, 3200],
      times: { endpoint: 3060, result: 3490 },
      results: 1,
      result: 'done',
      audioEnded: true,
    },
    events: sequence.map((target, i) => ({ target, trusted: true, at: i === 0 ? 1650 : 3250 })),
    verified: [1680, 3300],
  }
}

function score({ report, audio, trace, events, verified }) {
  summarize(report, audio, trace, events, verified)
  return report
}

test('only trusted browser clicks establish in-speech execution, measured against audible PCM', () => {
  const run = sample()
  let report = score(run)
  assert.equal(report.completed, true)
  assert.equal(report.clickedBeforeSpeechEnd, true)
  assert.equal(report.fromLastVoiceMs.click, -1350)
  assert.equal(report.fromLastVoiceMs.result, 490)
  assert.equal(report.steps[1].fromLastVoiceMs.verified, 300)
  assert.equal(report.taskMs, 2300)
  const after = sample()
  after.audio.lastVoice = 1630
  report = score(after)
  assert.equal(report.completed, true)
  assert.equal(report.clickedBeforeSpeechEnd, false)
  assert.equal(report.fromLastVoiceMs.click, 20)
  const untrusted = sample()
  untrusted.events[0].trusted = false
  assert.equal(score(untrusted).clickedBeforeSpeechEnd, false)
})

test('dual results require a second visual check per action', () => {
  const run = sample()
  run.report.brain = 'dual'
  run.report.timings.visualReviewer = [420]
  assert.equal(score(run).completed, false)
  run.report.timings.visualReviewer.push(380)
  assert.equal(score(run).completed, true)
  assert.equal(run.report.visualReviewerCalls, 2)
})

test('fast dual results count target checks separately from same-planner fallback reads', () => {
  for (const decider of ['valen', 'jev', 'decisions', 'proxy']) {
    const run = sample()
    run.report.brain = 'dual'
    run.report.decider = decider
    run.report.timings.visualReviewer = [420, 380]
    run.report.timings.decisionTarget = [100]
    assert.equal(score(run).completed, false)
    run.report.timings.decisionTarget.push(105)
    run.report.timings.visualReviewer.pop()
    assert.equal(score(run).completed, true)
    assert.equal(run.report.decisionTargetCalls, 2)
    assert.equal(run.report.visualReviewerCalls, 1)
  }
  for (const brain of ['single', 'dual']) {
    const run = sample()
    run.report.brain = brain
    run.report.decider = 'planner'
    run.report.timings.decisionTarget = [100, 105]
    assert.equal(score(run).completed, false)
  }
})

test('a done message alone cannot validate browser task completion', () => {
  for (const change of [
    (run) => run.events.push(run.events[1]),
    (run) => (run.events[0].trusted = false),
    (run) => (run.events[0].at = 1520),
    (run) => (run.events[1].target = 'Active'),
    (run) => run.verified.pop(),
    (run) => run.trace.reviews.pop(),
    (run) => run.trace.dispatches.push(3380),
    (run) => (run.trace.audioEnded = false),
    (run) => (run.audio.voiced = 0),
    (run) => run.trace.results++,
  ]) {
    const run = sample()
    change(run)
    assert.equal(score(run).completed, false)
  }
})

test('typed trials use submission time, require real browser evidence and distinguish buffered responses', () => {
  const trial = () => {
    const run = sample()
    run.report.input = 'typed'
    run.audio = { packets: 0, voiced: 0 }
    run.trace.submitted = 1250
    delete run.trace.audioEnded
    return run
  }
  const verified = score(trial())
  assert(verified.completed)
  assert.equal(verified.firstClickMs, 400)
  assert.equal(verified.taskMs, 2050)
  assert.equal(verified.steps[1].sincePreviousClickMs, 1600)
  assert.equal(verified.fromLastVoiceMs, undefined)
  assert(!verified.streamed)
  for (const fail of [
    (run) => (run.trace.submitted = undefined),
    (run) => (run.trace.opened = true),
    (run) => (run.events[0].trusted = false),
    (run) => (run.audio.voiced = 3),
  ]) {
    const run = trial()
    fail(run)
    assert(!score(run).completed)
  }
  const changed = trial()
  changed.report.timings = { streamFirstAction: [250], planInterrupted: [412] }
  changed.report.disturbance = 'dialog'
  changed.report.retired = 1
  changed.trace.retired = 7
  changed.trace.reviews.unshift({ id: 7, proposal: 1300 })
  changed.trace.reviews[1].id = 8
  assert(score(changed).completed)
  assert(changed.report.streamed)
  assert.equal(changed.report.interruptions, 1)
  changed.trace.reviews[0].approval = 1330
  assert(!score(changed).completed)
})
