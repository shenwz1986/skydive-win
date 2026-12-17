import { art, seal } from './moon-art.mjs'

// Keep the title artwork separate from the editable date, card and sticker.
// Only the two embedded drawings become assets. Never serialize a command or a screen capture.
export function posterDocument({ color, date, sticker }) {
  if (!/^#[0-9a-f]{6}$/i.test(color) || !/^\d\d\.\d\d$/.test(date) || typeof sticker !== 'boolean')
    throw Error('Invalid poster')
  const now = Date.now()
  const item = (id, type, x, y, width, height, properties) => ({
    id,
    type,
    x,
    y,
    width,
    height,
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: 1,
    version: 1,
    versionNonce: 0,
    isDeleted: false,
    boundElements: [],
    updated: now,
    link: null,
    locked: false,
    ...properties,
  })
  const files = {}
  const image = (id, svg, x, y, w, h) => {
    const bytes = new TextEncoder().encode(svg)
    const mimeType = 'image/svg+xml'
    files[id] = {
      id,
      mimeType,
      created: now,
      dataURL: 'data:' + mimeType + ';base64,' + btoa(String.fromCharCode(...bytes)),
    }
    return item(id, 'image', x, y, w, h, { fileId: id, scale: [1, 1], status: 'saved' })
  }
  return {
    type: 'excalidraw',
    version: 2,
    source: 'https://github.com/Valen-Team/open-skydive',
    elements: [
      item('poster', 'rectangle', 258, 104, 1096, 706, {
        backgroundColor: color,
        strokeColor: 'transparent',
      }),
      image('art', art, 296, 140, 1020, 634),
      item('date', 'text', 590, 644, 128, 61.2, {
        text: date,
        originalText: date,
        fontSize: 51,
        fontFamily: 2,
        strokeColor: '#161c46',
        textAlign: 'left',
        verticalAlign: 'top',
        containerId: null,
        lineHeight: 1.2,
        baseline: 48,
      }),
      image('seal', seal, sticker ? 781 : 1395, sticker ? 228 : 277, 174, 174),
    ],
    appState: { gridSize: null, viewBackgroundColor: '#eceef4' },
    files,
  }
}

export function downloadPoster(state) {
  const file = new Blob([JSON.stringify(posterDocument(state), null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.download = 'Moon-Beat-' + state.date + '.excalidraw'
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
