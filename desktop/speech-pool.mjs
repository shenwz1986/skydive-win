import { Worker } from 'node:worker_threads'

// Load only on start(). Keep a single recognizer, never a recording, between runs.
export class SpeechPool {
  constructor(WorkerType = Worker) {
    this.WorkerType = WorkerType
    this.generation = 0
  }

  start({ path, speed = 'normal', onText, onReady, onError, lookahead = false }) {
    if (path !== this.path || speed !== this.speed) this.close()
    else this.stop()
    clearTimeout(this.timer)
    const generation = (this.generation = (this.generation + 1) >>> 0 || 1)
    this.run = { generation, onText, onReady, onError }
    try {
      if (!this.worker) {
        this.path = path
        this.speed = speed
        this.active = new Uint32Array(new SharedArrayBuffer(4))
        const worker = (this.worker = new this.WorkerType(new URL('./speech-worker.mjs', import.meta.url), {
          workerData: { path, speed, active: this.active },
        }))
        worker.on('error', (error) => this.fail(worker, error))
        worker.on('exit', (code) => this.fail(worker, Error('Speech worker exited: ' + code)))
        worker.on('message', (data) => {
          const run = this.run
          if (worker !== this.worker || !run || data.generation !== run.generation) return
          if (data.ready) run.onReady?.()
          else run.onText(data.text, data.final)
        })
      }
      Atomics.store(this.active, 0, generation)
      this.worker.postMessage({ type: 'start', generation, lookahead: speed === 'fast' && lookahead })
    } catch (error) {
      this.fail(this.worker, error)
    }
  }

  push(samples) {
    if (!this.run) return
    try {
      this.worker.postMessage({ type: 'pcm', generation: this.run.generation, samples })
    } catch (error) {
      this.fail(this.worker, error)
    }
  }

  stop() {
    if (!this.run) return
    const { generation } = this.run
    this.run = null
    // Invalidate already queued PCM without waiting for the worker's event loop.
    Atomics.store(this.active, 0, 0)
    try {
      this.worker.postMessage({ type: 'reset', generation })
    } catch {
      this.close()
      return
    }
    this.timer = setTimeout(() => this.close(), 45000)
    this.timer.unref?.()
  }

  fail(worker, error) {
    if (worker !== this.worker) return
    const run = this.run
    this.close()
    run?.onError?.(error)
  }

  close() {
    clearTimeout(this.timer)
    this.run = null
    const worker = this.worker
    this.worker = null
    if (worker) {
      Atomics.store(this.active, 0, 0)
      try {
        worker.postMessage({ type: 'close' })
      } catch {
        void worker.terminate()
      }
    }
  }
}
