// The AudioContext provides mono PCM at the rate chosen by the active backend.
class Microphone extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buffer = new Float32Array(Math.floor(sampleRate / 100))
    this.at = 0
  }
  process(inputs) {
    const samples = inputs[0]?.[0]
    if (samples)
      for (const sample of samples) {
        this.buffer[this.at++] = sample
        if (this.at === this.buffer.length) {
          this.port.postMessage(this.buffer)
          this.at = 0
        }
      }
    return true
  }
}
registerProcessor('microphone', Microphone)
