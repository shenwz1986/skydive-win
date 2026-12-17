const unknown = Object.freeze({ choice: 'unknown', probability: undefined })
const label = (value) => typeof value === 'string' && value.trim().length > 0

// Validate the selected option and its probability before applying any
// task-specific thresholds. A provider's confidence is a separate quantity.
export function choiceAnswer(answers, question) {
  if (!Array.isArray(answers) || question?.type !== 'choice' || !label(question.name) ||
      !Array.isArray(question.choices)) return unknown
  const allowed = new Set(question.choices.map((option) => option?.value))
  if (allowed.size !== question.choices.length || !Array.from(allowed).every(label)) return unknown

  const matches = answers.filter((a) => a?.name === question.name)
  const answer = matches[0]
  if (matches.length !== 1 || answer.type !== 'choice' || !allowed.has(answer.choice) ||
      !Array.isArray(answer.probabilities)) return unknown

  let total = 0, probability, runnerUp = 0
  for (const entry of answer.probabilities) {
    const p = entry?.probability
    if (!Number.isFinite(p) || p < 0 || p > 1 || !allowed.delete(entry.value)) return unknown
    total += p
    if (entry.value === answer.choice) probability = p
    else runnerUp = Math.max(runnerUp, p)
  }

  // Allow small rounding errors in full distributions. For partial lists,
  // even the entire omitted mass must not be able to tie or beat the winner.
  if (probability === undefined || total > 1.001 || (!allowed.size && total < 0.999)) return unknown
  if (allowed.size) runnerUp = Math.max(runnerUp, 1 - total)
  if (probability <= runnerUp + 1e-12) return unknown
  return { choice: answer.choice, probability }
}
