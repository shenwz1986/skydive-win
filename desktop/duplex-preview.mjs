import { action } from '../src/actions.mjs'
import { planLocal, withdrawn } from '../src/local.mjs'
import { resolveLabel } from './ocr.mjs'

const lifetime = 1200

// Partial transcripts are revisable. Only accept a single explicit request for
// a text target, even if the final planner could handle a more complex task.
function previewLabel(text) {
  if (typeof text !== 'string' || text.length > 140 || /[\r\n;,；，]/.test(text)) return
  const command = text
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:please |请\s*(?:帮我\s*)?|帮我\s*)/i, '')
    .replace(/^点一下/, '点击')
    .replace(/^click on /i, 'click ')
    .replace(/[.!。！]$/, '')
  if (
    withdrawn(command) ||
    /不|别|勿|或|然后|再|并|和|以及|改成|改为|还是|输入|填写|粘贴|如果|除非|要是|假如/.test(command)
  )
    return
  if (/\b(?:no|not|never|instead|or|and|then|if|unless|when|type|enter|paste|write|maybe)\b/i.test(command))
    return
  try {
    const [target, end] = planLocal(command)
    if (target.name !== 'locate' || end.name !== 'done') return
    const { label } = target
    if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{1,89}$/u.test(label) || !/\p{L}/u.test(label)) return
    if (
      /点击|单击|双击|右击|圈出|标注|\b(?:click|mark|circle|highlight)\b|^(on|the|this|that|it|这里|那里|这个|那个)$/i.test(
        label,
      )
    )
      return
    return label.toLowerCase()
  } catch {
    // Incomplete or unsupported commands wait for the final transcript.
  }
}

export class DuplexPreview {
  constructor({ scan, mark, clear, focus }) {
    this.scan = scan
    this.mark = mark
    this.clear = clear
    this.focus = focus
  }

  partial(text) {
    const label = previewLabel(text)
    const focus = label && this.#focus()
    if (focus == null) return this.cancel()
    if (this.current?.label === label && this.current.focus === focus) return
    this.cancel()
    const job = { label, focus, controller: new AbortController(), deadline: performance.now() + lifetime }
    this.current = job
    job.debounce = setTimeout(() => {
      job.ready = true
      void this.#run()
    }, 95)
    job.expiry = setTimeout(() => {
      if (this.current === job) this.cancel()
    }, lifetime)
  }

  cancel() {
    const job = this.current
    if (!job) return
    this.current = null
    clearTimeout(job.debounce)
    clearTimeout(job.expiry)
    clearInterval(job.watch)
    job.controller.abort()
    if (job.shown) this.clear()
  }

  #focus() {
    try {
      const id = this.focus()
      if (Number.isFinite(id) || (typeof id === 'string' && id.trim())) return id
    } catch {
      // A missing foreground window is never a safe preview target.
    }
  }

  async #run() {
    const job = this.current
    if (!job?.ready || this.scanning) return
    this.scanning = true
    try {
      if (performance.now() >= job.deadline || this.#focus() !== job.focus) return
      job.watch = setInterval(() => {
        if (this.current === job && this.#focus() !== job.focus) this.cancel()
      }, 120)
      const labels = await this.scan(job.controller.signal)
      if (this.current !== job || performance.now() >= job.deadline || this.#focus() !== job.focus) return
      const ring = action(resolveLabel({ label: job.label, gesture: 'mark' }, labels))
      this.mark({ ...ring, preview: true })
      job.shown = true
    } catch {
      // No speculative fallback on cancellation, failed OCR or ambiguous labels.
    } finally {
      if (!job.shown) clearInterval(job.watch)
      // An aborted scan may still be running. Keep only the latest revision
      // and start it after the old promise settles and its debounce has elapsed.
      this.scanning = false
      if (this.current !== job) void this.#run()
    }
  }
}
