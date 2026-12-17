// The window can be hidden by the global shortcut or by leaving practice. Keep
// one process and let a second launch bring the existing window back.
export function claimSingleInstance(app, reveal) {
  if (app.requestSingleInstanceLock() === false) return false
  app.on('second-instance', () => reveal?.())
  return true
}

export function revealWindow(win) {
  if (!win || win.isDestroyed?.()) return false
  if (win.isMinimized?.()) win.restore?.()
  if (!win.isVisible?.()) win.show?.()
  win.focus?.()
  return true
}
