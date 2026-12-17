let microphone,
  audioContext,
  deviceRun = 0
const stopTracks = (s) => s?.getTracks().forEach((t) => t.stop())

export function endMic() {
  deviceRun++
  stopTracks(microphone)
  microphone = null
  if (audioContext) audioContext.close().catch(() => {})
  audioContext = null
}
export async function openMic(rate) {
  const run = ++deviceRun
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  })
  if (run !== deviceRun) {
    stopTracks(stream)
    return
  }
  microphone = stream
  const context = (audioContext = new AudioContext({ sampleRate: rate }))
  await context.audioWorklet.addModule(new URL('./audio-worklet.js', import.meta.url))
  if (run !== deviceRun) return
  const source = context.createMediaStreamSource(stream)
  const processor = new AudioWorkletNode(context, 'microphone', { numberOfOutputs: 1, channelCount: 1 })
  const silent = context.createGain()
  silent.gain.value = 0
  processor.port.onmessage = ({ data }) => {
    if (run === deviceRun) window.sky.audio(data)
  }
  stream.getAudioTracks()[0].onended = () => window.sky.call('mic', false)
  source.connect(processor).connect(silent).connect(context.destination)
  await context.resume()
  return true
}
