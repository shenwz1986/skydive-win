// The browser and Electron share one host clock. Negative offsets are
// intentional: they distinguish work during speech from work after speech.
export function summarize(report, audio, trace, events, verified) {
  const { dispatches } = trace
  const reviews = trace.reviews.slice(report.retired ?? 0)
  const retired =
    !report.retired ||
    (report.retired === 1 &&
      report.disturbance === 'dialog' &&
      trace.retired === trace.reviews[0]?.id &&
      !trace.reviews[0]?.approval &&
      trace.retired != null &&
      reviews.every((r) => r.id !== trace.retired))
  const typed = report.input === 'typed'
  const start = typed ? trace.submitted : audio.firstVoice
  const validInput = typed
    ? Number.isFinite(start) && !audio.voiced && !trace.opened
    : trace.audioEnded && audio.voiced
  const origin = typed ? start : audio.lastVoice
  const clock = typed ? 'fromSubmitMs' : 'fromLastVoiceMs'
  const relative = (time) => (Number.isFinite(origin) && time != null ? time - origin : null)
  const offsets = (times) =>
    Object.fromEntries(Object.entries(times).map(([name, time]) => [name, relative(time)]))
  report.pcm = { packets: audio.packets, voiced: audio.voiced, thresholdRms: 0.01 }
  report.streamed = !!report.timings.streamFirstAction?.length
  report.interruptions = report.timings.planInterrupted?.length ?? 0
  report.firstClickMs = events[0] && start != null ? events[0].at - start : null
  report.outcome = trace.result ?? null
  if (trace.reason) report.reason = trace.reason
  report.requests = trace.requests ?? null
  report.reviews = trace.reviews.length
  report.clicks = events.length
  report.visualReviewerCalls = report.timings.visualReviewer?.length ?? 0
  report.decisionTargetCalls = report.timings.decisionTarget?.length ?? 0
  report[clock] = offsets({
    ...trace.times,
    firstVoice: audio.firstVoice,
    click: events[0]?.at,
    verified: verified[report.sequence.length - 1],
  })
  report.steps.forEach((step, i) => {
    const proposal = reviews[i]?.proposal
    const approval = reviews[i]?.approval
    const dispatch = dispatches[i]
    const event = events[i]
    const click = event?.at
    step.approvalWaitMs = approval == null ? null : approval - proposal
    step[clock] = offsets({ proposal, approval, dispatch, click, verified: verified[i] })
    step.sincePreviousClickMs = i && click != null ? click - events[i - 1].at : null
    step.verified = !!(
      event?.trusted &&
      event.target === step.label &&
      (i === 0 ? start : events[i - 1]?.at) <= proposal &&
      proposal <= approval &&
      approval <= dispatch &&
      dispatch <= click &&
      click <= verified[i]
    )
  })
  const count = report.sequence.length
  // A same-planner fallback may accompany an inconclusive target check, but
  // cannot stand in for a missing call to the selected decision provider.
  const fast = report.decider != null && report.decider !== 'planner'
  const reviewed =
    report.brain === 'dual'
      ? fast
        ? report.decisionTargetCalls >= count
        : report.visualReviewerCalls >= count && report.decisionTargetCalls === 0
      : !fast && report.visualReviewerCalls === 0 && report.decisionTargetCalls === 0
  report.clickedBeforeSpeechEnd = !!(
    audio.voiced &&
    trace.audioEnded &&
    report.steps[0]?.verified &&
    events[0].at < audio.lastVoice
  )
  report.completed = !!(
    report.stage === 'checked' &&
    validInput &&
    retired &&
    trace.results === 1 &&
    trace.result === 'done' &&
    count === reviews.length &&
    count === events.length &&
    count === dispatches.length &&
    count === report.steps.length &&
    report.steps.every((s) => s.verified) &&
    reviewed
  )
  if (report.completed) {
    report.stage = 'passed'
    report.taskMs = verified.at(-1) - start
  }
}
