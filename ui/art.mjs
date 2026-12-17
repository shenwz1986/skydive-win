// An original, seeded landscape. The same composition in every palette makes
// a useful, non-sensitive target for visual regression and model tests.
const schemes = {
  sea: [
    '#1260ad',
    '#66b9eb',
    '#ffe4b9',
    '#fff8e6',
    '#b3c6d6',
    '#6995bc',
    '#376d9b',
    '#1e4d7c',
    '#123451',
    '#0c2237',
    '#ff5431',
  ],
  forest: [
    '#125959',
    '#7ac4b7',
    '#ffdfaa',
    '#fffad8',
    '#b3c5aa',
    '#689e91',
    '#347773',
    '#225c54',
    '#153d3a',
    '#082f2e',
    '#ffb435',
  ],
  dusk: [
    '#632c68',
    '#ef7656',
    '#ffda93',
    '#fff5ce',
    '#e6a18a',
    '#c66b65',
    '#89455f',
    '#662e54',
    '#3f2549',
    '#221a37',
    '#ffebc6',
  ],
}
export function paint(canvas, theme) {
  const c = canvas.getContext('2d')
  canvas.width = 2400
  canvas.height = 1040
  c.scale(2, 2)
  let seed = 87613
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const colors = schemes[theme]
  function fill(color) {
    c.fillStyle = color
    c.fill()
  }
  function stroke(color, width) {
    c.lineWidth = width
    c.strokeStyle = color
    c.stroke()
  }
  function path(d, color) {
    c.fillStyle = color
    c.fill(new Path2D(d))
  }
  function circle(x, y, r, color) {
    c.beginPath()
    c.arc(x, y, r, 0, 2 * Math.PI)
    fill(color)
  }
  const sky = c.createLinearGradient(0, 0, 0, 430)
  sky.addColorStop(0, colors[0])
  sky.addColorStop(0.55, colors[1])
  sky.addColorStop(0.93, colors[2])
  c.fillStyle = sky
  c.fillRect(0, 0, 1200, 520)
  const halo = c.createRadialGradient(926, 278, 10, 926, 278, 340)
  halo.addColorStop(0, '#fff5cd99')
  halo.addColorStop(1, '#fff0c800')
  c.fillStyle = halo
  c.fillRect(400, 0, 800, 500)
  circle(945, 283, 83, colors[3])
  for (let i = 0; i < 50; i++) {
    const x = rnd() * 1380 - 90,
      y = 130 + rnd() * 190
    c.save()
    c.translate(x, y)
    c.scale(0.45 + rnd(), 0.15 + rnd() * 0.38)
    c.globalAlpha = 0.06 + rnd() * 0.18
    path('M-170 14 Q-50 8 -30 2 Q-8 -11 6 -5 Q42 -33 66 -7 Q95 -9 109 5 L184 10Z', colors[3])
    c.restore()
  }

  const ridges = [
    [294, 289, 311, 315, 334, 285, 298, 256, 304, 311, 342, 337, 329, 245, 268, 208, 220],
    [249, 285, 299, 328, 324, 356, 325, 312, 341, 330, 383, 371, 348, 322, 268, 290, 250],
    [300, 296, 347, 356, 341, 319, 287, 369, 383, 392, 395, 409, 350, 335, 323, 314, 300],
    [353, 339, 310, 343, 396, 373, 385, 399, 429, 422, 411, 386, 382, 357, 352, 338, 332],
    [408, 372, 413, 415, 456, 437, 441, 483, 464, 450, 423, 414, 385, 391, 408, 371, 354],
    [439, 445, 432, 474, 467, 505, 506, 526, 509, 493, 473, 455, 425, 429, 400, 411, 379],
  ]
  function ridge(arr, layer) {
    const line = []
    function fragment(x, y, x2, y2, spread) {
      if (x2 - x < 2) {
        line.push([x, y])
        return
      }
      const mid = (x + x2) / 2,
        height = (y + y2) / 2 + (rnd() - 0.5) * spread
      fragment(x, y, mid, height, spread * 0.63)
      fragment(mid, height, x2, y2, spread * 0.63)
    }
    for (let i = 0; i < arr.length - 1; i++)
      fragment(i * 75, arr[i], (i + 1) * 75, arr[i + 1], 35 - layer * 4)
    c.beginPath()
    c.moveTo(-5, 535)
    for (const [x, y] of line) c.lineTo(x, y)
    c.lineTo(1205, arr.at(-1))
    c.lineTo(1205, 535)
    c.closePath()
    const fog = c.createLinearGradient(0, 245, 0, 515)
    fog.addColorStop(0, colors[4 + layer])
    fog.addColorStop(1, colors[Math.min(5 + layer, 9)])
    fill(fog)
    if (layer < 3) {
      c.save()
      c.clip()
      for (let i = 8; i < line.length - 1; i += 4) {
        const [x, y] = line[i],
          [px, py] = line[i - 8]
        const len = 15 + rnd() * 65
        c.beginPath()
        c.moveTo(x, y - 1)
        c.lineTo(px, py - 1)
        c.lineTo(x - 12 + rnd() * 22, y + 8 + rnd() * 12)
        c.lineTo(x - len * 0.7, y + len)
        c.globalAlpha = ((py > y ? 0.55 : 0.17) * rnd()) / (layer + 1)
        fill(colors[3])
      }
      c.restore()
    }
    if (layer >= 3)
      for (const [x, y] of line) {
        const h = (layer - 2) ** 2 * (0.1 + rnd() ** 3) * 5
        for (let j = 0; j < 3; j++) {
          c.beginPath()
          const w = h * (0.095 + 0.038 * j),
            a = y - h + 0.22 * j * h
          c.moveTo(x, a)
          c.lineTo(x + w, a + 0.58 * h)
          c.lineTo(x - w, a + 0.58 * h)
          fill(colors[layer + 4])
        }
      }
  }
  ridges.forEach(ridge)
  for (const [x, y, size] of [
    [606, 176, 1.2],
    [659, 196, 0.7],
    [634, 163, 0.85],
    [701, 176, 0.55],
  ]) {
    c.save()
    c.translate(x, y)
    c.scale(size, size)
    path('M-9 -4 Q-4 -5 0 0 Q4 -6 10 -5 Q4 -4 0 2 Q-3 -2 -9 -4', colors[8])
    c.restore()
  }

  // A banked wing, suspension lines and harness.
  c.save()
  c.translate(846, 78)
  c.rotate(-0.28)
  for (let i = 0; i < 7; i++) {
    c.beginPath()
    c.moveTo(-94 + i * 31, 41 - 38 * Math.sin((Math.PI * i) / 6))
    c.lineTo(i < 3 ? -8 : 6, 118)
    stroke('#202f424f', 0.75)
  }
  path('M-99 49 Q-87 -29 5 -33 Q89 -29 97 45 Q60 -2 -2 2 Q-60 -2 -99 49', colors[10])
  path('M-99 49 Q-81 -15 5 -16 Q65 -15 97 45 Q54 -6 -2 2 Q-70 2 -99 49', '#650d244f')
  path('M-78 28Q-62 -8 -37 -26L-17 -31Q-35 -13 -42 8Z', colors[3])
  for (let i = 0; i < 17; i++) {
    const t = i / 16,
      x = 184 * t - 92,
      a = 2 * t - 1
    c.beginPath()
    c.moveTo(x, -33 + 60 * a * a)
    c.quadraticCurveTo(x * 0.92, -17 + 51 * a * a, x, 2 + 36 * a * a)
    stroke('#2e174221', 0.7)
  }
  const dark = colors[9]
  circle(-2, 117, 4, dark)
  path('M-7 120L2 119 6 131 18 127 19 130 6 137 -6 136 -10 132Z', dark)
  c.beginPath()
  c.moveTo(-5, 128)
  c.lineTo(-12, 114)
  c.moveTo(1, 126)
  c.lineTo(9, 111)
  stroke(dark, 1.9)
  c.restore()

  const pixels = c.getImageData(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const delta = 10 * (rnd() - 0.5)
    pixels.data[i] += delta
    pixels.data[i + 1] += delta
    pixels.data[i + 2] += delta
  }
  c.putImageData(pixels, 0, 0)
}
