import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { SpeechPool } from '../desktop/speech-pool.mjs'
import { runSpeechWorker } from '../desktop/speech-worker.mjs'

// Drive both sides of the real protocol. Control delivery independently to
// reproduce audio queued before mute and transcripts already in transit.
function fixture() {
  const workers = []
  const events = []
  class MockWorker extends EventEmitter {
    incoming = []
    outgoing = []
    port = new EventEmitter()
    resets = 0
    decoded = 0
    terminated = false
    constructor(url, { workerData }) {
      super()
      workers.push(this)
      const owner = this
      this.port.postMessage = (data) => this.outgoing.push(data)
      this.port.close = () => {
        this.terminated = true
      }
      runSpeechWorker(
        this.port,
        workerData,
        class {
          text = ''
          constructor(path, emit, speed) {
            owner.path = path
            owner.speed = speed
            this.emit = emit
          }
          reset() {
            owner.resets++
            this.text = ''
          }
          push(samples) {
            owner.decoded++
            this.text += samples[0]
            this.emit(this.text, samples[0] > 1)
          }
        },
      )
    }
    postMessage(data) {
      this.incoming.push(data)
    }
    decode() {
      for (const data of this.incoming.splice(0)) this.port.emit('message', data)
    }
    flush() {
      this.decode()
      for (const data of this.outgoing.splice(0)) this.emit('message', data)
    }
    terminate() {
      this.terminated = true
    }
  }
  const pool = new SpeechPool(MockWorker)
  const start = (label, speed = 'normal', path = 'model') =>
    pool.start({
      speed,
      path,
      onReady: () => events.push([label, 'ready']),
      onText: (text, final) => events.push([label, text, final]),
      onError: () => events.push([label, 'error']),
    })
  const push = (n) => pool.push(Float32Array.of(n))
  return { pool, start, push, workers, events }
}

test('lazy load, reuse for 45 seconds from mute, and release on close', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { pool, start, push, events, workers } = fixture()
  pool.stop()
  push(1)
  assert.equal(workers.length, 0)
  start('first')
  const [worker] = workers
  push(1)
  worker.flush()
  pool.stop()
  worker.flush()
  assert.equal(worker.resets, 1)
  push(8)
  assert.equal(worker.incoming.length, 0)
  t.mock.timers.tick(44999)
  start('second')
  t.mock.timers.tick(45000)
  push(2)
  worker.flush()
  assert.equal(workers.length, 1)
  assert.equal(worker.terminated, false)
  assert.deepEqual(events, [
    ['first', 'ready'],
    ['first', '1', false],
    ['second', 'ready'],
    ['second', '2', true],
  ])
  pool.stop()
  t.mock.timers.tick(44999)
  pool.stop()
  assert.equal(worker.terminated, false)
  t.mock.timers.tick(1)
  worker.flush()
  assert.equal(worker.terminated, true)
  start('third')
  assert.equal(workers.length, 2)
  pool.close()
  pool.close()
  workers[1].flush()
  assert.equal(workers[1].terminated, true)
})

test('muting discards queued PCM and old ready, partial and final messages even after restart', () => {
  const { pool, start, push, events, workers } = fixture()
  start('old')
  const [worker] = workers
  push(1)
  push(2)
  worker.decode()
  push(3)
  pool.stop()
  start('new')
  push(4)
  worker.flush()
  assert.equal(worker.decoded, 3)
  assert.equal(worker.resets, 1)
  assert.deepEqual(events, [
    ['new', 'ready'],
    ['new', '4', true],
  ])
  push(5)
  worker.decode()
  pool.stop()
  worker.flush()
  assert.equal(events.length, 2)
  pool.close()
})

test('speed and model changes replace workers, while late exits cannot affect the new run', () => {
  const { pool, start, push, events, workers } = fixture()
  start('first')
  start('fast', 'fast')
  pool.stop()
  start('other', 'fast', 'other-model')
  const [a, b, c] = workers
  a.flush()
  b.flush()
  assert.ok(a.terminated && b.terminated)
  assert.deepEqual([b.speed, c.path], ['fast', 'other-model'])
  a.emit('exit', 1)
  b.emit('error', Error('late'))
  push(2)
  c.flush()
  assert.deepEqual(events, [
    ['other', 'ready'],
    ['other', '2', true],
  ])
  c.emit('error', Error('decoder failed'))
  c.emit('exit', 1)
  c.flush()
  assert.ok(c.terminated)
  assert.deepEqual(events.slice(2), [['other', 'error']])
  start('after error', 'fast', 'other-model')
  workers[3].emit('exit', 0)
  assert.deepEqual(events.at(-1), ['after error', 'error'])
  pool.close()
})

test('a real worker with a missing local model reports failure and releases the pool', async () => {
  const pool = new SpeechPool()
  try {
    const error = await new Promise((resolve, reject) =>
      pool.start({
        path: new URL('./missing-voice-fixture/', import.meta.url).pathname,
        onReady: () => reject(Error('Unexpected speech model')),
        onError: resolve,
      }),
    )
    assert.match(error.message, /缺少本地语音包/)
  } finally {
    pool.close()
  }
})

test('closing during startup invalidates all queued audio before the worker shuts down', () => {
  const { pool, start, push, workers, events } = fixture()
  start('loading')
  push(1)
  pool.close()
  const [worker] = workers
  assert.equal(worker.terminated, false)
  worker.flush()
  assert.equal(worker.terminated, true)
  assert.equal(worker.decoded, 0)
  assert.deepEqual(events, [])
})
