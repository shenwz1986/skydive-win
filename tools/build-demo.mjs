import { fieldGuide } from './field-guide.mjs'
import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const bundle = async (entry) =>
  (
    await build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      format: 'esm',
      platform: 'browser',
      write: false,
      charset: 'utf8',
      target: 'es2022',
      define: { 'window.sky': 'undefined' },
    })
  ).outputFiles[0].text
const js = await bundle('ui/app.mjs')
const style = await bundle('ui/style.css')
const hash = createHash('sha256').update(js).digest('base64')
const license = await readFile('LICENSE', 'utf8')
const html = (await readFile('ui/index.html', 'utf8'))
  .replace('<!doctype html>', () => `<!doctype html>\n<!-- Open Skydive\n${license}-->\n`)
  .replace('<link rel="stylesheet" href="./style.css">', () => '<style>' + style + '</style>')
  .replace(
    '<script type="module" src="./app.mjs"></script>',
    () => '<script type="module">' + js + '</script>',
  )
  .replace("default-src 'self';", "default-src 'none'; connect-src 'none'; script-src 'sha256-" + hash + "';")
if (html.includes('AUTH_TOKEN') || html.includes('OPENAI_API_KEY'))
  throw Error('Unexpected configuration in demo')
await mkdir('out', { recursive: true })
await writeFile('out/open-skydive.html', html)
console.log('Wrote out/open-skydive.html (' + Buffer.byteLength(html) + ' bytes)')

// Keep the README downloads reproducible without requiring a desktop runtime.
if (process.argv.includes('--docs')) {
  await writeFile('docs/open-skydive.html', html)
  for (const zh of [false, true]) {
    const name = zh ? 'field-guide-zh' : 'field-guide'
    await writeFile('docs/' + name + '.html', await fieldGuide(zh))
  }
}
