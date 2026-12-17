import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { openX11 } from '../desktop/x11.mjs'

test('importing x11.mjs and control.mjs does not eagerly load koffi', () => {
  const script = `
    import assert from 'node:assert/strict'
    import { createRequire, register } from 'node:module'
    register('data:text/javascript,' + encodeURIComponent(\`
      export async function resolve(specifier, context, next) {
        if (specifier === 'koffi') throw Error('eager koffi import')
        return next(specifier, context)
      }
    \`))
    const { openX11 } = await import('./desktop/x11.mjs')
    const { Control } = await import('./desktop/control.mjs')
    assert.equal(typeof openX11, 'function')
    assert.equal(typeof Control, 'function')
    const loaded = Object.keys(createRequire(import.meta.url).cache)
    assert.equal(loaded.some((p) => /koffi/i.test(p)), false)
  `
  execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: new URL('..', import.meta.url),
    stdio: 'pipe',
  })
})

test('openX11 rejects missing DISPLAY and Wayland sessions before loading koffi', () => {
  const display = process.env.DISPLAY
  const sessionType = process.env.XDG_SESSION_TYPE
  try {
    delete process.env.DISPLAY
    delete process.env.XDG_SESSION_TYPE
    assert.throws(() => openX11({}, { scaleFactor: 1 }), /X11 会话/)

    process.env.DISPLAY = ':0'
    process.env.XDG_SESSION_TYPE = 'wayland'
    assert.throws(() => openX11({}, { scaleFactor: 1 }), /X11 会话/)

    const loaded = Object.keys(createRequire(import.meta.url).cache)
    assert.equal(
      loaded.some((p) => /koffi/i.test(p)),
      false,
    )
  } finally {
    if (display === undefined) delete process.env.DISPLAY
    else process.env.DISPLAY = display
    if (sessionType === undefined) delete process.env.XDG_SESSION_TYPE
    else process.env.XDG_SESSION_TYPE = sessionType
  }
})
