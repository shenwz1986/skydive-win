export const defaultPoster = Object.freeze({
  selected: 'sea',
  currentTitle: 'Above it all',
  favorite: false,
  hasAnnotations: false,
})

export const paletteNames = Object.freeze({ sea: '海蓝 Sky', dusk: '日落 Sunset', forest: '松林 Forest' })

const reset =
  /^(?:reset (?:this|the) poster(?: to (?:its |the )?defaults?(?: state)?)?(?: using the reset button)?|(?:还原|重置|恢复)(?:这张|此)?海报(?:到默认状态)?)$/i
const favoriteOn =
  /^(?:mark (?:this|the) poster as (?:a )?favou?rite|add (?:this|the) poster to (?:my )?favou?rites|(?:favou?rite|star) (?:this|the) poster|收藏(?:(?:这张|此)?海报)?)$/i
const favoriteOff =
  /^(?:remove (?:this|the) poster from (?:my )?favou?rites|(?:unfavou?rite|unstar) (?:this|the) poster|取消收藏(?:(?:这张|此)?海报)?|取消(?:这张|此)?海报的收藏)$/i
const keepBoth =
  /[.。,，]\s*(?:keep (?:the )?(?:current )?(?:title and (?:the )?palette|palette and (?:the )?title)|保留(?:当前)?(?:标题和配色|配色和标题))$/i

// Match the entire request. Conditions, other actions and quoted titles go to
// the models. Preserved fields come from the first observation of this task.
export function canvasGoal(request, initial) {
  const text = request
    .trim()
    .replace(/^(?:please\s+|请\s*)/i, '')
    .replace(/[.!。！]$/, '')
    .trim()
  if (reset.test(text) && Number.isSafeInteger(initial.resetVersion)) {
    return { expected: defaultPoster, resetAfter: initial.resetVersion }
  }
  const preserve = keepBoth.test(text)
  const intent = preserve ? text.replace(keepBoth, '').trim() : text
  const favorite = favoriteOn.test(intent) ? true : favoriteOff.test(intent) ? false : null
  if (favorite === null) return null
  if (!preserve) return { expected: { favorite } }
  const { selected, currentTitle } = initial
  if (!Object.hasOwn(paletteNames, selected) || typeof currentTitle !== 'string') return null
  return { expected: { favorite, selected, currentTitle } }
}

export function canvasGoalMet({ expected, resetAfter }, current) {
  return (
    (resetAfter === undefined ||
      (Number.isSafeInteger(current.resetVersion) && current.resetVersion > resetAfter)) &&
    Object.entries(expected).every(([key, value]) => current[key] === value)
  )
}
