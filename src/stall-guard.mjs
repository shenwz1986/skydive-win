// Generic realtime no-progress guard. It knows nothing about any game: it only
// compares the action signature with the previous one and the frame digest of
// two consecutive realtime turns. A repeated action after an unchanged screen
// first gets one corrective feedback turn; a second repeat stops the task.
import { describe } from './actions.mjs'

export const REALTIME_INPUT_ACTIONS = new Set([
  'click',
  'doubleClick',
  'rightClick',
  'drag',
  'scroll',
  'type',
  'key',
])

function actionKey(a) {
  return JSON.stringify([
    a.name,
    a.x ?? null,
    a.y ?? null,
    a.x2 ?? null,
    a.y2 ?? null,
    a.key ?? null,
    a.text ?? null,
    a.dy ?? null,
    a.dx ?? null,
  ])
}

export function realtimeInputActions(actions) {
  return (Array.isArray(actions) ? actions : []).filter((a) => REALTIME_INPUT_ACTIONS.has(a?.name))
}

export function realtimeActionsSignature(actions) {
  const inputs = realtimeInputActions(actions)
  return inputs.length ? JSON.stringify(inputs.map(actionKey)) : ''
}

export function realtimeGuardLabel(actions) {
  const inputs = realtimeInputActions(actions)
  return inputs.map(describe).join(' → ') || '等待'
}

export function createRealtimeGuard() {
  return { lastHash: null, lastSignature: '', lastSeenInput: false, repeats: 0, lastEvidence: null, lastAction: null }
}

// Mutates `state` and returns one of:
//   { decision: 'allow', signature, changed, label }
//   { decision: 'feedback', signature, changed, label }
//   { decision: 'stop', signature, changed, label }
export function observeRealtimeTurn(state, { hash, changed: evidenceChanged, actions, feedbackGiven = false } = {}) {
  const label = realtimeGuardLabel(actions)
  const signature = realtimeActionsSignature(actions)
  const hasHash = typeof hash === 'string' && hash.length > 0
  const hasEvidenceComparison = typeof evidenceChanged === 'boolean'
  const comparable = hasEvidenceComparison || (hasHash && state.lastHash != null)
  if (!comparable) {
    // Without two comparable frames we must not stop a potentially valid task.
    state.lastHash = hasHash ? hash : null
    state.lastSignature = signature
    state.lastSeenInput = Boolean(signature)
    state.repeats = 0
    return { decision: 'allow', signature, changed: false, label }
  }
  const changed = hasEvidenceComparison ? evidenceChanged : state.lastHash !== hash
  if (!signature) {
    // wait / done / non-input turns never count as repeats by themselves.
    if (changed) {
      state.lastSignature = ''
      state.lastSeenInput = false
      state.repeats = 0
    }
    if (hasHash) state.lastHash = hash
    return { decision: 'allow', signature: '', changed, label }
  }
  const same = state.lastSeenInput && state.lastSignature === signature
  if (same && !changed) {
    state.repeats += 1
    if (hasHash) state.lastHash = hash
    if (feedbackGiven || state.repeats >= 2) return { decision: 'stop', signature, changed, label }
    return { decision: 'feedback', signature, changed, label }
  }
  state.lastSignature = signature
  state.lastSeenInput = true
  state.repeats = 0
  if (hasHash) state.lastHash = hash
  return { decision: 'allow', signature, changed, label }
}

export function realtimeGuardFeedback(label) {
  return {
    rejectedAction: label,
    reason:
      '上一次动作（' +
      (label || '同一动作') +
      '）执行后画面没有变化，说明该动作无效或没有命中目标。不要重复完全相同的动作；请根据最新画面选择不同的目标、坐标或动作，必要时先用 wait 等待画面变化。',
  }
}

export function realtimeGuardStopError(label) {
  return Error(
    '检测到重复的无效动作（' +
      (label || '相同动作') +
      '），已停止；请重新下达任务或换一种说法',
  )
}
