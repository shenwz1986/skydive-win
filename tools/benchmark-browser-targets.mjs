// An independent, empty Chromium profile. Browser introspection is restricted
// to preparing the starting state and checking results. No browser data, DOM
// hints or expected answers go to the agent.
import { readFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const todoURL = 'https://demo.playwright.dev/todomvc/'
const settingsURL = 'chrome://settings/'
const files = new Map([
  ['', 'index.html'],
  ['base.css', 'base.css'],
  ['index.css', 'index.css'],
  ['js/director.js', 'js/director.js'],
  ['js/bundle.js', 'js/bundle.js'],
])
const tasks = {
  todos: {
    start: todoURL,
    links: { Active: '#/active', Completed: '#/completed', All: '#/' },
  },
  settings: {
    start: settingsURL,
    links: {
      Appearance: 'appearance',
      Performance: 'performance',
      Languages: 'languages',
      System: 'system',
      Accessibility: 'accessibility',
      'Search engine': 'search',
    },
  },
}

export function expectedSteps(task, sequence) {
  if (!Object.hasOwn(tasks, task)) throw Error('Unknown browser task')
  const { links, start } = tasks[task]
  const labels = sequence ? sequence.split(',').map((s) => s.trim()) : Object.keys(links).slice(0, 3)
  if (
    !labels.length ||
    labels.length > 3 ||
    new Set(labels).size !== labels.length ||
    labels.some((label) => !Object.hasOwn(links, label)) ||
    (task === 'todos' && labels[0] === 'All')
  )
    throw Error('Expected distinct in-scope destinations')
  return labels.map((label) => ({ label, href: start + links[label] }))
}

const todoItems = ['Scout the north ridge', 'Check the weather', 'Pack a climbing rope', 'Book a campsite']
const todoView = {
  All: todoItems,
  Active: todoItems.filter((_, i) => i % 2 === 0),
  Completed: todoItems.filter((_, i) => i % 2 === 1),
}

function link(page, task, href) {
  const path = href.slice(tasks[task].start.length)
  return page.locator(
    task === 'todos' ? '.filters a[href="' + path + '"]' : 'settings-menu a[href="/' + path + '"]',
  )
}

async function prepareTodos(page) {
  const input = page.locator('.new-todo')
  for (const text of todoItems) {
    await input.fill(text)
    await input.press('Enter')
  }
  for (const i of [1, 3]) await page.locator('.todo-list .toggle').nth(i).check()
  await page.locator('.todo-list .completed').nth(1).waitFor()
}

// Only these five static resources are needed. A local snapshot exercises the
// original scripts and styles without relying on the availability of the site.
async function allowResources(context, task, site) {
  const root = site && (await realpath(site))
  await context.route('**/*', async (route) => {
    const req = route.request()
    const url = req.url()
    if (task === 'settings' && url.startsWith('chrome://')) return route.continue()
    if (task !== 'todos' || req.method() !== 'GET' || !url.startsWith(todoURL)) return route.abort()
    const file = files.get(url.slice(todoURL.length))
    if (!file) return route.abort()
    if (!root) return route.continue()
    try {
      const path = join(root, file)
      if ((await realpath(path)) !== path) return route.abort()
      const body = await readFile(path)
      return route.fulfill({
        body,
        contentType: file.endsWith('.css')
          ? 'text/css'
          : file.endsWith('.js')
            ? 'application/javascript'
            : 'text/html; charset=utf-8',
      })
    } catch {
      return route.abort()
    }
  })
}

// Install only after initial data entry is complete. Navigation is observed in
// the capture phase so that transitions cannot erase the original target.
export function watchBrowser() {
  window.observedClicks = []
  document.addEventListener(
    'click',
    (event) => {
      const anchor = event.composedPath().find((el) => el.tagName === 'A')
      window.observedClicks.push({
        at: Date.now(),
        trusted: event.isTrusted && event.button === 0,
        href: anchor?.href ?? null,
      })
    },
    true,
  )
}

export async function prepareBrowser(context, options, steps) {
  const { task, site } = options
  await allowResources(context, task, site)
  const page = context.pages()[0] || (await context.newPage())
  page.setDefaultTimeout(8500)
  await page.goto(tasks[task].start, { waitUntil: 'domcontentloaded', timeout: 20000 })
  if (task === 'todos') await prepareTodos(page)
  for (const step of steps) await link(page, task, step.href).waitFor({ state: 'visible' })
  await page.evaluate(watchBrowser)
  return page
}

export async function openBrowser(options, steps, io) {
  const { xdo, check, stage } = io
  const [width, height] = xdo('getdisplaygeometry').split(' ').map(Number)
  check(width >= 1200 && height >= 800, 'use at least 1200x800')
  const bounds = { x: 0, y: 0, width, height }
  const env = { LANG: 'en_US.UTF-8', LC_ALL: 'C.UTF-8', XDG_SESSION_TYPE: 'x11' }
  for (const key of [
    'PATH',
    'HOME',
    'TMPDIR',
    'DISPLAY',
    'XAUTHORITY',
    'XDG_RUNTIME_DIR',
    'LD_LIBRARY_PATH',
  ]) {
    if (process.env[key]) env[key] = process.env[key]
  }
  stage('launch Chromium')
  const context = await chromium.launchPersistentContext('', {
    executablePath: options.browser,
    headless: false,
    viewport: null,
    acceptDownloads: false,
    serviceWorkers: 'block',
    locale: 'en-US',
    chromiumSandbox: process.env.SKYDIVE_TEST_NO_SANDBOX !== '1',
    env,
    args: [
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--ozone-platform=x11',
      '--lang=en-US',
      '--window-position=0,0',
      '--window-size=' + width + ',' + height,
      '--force-device-scale-factor=1',
      '--disable-session-crashed-bubble',
      '--disable-search-engine-choice-screen',
      '--no-first-run',
    ],
  })
  try {
    stage('open ' + options.task)
    const page = await prepareBrowser(context, options, steps)
    stage('identify Chromium window')
    // Xvfb is empty before Chromium is launched. Restrict the search to the
    // initialized task, then verify focus with a real pointer calibration.
    const pattern = options.task === 'todos' ? 'TodoMVC' : 'Settings'
    const matches = xdo('search', '--onlyvisible', '--name', pattern).split('\n')
    check(matches.length === 1 && /^\d+$/.test(matches[0]), 'ambiguous browser window')
    const id = Number(matches[0])
    xdo('windowmove', id, 0, 0)
    xdo('windowsize', id, width, height)
    xdo('windowfocus', '--sync', id)
    await page.waitForTimeout(200)
    if (options.task === 'todos') {
      // Real browser zoom increases legibility without changing site markup.
      for (let i = 0; i < (options.zoom ?? 2); i++) xdo('key', 'ctrl+plus')
      await page.waitForTimeout(250)
    }
    stage('calibrate viewport')
    const calibration = { x: Math.round(width * 0.15), y: Math.round(height * 0.68) }
    await page.evaluate(() => {
      document.addEventListener(
        'mousemove',
        (e) => {
          window.observedPointer = { x: e.clientX, y: e.clientY, scale: devicePixelRatio }
        },
        { once: true },
      )
    })
    xdo('mousemove', calibration.x, calibration.y)
    await page.waitForFunction(() => !!window.observedPointer)
    const point = await page.evaluate(() => window.observedPointer)
    const origin = {
      x: calibration.x - point.x * point.scale,
      y: calibration.y - point.y * point.scale,
      scale: point.scale,
    }
    check(Math.abs(origin.x) < 15 && origin.y > 0 && origin.y < height / 3, 'unrecognized viewport')
    check(
      Number(xdo('getwindowfocus')) === id && (await page.evaluate(() => document.hasFocus())),
      'browser focus',
    )
    const scene = { bounds, origin, id, task: options.task, steps, page, context }
    for (const step of steps) {
      const { label, box } = await measure(scene, step)
      check(label === step.label, 'unexpected language or target')
      check(
        box.x >= 0 && box.x + box.width <= width + 1 && box.y >= 0 && box.y + box.height <= height + 1,
        'target out of viewport',
      )
    }
    return scene
  } catch (e) {
    await context.close().catch(() => {})
    throw e
  }
}

export async function measure(scene, step, pixel) {
  const { page, origin, task } = scene
  const el = link(page, task, step.href)
  const info = await el.evaluate(
    (el, { origin, pixel }) => {
      const rect = el.getBoundingClientRect()
      const box = {
        x: rect.x * origin.scale + origin.x,
        y: rect.y * origin.scale + origin.y,
        width: rect.width * origin.scale,
        height: rect.height * origin.scale,
      }
      const x = pixel ? (pixel.x - origin.x) / origin.scale : rect.x + rect.width / 2
      const y = pixel ? (pixel.y - origin.y) / origin.scale : rect.y + rect.height / 2
      let hit = document.elementFromPoint(x, y)
      while (hit?.shadowRoot) {
        const inner = hit.shadowRoot.elementFromPoint(x, y)
        if (!inner || hit === inner) break
        hit = inner
      }
      while (hit && hit !== el) hit = hit.parentNode ?? hit.host
      return { label: el.innerText.trim(), box, onTarget: hit === el, focus: document.hasFocus() }
    },
    { origin, pixel },
  )
  return info
}

export async function verifyDestination(scene, step) {
  const { page, task } = scene
  const el = link(page, task, step.href)
  if (page.url() !== step.href) return false
  if (task === 'settings')
    return el.evaluate((el) => el.matches('[aria-current=page], .selected, [selected]'))
  const selected = await el.evaluate((el) => el.classList.contains('selected'))
  const visible = await page.locator('.todo-list li label:visible').allTextContents()
  return selected && JSON.stringify(visible) === JSON.stringify(todoView[step.label])
}

export async function browserEvents(scene) {
  const events = await scene.page.evaluate(() => window.observedClicks)
  return events.map((e) => ({
    at: e.at,
    trusted: e.trusted,
    target: scene.steps.find((t) => t.href === e.href)?.label ?? null,
  }))
}
