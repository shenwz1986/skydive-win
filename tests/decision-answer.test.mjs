import test from 'node:test'
import assert from 'node:assert/strict'
import { choiceAnswer } from '../desktop/decision-answer.mjs'

const unknown = { choice: 'unknown', probability: undefined }
const risk = { name: 'risk', type: 'choice', choices: ['low', 'needs_review', 'unknown'].map((value) => ({ value })) }
const entry = (value, probability) => ({ value, probability })
const low = { name: 'risk', type: 'choice', choice: 'low', probabilities: [entry('low', 0.99)] }

test('choiceAnswer reads the unique winning probability by name and label, independently of confidence', () => {
  const target = { name: 'target', type: 'choice', choices: [{ value: 'ocr-2' }, { value: 'none' }] }
  const answers = [low, {
    name: 'target', type: 'choice', choice: 'ocr-2', confidence: 0.99,
    probabilities: [entry('none', 0.43), entry('ocr-2', 0.57)],
  }]
  assert.deepEqual(choiceAnswer(answers, target), { choice: 'ocr-2', probability: 0.57 })
  assert.deepEqual(choiceAnswer(answers, risk), { choice: 'low', probability: 0.99 })
  const uncertain = { ...low, choice: 'unknown', probabilities: [entry('unknown', 0.83)] }
  assert.deepEqual(choiceAnswer([uncertain], risk), { choice: 'unknown', probability: 0.83 })
})

test('a partial list must establish an unambiguous winner even if all missing mass goes to one option', () => {
  const read = (...probabilities) => choiceAnswer([{ ...low, probabilities }], risk)
  assert.deepEqual(read(entry('low', 0.4), entry('unknown', 0.3)), { choice: 'low', probability: 0.4 })
  assert.deepEqual(read(entry('low', 0.4), entry('unknown', 0.2)), unknown)
  assert.deepEqual(read(entry('low', 0.5)), unknown)
  assert.deepEqual(read(entry('unknown', 0.1)), unknown)
})

test('contradictory, duplicate and malformed scores cannot authorize a low-risk action', () => {
  for (const probabilities of [
    [entry('low', 1), entry('needs_review', 1)],
    [entry('low', 0.45), entry('unknown', 0.45), entry('needs_review', 0.1)],
    [entry('low', 0.3), entry('unknown', 0.5), entry('needs_review', 0.2)],
    [entry('low', 0.88), entry('unknown', 0), entry('needs_review', 0)],
    [entry('low', 0.9), entry('low', 0.1)],
    [entry('low', 0.9), entry('other', 0.1)],
    [entry('low', 0.9), null],
    ...[NaN, Infinity, '1', null, -0.1, 1.1].map((p) => [entry('low', p)]),
    undefined, { low: 1 }, [],
  ]) assert.deepEqual(choiceAnswer([{ ...low, probabilities }], risk), unknown)
})

test('missing questions, duplicate answer ids and undeclared choices are rejected without throwing', () => {
  for (const answers of [
    null, {}, [], [null], [low, low], [low, { ...low, type: 'bbox' }], [{ ...low, type: 'predicate' }],
    [{ ...low, choice: 'other', probabilities: [entry('other', 1)] }],
  ]) assert.deepEqual(choiceAnswer(answers, risk), unknown)
  for (const question of [null, {}, { ...risk, choices: [null] }, { ...risk, choices: [...risk.choices, risk.choices[0]] }])
    assert.deepEqual(choiceAnswer([low], question), unknown)
})
