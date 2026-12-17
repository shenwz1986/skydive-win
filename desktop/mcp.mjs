#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { lstat, readFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import manifest from '../package.json' with { type: 'json' }
import { action, describe } from '../src/actions.mjs'
import { planLocal } from '../src/local.mjs'
import { overlayActions } from './bridge.mjs'
import { createOcrReader, resolveLabel } from './ocr.mjs'
import { askValen, locateWithValen } from './valen-decision.mjs'

const exec = promisify(execFile)
const PROTOCOL = '2024-11-05'
const MAX_IMAGE_BYTES = 10 * 1024 * 1024

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}

function splitDataUrl(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/]+=*)$/i.exec(String(dataUrl || ''))
  if (!m) throw Error('Expected a base64 PNG, JPEG, or WebP image data URL')
  return { mimeType: m[1].toLowerCase(), data: m[2] }
}

async function readImageFile(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw Error('image_path must be a non-empty string')
  }
  const mime = MIME_BY_EXT[extname(filePath).toLowerCase()]
  if (!mime) throw Error('Unsupported image extension (use .png, .jpg, .jpeg or .webp)')
  const st = await lstat(filePath)
  if (!st.isFile()) throw Error('image_path must be a regular file (symlinks are not allowed)')
  if (st.size > MAX_IMAGE_BYTES) throw Error('image_path exceeds 10 MiB limit')
  const buf = await readFile(filePath)
  return `data:${mime};base64,${buf.toString('base64')}`
}

const WIN_DPI_TYPE = [
  'using System;',
  'using System.Runtime.InteropServices;',
  'public static class SkyDpi {',
  '  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);',
  '  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();',
  '  public static void Enable() {',
  '    try { if (SetProcessDpiAwarenessContext((IntPtr)(-4))) return; } catch {}',
  '    try { SetProcessDPIAware(); } catch {}',
  '  }',
  '}',
].join(' ')

export async function captureNative(
  signal,
  {
    platform = process.platform,
    exec: run = exec,
    read = readFile,
    remove = unlink,
    file = join(tmpdir(), `open-skydive-mcp-${randomUUID()}.jpg`),
  } = {},
) {
  try {
    if (platform === 'darwin') {
      await run('screencapture', ['-x', '-t', 'jpg', file], { signal, timeout: 10000 })
      const buf = await read(file, { signal })
      return `data:image/jpeg;base64,${buf.toString('base64')}`
    }
    if (platform === 'linux') {
      try {
        const { stdout } = await run('import', ['-window', 'root', 'jpg:-'], {
          signal,
          timeout: 10000,
          encoding: 'buffer',
          maxBuffer: 20 * 1024 * 1024,
        })
        return `data:image/jpeg;base64,${stdout.toString('base64')}`
      } catch {
        await run('scrot', ['-o', file], { signal, timeout: 10000 })
        const buf = await read(file, { signal })
        return `data:image/jpeg;base64,${buf.toString('base64')}`
      }
    }
    if (platform === 'win32') {
      const escaped = file.replace(/'/g, "''")
      const ps = [
        `Add-Type -TypeDefinition '${WIN_DPI_TYPE}';`,
        '[SkyDpi]::Enable();',
        'Add-Type -AssemblyName System.Windows.Forms,System.Drawing;',
        '$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;',
        '$bmp=New-Object System.Drawing.Bitmap($b.Width,$b.Height);',
        '$g=[System.Drawing.Graphics]::FromImage($bmp);',
        '$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size);',
        `$bmp.Save('${escaped}',[System.Drawing.Imaging.ImageFormat]::Jpeg);`,
        '$g.Dispose();$bmp.Dispose();',
      ].join(' ')
      await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {
        signal,
        timeout: 10000,
        windowsHide: true,
      })
      const buf = await read(file, { signal })
      return `data:image/jpeg;base64,${buf.toString('base64')}`
    }
    throw Error(`Unsupported platform for native capture: ${platform}`)
  } finally {
    await remove(file).catch(() => {})
  }
}

function bridgeUrlFromEnv() {
  const raw = process.env.SKYDIVE_MCP_PORT?.trim()
  if (!raw) return ''
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw Error('SKYDIVE_MCP_PORT must be an integer between 1 and 65535')
  }
  return `http://127.0.0.1:${port}`
}

export function createBridgeClient({
  url = bridgeUrlFromEnv(),
  token = process.env.SKYDIVE_MCP_TOKEN || '',
  fetcher = fetch,
} = {}) {
  if (!url) return null
  const base = new URL(url)
  if (!['http:', 'https:'].includes(base.protocol)) {
    throw Error('Bridge URL must use http or https')
  }
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(base.hostname)) {
    throw Error('Bridge URL must point to localhost / 127.0.0.1 / ::1')
  }
  const cleanToken = String(token || '').trim()
  if (!cleanToken) throw Error('Bridge token is required when bridge URL is set')
  const origin = base.origin
  async function call(method, path, body, signal) {
    const headers = { authorization: `Bearer ${cleanToken}` }
    const init = { method, headers, signal }
    if (body !== undefined) {
      headers['content-type'] = 'application/json'
      init.body = JSON.stringify(body)
    }
    const res = await fetcher(origin + path, init)
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw Error(data.error || `Desktop bridge returned HTTP ${res.status}`)
    return data
  }
  return {
    status: (signal) => call('GET', '/v1/status', undefined, signal),
    observe: async (signal) => (await call('GET', '/v1/observe', undefined, signal)).image,
    annotate: (actions, signal) => call('POST', '/v1/annotate', { actions }, signal),
    act: (actions, goal, signal) => call('POST', '/v1/act', { actions, goal }, signal),
    submit: (command, signal) => call('POST', '/v1/act', { command }, signal),
    stop: (clear, signal) => call('POST', '/v1/stop', { clear }, signal),
  }
}

export const TOOLS = [
  {
    name: 'skydive_observe',
    description:
      'Capture the current desktop screen (or load a local image) and optionally extract text labels with local Tesseract OCR.',
    inputSchema: {
      type: 'object',
      properties: {
        include_ocr: { type: 'boolean', description: 'Run local Tesseract OCR and return text boxes.' },
        ocr_lang: { type: 'string', description: 'Tesseract language code (e.g. eng or eng+chi_sim).' },
        image_path: { type: 'string', description: 'Optional local image file path instead of capturing screen.' },
        image_url: { type: 'string', description: 'Optional base64 data:image/... URL instead of capturing screen.' },
      },
    },
  },
  {
    name: 'skydive_locate',
    description:
      'Locate any UI element, icon or button on screen by natural language using Valen-Decision bbox (free API by default, no key required). Returns normalized 0..1000 coordinates.',
    inputSchema: {
      type: 'object',
      required: ['target'],
      properties: {
        target: { type: 'string', description: 'Natural language description of the UI target to locate.' },
        model: { type: 'string', description: 'Valen-Decision model ID (default: valen-2b).' },
        annotate: {
          type: 'boolean',
          description: 'Circle the located target on the live desktop overlay when the bridge is connected.',
        },
        color: { type: 'string', enum: ['blue', 'red', 'green', 'amber', 'white', 'black'] },
        label: { type: 'string', description: 'Optional label text shown on the overlay annotation.' },
        image_path: { type: 'string' },
        image_url: { type: 'string' },
      },
    },
  },
  {
    name: 'skydive_decide',
    description:
      'Ask 1 to 8 typed questions (predicate, choice, score, bbox) about the current screen or text using Valen-Decision in a single forward pass.',
    inputSchema: {
      type: 'object',
      required: ['questions'],
      properties: {
        questions: {
          type: 'array',
          minItems: 1,
          maxItems: 8,
          items: { type: 'object' },
          description: 'Valen /v1/decisions question objects ({ name, type, instructions, ... }).',
        },
        text: { type: 'string', description: 'Optional accompanying text context.' },
        include_screen: {
          type: 'boolean',
          description: 'Send a screenshot to Valen. Defaults to false with text, true without text. An explicit image takes precedence.',
        },
        model: { type: 'string', description: 'Valen-Decision model ID (default: valen-2b).' },
        temperature: { type: 'number' },
        image_path: { type: 'string' },
        image_url: { type: 'string' },
      },
    },
  },
  {
    name: 'skydive_annotate',
    description:
      'Draw click-through visual annotations (mark, arrow, draw, clear) on the desktop overlay without clicking anything. Uses dry-run validation if no desktop bridge is connected.',
    inputSchema: {
      type: 'object',
      required: ['actions'],
      properties: {
        actions: {
          type: 'array',
          minItems: 1,
          maxItems: 8,
          items: { type: 'object' },
          description: 'Open Skydive visual actions: mark, arrow, draw, or clear.',
        },
      },
    },
  },
  {
    name: 'skydive_act',
    description:
      'Validate and optionally execute desktop actions (click, doubleClick, rightClick, move, drag, scroll, type, key, wait) or a natural local command. Dry-run by default; pass live: true with an active Open Skydive desktop bridge to run through the approval gate and pointer takeover monitor.',
    inputSchema: {
      type: 'object',
      properties: {
        actions: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object' } },
        command: { type: 'string', description: 'Natural local command in English or Chinese (e.g. "scroll down").' },
        goal: { type: 'string', description: 'Short label shown in the desktop approval bar.' },
        live: { type: 'boolean', description: 'Set true to dispatch to the running Open Skydive desktop bridge.' },
        ocr_lang: { type: 'string' },
        image_path: { type: 'string' },
        image_url: { type: 'string' },
      },
    },
  },
  {
    name: 'skydive_stop',
    description: 'Stop any active Open Skydive desktop task, cancel pending approvals, and optionally clear overlays.',
    inputSchema: {
      type: 'object',
      properties: {
        clear: { type: 'boolean', description: 'Also clear screen annotations (default: true).' },
      },
    },
  },
]

const TOOL_NAMES = new Set(TOOLS.map((t) => t.name))

function cleanLabel(text) {
  return String(text || '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, 60)
}

export function createMcpServer({
  capture = captureNative,
  ocr = createOcrReader(),
  bridge = createBridgeClient(),
  valen = { ask: askValen, locate: locateWithValen },
  env = process.env,
} = {}) {
  let pending = new AbortController()

  async function getImage(args = {}, signal) {
    if (args.image_url !== undefined) {
      splitDataUrl(args.image_url)
      return args.image_url
    }
    if (args.image_path !== undefined) return readImageFile(args.image_path)
    if (bridge) return bridge.observe(signal)
    return capture(signal)
  }

  async function runTool(name, args = {}, signal) {
    for (const key of ['live', 'annotate', 'include_screen', 'include_ocr', 'clear']) {
      if (args[key] !== undefined && typeof args[key] !== 'boolean') throw Error(key + ' must be a boolean')
    }
    if (name !== 'skydive_stop') {
      signal = signal ? AbortSignal.any([pending.signal, signal]) : pending.signal
      signal.throwIfAborted()
    }
    if (name === 'skydive_observe') {
      const dataUrl = await getImage(args, signal)
      signal.throwIfAborted()
      const { mimeType, data } = splitDataUrl(dataUrl)
      const meta = { source: args.image_url || args.image_path ? 'input' : bridge ? 'bridge' : 'native', mimeType }
      if (args.include_ocr) {
        const lang = args.ocr_lang || env.SKYDIVE_OCR_LANG || 'eng'
        meta.ocr = await ocr.scan(dataUrl, signal, lang)
      }
      return {
        content: [
          { type: 'image', data, mimeType },
          { type: 'text', text: JSON.stringify(meta, null, 2) },
        ],
      }
    }

    if (name === 'skydive_locate') {
      const dataUrl = await getImage(args, signal)
      signal.throwIfAborted()
      const result = await valen.locate({
        image: dataUrl,
        target: args.target,
        model: args.model || env.VALEN_MODEL,
        baseUrl: env.VALEN_API_URL,
        apiKey: env.VALEN_API_KEY,
        signal,
      })
      signal.throwIfAborted()
      if (args.annotate) {
        const label = cleanLabel(args.label || args.target)
        const markAction = action({
          name: 'mark',
          x: result.x,
          y: result.y,
          width: Math.max(24, result.width),
          height: Math.max(24, result.height),
          shape: 'box',
          color: args.color || 'blue',
          ...(label && { label }),
        })
        if (bridge) {
          await bridge.annotate([markAction], signal)
          result.annotated = true
        } else {
          result.annotated = false
          result.annotation = markAction
        }
      }
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
    }

    if (name === 'skydive_decide') {
      const attach = args.image_url !== undefined || args.image_path !== undefined || (args.include_screen ?? args.text === undefined)
      const dataUrl = attach ? await getImage(args, signal) : undefined
      signal.throwIfAborted()
      const result = await valen.ask({
        image: dataUrl,
        text: args.text,
        questions: args.questions,
        model: args.model || env.VALEN_MODEL,
        baseUrl: env.VALEN_API_URL,
        apiKey: env.VALEN_API_KEY,
        temperature: args.temperature,
        signal,
      })
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
    }

    if (name === 'skydive_annotate') {
      if (!Array.isArray(args.actions) || !args.actions.length || args.actions.length > 8) {
        throw Error('actions must be an array of 1 to 8 visual actions')
      }
      const list = args.actions.map(action)
      if (list.some((a) => !overlayActions.has(a.name))) {
        throw Error('skydive_annotate only accepts visual actions: mark, arrow, draw, clear')
      }
      if (!bridge) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  mode: 'dry-run',
                  actions: list,
                  descriptions: list.map(describe),
                  note: 'Start Open Skydive with SKYDIVE_MCP_PORT and SKYDIVE_MCP_TOKEN to draw live annotations on screen.',
                },
                null,
                2,
              ),
            },
          ],
        }
      }
      const res = await bridge.annotate(list, signal)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ mode: 'live', count: res.count, descriptions: list.map(describe) }, null, 2),
          },
        ],
      }
    }

    if (name === 'skydive_act') {
      if (args.actions !== undefined && args.command !== undefined) {
        throw Error('Provide either actions or command, not both')
      }
      const live = args.live === true
      const cmd = !args.actions && typeof args.command === 'string' ? args.command.trim() : ''
      if (live && cmd) {
        if (!bridge) {
          throw Error('Desktop bridge not configured. Set SKYDIVE_MCP_PORT and SKYDIVE_MCP_TOKEN on both Open Skydive and the MCP server.')
        }
        // Validate syntax locally first, then hand the command to the desktop Session so
        // local OCR and post-hover verifyOcrClick execute against the live screen.
        const planned = planLocal(cmd).filter((a) => a.name !== 'done')
        if (!planned.length || planned.length > 8) throw Error('Command did not produce 1 to 8 actions')
        const res = await bridge.submit(cmd, signal)
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ mode: 'live', command: cmd, state: res.state }, null, 2),
            },
          ],
        }
      }
      const raw = args.actions || (cmd ? planLocal(cmd).filter((a) => a.name !== 'done') : null)
      if (!Array.isArray(raw) || !raw.length || raw.length > 8) {
        throw Error('Provide 1 to 8 actions or a valid local command')
      }
      const resolved = []
      let labels = null
      for (const item of raw) {
        if (item?.name === 'locate') {
          if (live) throw Error('Use command (not raw locate actions) for live OCR label clicks')
          if (!labels) {
            const dataUrl = await getImage(args, signal)
            labels = await ocr.scan(dataUrl, signal, args.ocr_lang || env.SKYDIVE_OCR_LANG || 'eng')
          }
          resolved.push(action(resolveLabel(item, labels)))
        } else {
          resolved.push(action(item))
        }
      }
      if (!live) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  mode: 'dry-run',
                  actions: resolved,
                  descriptions: resolved.map(describe),
                  note: 'Pass live: true with an active Open Skydive desktop bridge to execute with approval and pointer takeover.',
                },
                null,
                2,
              ),
            },
          ],
        }
      }
      if (!bridge) {
        throw Error('Desktop bridge not configured. Set SKYDIVE_MCP_PORT and SKYDIVE_MCP_TOKEN on both Open Skydive and the MCP server.')
      }
      const res = await bridge.act(resolved, args.goal || 'MCP action', signal)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { mode: 'live', count: res.count, state: res.state, descriptions: resolved.map(describe) },
              null,
              2,
            ),
          },
        ],
      }
    }

    if (name === 'skydive_stop') {
      const previous = pending
      pending = new AbortController()
      previous.abort(Error('Cancelled by skydive_stop'))
      if (!bridge) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ mode: 'dry-run', stopped: false }, null, 2) }],
        }
      }
      await bridge.stop(args.clear !== false, signal)
      return {
        content: [{ type: 'text', text: JSON.stringify({ mode: 'live', stopped: true }, null, 2) }],
      }
    }

    throw Error(`Unknown tool: ${name}`)
  }

  async function handleMessage(msg, signal) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC request' } }
    }
    const { id, method, params } = msg
    if (id === undefined) return null
    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL,
            capabilities: { tools: {} },
            serverInfo: { name: 'open-skydive', version: manifest.version },
          },
        }
      }
      if (method === 'ping') return { jsonrpc: '2.0', id, result: {} }
      if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } }
      if (method === 'tools/call') {
        if (!TOOL_NAMES.has(params?.name)) {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${params?.name}` } }
        }
        if (params.arguments !== undefined && (typeof params.arguments !== 'object' || params.arguments === null || Array.isArray(params.arguments))) {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: 'arguments must be an object' } }
        }
        try {
          const result = await runTool(params.name, params.arguments || {}, signal)
          return { jsonrpc: '2.0', id, result }
        } catch (err) {
          return {
            jsonrpc: '2.0',
            id,
            result: { isError: true, content: [{ type: 'text', text: err?.message || 'Tool execution failed' }] },
          }
        }
      }
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }
    } catch (err) {
      return { jsonrpc: '2.0', id, error: { code: -32603, message: err?.message || 'Internal error' } }
    }
  }

  function startStdio(input = process.stdin, output = process.stdout) {
    const rl = createInterface({ input, crlfDelay: Infinity })
    let queue = Promise.resolve()
    const emit = (obj) => {
      if (!output.destroyed && output.writable) output.write(JSON.stringify(obj) + '\n')
    }
    rl.on('line', (line) => {
      const trimmed = line.trim()
      if (!trimmed) return
      let parsed
      try {
        parsed = JSON.parse(trimmed)
      } catch {
        emit({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
        return
      }
      // Keep ping and emergency stop responsive even if a network tool call is in flight.
      const immediate =
        parsed?.method === 'ping' ||
        (parsed?.method === 'tools/call' && parsed?.params?.name === 'skydive_stop')
      // Bind queued calls to their original stop signal before they start.
      const signal = pending.signal
      const run = async () => {
        const reply = await handleMessage(parsed, immediate ? undefined : signal)
        if (reply) emit(reply)
      }
      if (immediate) {
        const response = run().catch(() => {})
        // A valid stop starts a fresh queue, independent of slow cancelled providers.
        if (signal.aborted) queue = response
      } else {
        queue = queue.then(run).catch(() => {})
      }
    })
    return rl
  }

  return { handleMessage, runTool, startStdio }
}

function isMain() {
  if (!process.argv[1]) return false
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
  } catch {
    return false
  }
}

if (isMain()) {
  createMcpServer().startStdio()
}
