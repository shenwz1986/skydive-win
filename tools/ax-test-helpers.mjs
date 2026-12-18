// Shared fake macOS AX API for unit tests and synthetic checks in tools/check-ax.mjs.
// Intentionally excluded from tools/stage-app.mjs so it never enters runtime packages.
export function makeFakeAxApi({
  trusted = true,
  pid = 5000,
  windows = [],
  nodes = new Map(),
  rootId = 'win1',
  hitMap = new Map(),
  useCgWindowId = true,
  onRead = null,
  onTimeoutSet = null,
} = {}) {
  const retained = new Set()
  const reads = []
  const timeouts = []
  const makeRef = (id) => {
    const ref = { id, token: Symbol(id) }
    retained.add(ref.token)
    return ref
  }
  return {
    reads,
    timeouts,
    get activeRefs() {
      return retained.size
    },
    isTrusted: () => trusted,
    equal: (a, b) => a.id === b.id,
    createApplication: (p) => (p === pid ? makeRef('app') : null),
    setTimeout(ref, seconds) {
      timeouts.push({ id: ref?.id, seconds })
      onTimeoutSet?.(ref?.id, seconds)
    },
    getWindowId(ref) {
      return useCgWindowId ? (nodes.get(ref.id)?.cgWinId ?? null) : null
    },
    onScreenWindows: () => windows,
    copyAttribute(ref, attr) {
      reads.push([ref.id, attr])
      const custom = onRead?.(ref.id, attr)
      if (custom) return custom
      const node = nodes.get(ref.id)
      if (!node) return { err: -25212, value: null }
      if (attr === 'AXFocusedWindow') {
        return rootId && nodes.has(rootId)
          ? { err: 0, kind: 'element', ref: makeRef(rootId) }
          : { err: -25212, value: null }
      }
      if (attr === 'AXMainWindow') {
        return node.mainWindow && nodes.has(node.mainWindow)
          ? { err: 0, kind: 'element', ref: makeRef(node.mainWindow) }
          : { err: -25212, value: null }
      }
      if (attr === 'AXPosition') {
        return node.rect ? { err: 0, kind: 'point', x: node.rect.x, y: node.rect.y } : { err: -25212, value: null }
      }
      if (attr === 'AXSize') {
        return node.rect
          ? { err: 0, kind: 'size', width: node.rect.width, height: node.rect.height }
          : { err: -25212, value: null }
      }
      if (attr === 'AXChildren') {
        return { err: 0, kind: 'elements', refs: (node.children ?? []).map((c) => makeRef(c)) }
      }
      if (attr === 'AXParent') {
        return node.parent ? { err: 0, kind: 'element', ref: makeRef(node.parent) } : { err: -25212, value: null }
      }
      if (attr === 'AXWindow') {
        return node.window ? { err: 0, kind: 'element', ref: makeRef(node.window) } : { err: -25212, value: null }
      }
      if (attr === 'AXTitleUIElement') {
        return node.titleUi ? { err: 0, kind: 'element', ref: makeRef(node.titleUi) } : { err: -25212, value: null }
      }
      const val = node[attr]
      if (val === undefined) return { err: -25205, value: null }
      if (typeof val === 'string') return { err: 0, kind: 'string', value: val }
      if (typeof val === 'boolean') return { err: 0, kind: 'boolean', value: val }
      if (typeof val === 'number') return { err: 0, kind: 'number', value: val }
      return { err: -25212, value: null }
    },
    elementAtPosition(_appRef, x, y) {
      for (const [key, id] of hitMap.entries()) {
        const [hx, hy] = key.split(',').map(Number)
        if (Math.abs(hx - x) <= 4 && Math.abs(hy - y) <= 4) {
          return { err: 0, ref: makeRef(id) }
        }
      }
      return { err: -25212, ref: null }
    },
    release(ref) {
      if (ref) retained.delete(ref.token)
    },
    close() {},
  }
}
