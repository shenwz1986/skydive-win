// Original score from docs/moon-beat/instrument.html. Render only after the user opens the sampler.
export function makeScore() {
  // Original four-bar D minor loop. A sixteenth at 125 BPM is exactly 120 ms.
  const rate = 32000,
    tick = 0.12,
    frame = 3840,
    length = 64 * frame
  const pair = (n = length) => [new Float32Array(n), new Float32Array(n)]
  const stems = [pair(), pair(), pair(), pair()]
  const accents = [pair(16800), pair(16800), pair(38400)]
  const pads = Array.from({ length: 5 }, () => new Uint8Array(64))
  const roots = [38, 34, 41, 36]
  const chords = [
    [62, 65, 69, 72],
    [58, 62, 65, 69],
    [60, 65, 69, 72],
    [60, 64, 67, 74],
  ]
  const hook = [
    [
      [0, 74, 2],
      [3, 77],
      [4, 81, 2],
      [6, 79],
      [7, 77],
      [10, 72, 2],
      [12, 69],
      [14, 72],
    ],
    [
      [0, 74, 2],
      [3, 77],
      [4, 81],
      [6, 84, 2],
      [9, 81],
      [10, 77, 2],
      [13, 76],
      [14, 74],
    ],
    [
      [0, 72, 2],
      [3, 69],
      [4, 77, 3],
      [7, 81],
      [9, 79],
      [10, 77],
      [12, 72, 2],
      [15, 69],
    ],
    [
      [0, 67, 2],
      [2, 72],
      [4, 76, 2],
      [6, 79],
      [7, 76],
      [10, 74, 2],
      [12, 72],
      [14, 76],
      [15, 77],
    ],
  ]
  const tau = 2 * Math.PI,
    sin = Math.sin,
    exp = Math.exp
  const hz = (n) => 440 * 2 ** ((n - 69) / 12)
  let seed = 103
  const noise = () => (seed = (Math.imul(1664525, seed) + 1013904223) | 0) / 2147483648
  const fade = (t, d, attack = 0.003, release = 0.04) =>
    Math.max(0, Math.min(1, t / attack, (d - t) / release))
  function add(out, step, d, voice, pan = 0, offset = 0) {
    const n = Math.floor(d * rate),
      l = 1 - Math.max(0, pan),
      r = 1 + Math.min(0, pan)
    let pos = Math.round(frame * step + offset * rate) % out[0].length
    for (let i = 0; i < n; i++) {
      const a = voice(i / rate, d)
      out[0][pos] += a * l
      out[1][pos] += a * r
      if (++pos === out[0].length) pos = 0
    }
  }
  function note(step, n, units = 1) {
    pads[0][step] = 2
    const w = tau * hz(n)
    const length = units * tick + 0.28
    const pan = 0.12 * sin(step * 2)
    // A woody attack, two detuned partials, then a dotted-eighth stereo echo.
    add(
      stems[0],
      step,
      length,
      (t, d) => {
        const p = w * t,
          punch = exp(-t * 24)
        const wave =
          0.55 * sin(p + 0.8 * punch * sin(p * 2)) +
          0.21 * sin(p * 1.004) +
          0.17 * sin(p * 2.001) +
          0.13 * sin(0.5 * p)
        return 0.32 * (wave + 0.21 * punch * sin(3.01 * p)) * fade(t, d) * exp(-t * (units > 1 ? 6 : 8))
      },
      pan,
    )
    for (const e of [1, 2])
      add(
        stems[0],
        step + 3 * e,
        0.35,
        (t, d) => 0.22 * (e === 1 ? 0.27 : 0.1) * sin(t * w) * exp(-t * 8) * fade(t, d, 0.005),
        e === 1 ? 0.55 : -0.6,
      )
  }
  function kick(out, step, gain = 1) {
    add(out, step, 0.34, (t, d) => {
      const p = tau * (49 * t + 3.9 * (1 - exp(-t * 48)) + 0.5 * (1 - exp(-t * 380)))
      return (
        gain *
        (0.48 * Math.tanh(1.8 * sin(p)) * exp(-9 * t) + 0.12 * noise() * exp(-220 * t)) *
        fade(t, d, 0.0006, 0.08)
      )
    })
  }
  function clap(out, step, gain = 1) {
    let l = 0,
      m = 0
    add(
      out,
      step,
      0.26,
      (t, d) => {
        const v = noise()
        l += 0.58 * (v - l)
        m += 0.17 * (v - m)
        const env = t < 0.032 ? 0.85 * exp(-100 * (t % 0.0107)) : exp(-19 * (t - 0.032))
        return (
          gain * ((l - m) * 0.62 * env + 0.095 * sin(t * tau * 192) * exp(-28 * t)) * fade(t, d, 0.001, 0.04)
        )
      },
      -0.09,
    )
  }
  function hat(out, step, amt, open = false, offset = 0, pan = 0.15) {
    let last = 0
    add(
      out,
      step,
      open ? 0.24 : 0.082,
      (t, d) => {
        const v = noise(),
          hp = v - last
        last = v
        return (
          amt *
          (0.64 * hp + 0.18 * sin(t * 37600) * sin(t * 29000)) *
          exp(-t * (open ? 18 : 60)) *
          fade(t, d, 0.0004, 0.02)
        )
      },
      pan,
      offset,
    )
  }
  function bass(out, step, n, duration, volume = 1) {
    const w = tau * hz(n)
    add(out, step, duration, (t, d) => {
      const p = t * w + 0.24 * (1 - exp(-50 * t))
      const bright = exp(-15 * t)
      const v = sin(p) + 0.44 * sin(2 * p) + (0.14 + 0.34 * bright) * sin(3 * p) + 0.15 * bright * sin(5 * p)
      return 0.305 * volume * Math.tanh(1.4 * v) * fade(t, d, 0.004, 0.046) * exp(-2.0 * t)
    })
  }
  const saw = (p) => 2 * (p % 1) - 1
  for (let b = 0; b < 4; b++) {
    const start = 16 * b,
      chord = chords[b]
    for (const [s, n, d] of hook[b]) note(start + s, n, d)
    for (let n = 0; n < 4; n++) {
      const w = tau * hz(chord[n] - 12)
      add(
        stems[0],
        start,
        2.36,
        (t, d) => {
          const swell = 0.36 + 0.64 * Math.min(1, (t % 0.48) * 5)
          return (
            0.044 *
            swell *
            (sin(w * t) + 0.4 * sin(w * t * 2.002) + 0.4 * sin(w * t * 0.994)) *
            fade(t, d, 0.074, 0.47)
          )
        },
        (n - 1.5) * 0.32,
      )
    }
    for (const s of [0, 4, 8, 12]) {
      kick(stems[1], start + s)
      pads[1][start + s] = 2
      if (s === 4 || s === 12) {
        clap(stems[1], start + s)
        pads[2][start + s] = 2
      }
      hat(stems[1], start + s + 2, 0.14, true)
      pads[2][start + s + 2] = 1
      hat(stems[1], start + s + 3, 0.065, false, 0.013, -0.29)
      hat(stems[3], start + s + 1, 0.104, false, 0.007, -0.3)
      hat(stems[3], start + s + 3.5, 0.067, false, 0.004, 0.48)
    }
    if (b % 2 === 1) {
      kick(stems[1], start + 15, 0.52)
      pads[1][start + 15] = 1
      clap(stems[1], start + 14, 0.44)
    }
    for (const [s, p, d] of [
      [0, 0, 0.17],
      [2, 0, 0.218],
      [5, 12, 0.093],
      [6, 0, 0.215],
      [9, 0, 0.09],
      [10, 7, 0.178],
      [12, 0, 0.146],
      [14, 12, 0.132],
      [15, 7, 0.104],
    ]) {
      bass(stems[2], start + s, roots[b] + p, d, s % 4 === 0 ? 0.47 : 1)
      pads[3][start + s] = 2
    }
    for (const s of [0, 2, 3, 6, 7, 8, 10, 11, 13, 14, 15]) {
      const full = [0, 2, 6, 8, 10, 14].includes(s)
      pads[4][start + s] = full ? 2 : 1
      const d = full ? 0.204 : 0.082
      for (let i = 0; i < 3; i++) {
        const f = hz(chord[i]),
          g = full ? 0.085 : 0.044
        for (const side of [-1, 1]) {
          let previous = 0
          add(
            stems[3],
            start + s,
            d,
            (t, d) => {
              const p = f * t
              const raw = saw(p * (1 + side * 0.007)) + 0.78 * saw(p * (1 - side * 0.002)) + 0.38 * saw(p * 2)
              previous += (0.2 + 0.44 * exp(-24 * t)) * (raw - previous)
              return (
                g *
                previous *
                fade(t, d, 0.006, 0.046) *
                (0.6 + 0.4 * Math.min(1, ((s * tick + t) % 0.48) * 8))
              )
            },
            side * 0.58,
          )
        }
      }
      const arp = tau * hz(chord[(s + b) % 4] + 12)
      add(
        stems[3],
        start + s,
        0.154,
        (t, d) => 0.084 * sin(arp * t + 0.5 * sin(arp * t * 2)) * exp(-t * 13) * fade(t, d),
        0.36 * sin(s),
      )
    }
  }
  // Transients acknowledge each pad at the instant it is pressed.
  clap(accents[0], 0, 0.96)
  hat(accents[0], 0, 0.174, true)
  bass(accents[1], 0, 38, 0.22, 0.88)
  for (const side of [-1, 1]) {
    let lp = 0
    add(
      accents[2],
      0,
      1.19,
      (t, d) => {
        const v = noise()
        lp += 0.32 * (v - lp)
        return (
          ((v - lp) * 0.24 + 0.105 * sin(tau * (155 * t + 308 * t * t))) *
          exp(-t * 3.6) *
          fade(t, d, 0.002, 0.18)
        )
      },
      side * 0.83,
    )
  }
  return { rate, length, tick, pads, stems, accents }
}
