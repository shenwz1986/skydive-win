import assert from 'node:assert/strict'
import test from 'node:test'
import { studioPlan } from '../ui/studio.mjs'
import { makeScore } from '../ui/ripple.mjs'

test('Moon Beat accepts the three recorded voice commands without toggling earlier tracks', () => {
  const mix = {}
  for (const request of ['加一点架子鼓', '让贝斯进来', '现在打开电音模式', 'Bring in the bass']) {
    const { scene, patch } = studioPlan('music', request)
    assert.equal(scene, 'music')
    Object.assign(mix, patch)
  }
  assert.deepEqual(mix, { drums: true, bass: true, rave: true, playing: true })
  assert.equal(studioPlan('music', 'turn off the drums').patch.drums, false)
  assert.equal(studioPlan('music', '暂停').patch.playing, false)
  assert.equal(studioPlan('music', '不要加鼓'), null)
})
test('Moon Beat renders finite non-silent samples in every stereo track', () => {
  const { rate, stems, pads } = makeScore()
  assert.equal(stems.length, 4)
  assert.equal(pads.length, 5)
  for (const pair of stems) {
    assert.equal(pair.length, 2)
    for (const channel of pair) {
      assert.equal(channel.length, rate * 7.68)
      assert.ok(channel.every(Number.isFinite))
      assert.ok(channel.some((s) => Math.abs(s) > 0.05))
    }
  }
})
test('Moon Beat poster applies a whole utterance and understands dates in both languages', () => {
  const target = { scene: 'poster', patch: { date: '08.24', color: 'butter', sticker: true } }
  for (const text of [
    '把海报底色换成奶油黄，日期改到8月24日，把 ALL NIGHT 贴纸贴到唱片上',
    '海报换成奶油黄，日期从六月十四日换到八月二十四号，贴上贴纸',
    'Make the poster butter yellow, change the date from 06.14 to 08.24 and put the sticker on the record',
    'Move the poster date to August twenty-fourth, use butter yellow and add the sticker',
  ])
    assert.deepEqual(studioPlan('music', text), target)
  assert.equal(studioPlan('poster', 'Change the date to December 17th').patch.date, '12.17')
  assert.equal(studioPlan('poster', '改到十一月二十八号').patch.date, '11.28')
  assert.equal(studioPlan('poster', '海报改成粉色，日期改到2月30日'), null)
  assert.equal(studioPlan('poster', '<script>alert(1)</script>'), null)
})
test('Moon Beat finds actual adjacent seats, respects unavailable rows and handles ASR variants', () => {
  const chosen = (s) => studioPlan('seats', s)?.patch.chosen
  for (const t of ['帮我选两个连座，越靠前越好', '帮我选两个连坐', 'Two seats near the front'])
    assert.deepEqual(chosen(t), ['A4', 'A5'])
  assert.deepEqual(chosen('等等，点一下清空已选'), [])
  for (const t of ['我们三个人坐第三排中间', '我们三个人做第三排中间', 'Three seats in row C'])
    assert.deepEqual(chosen(t), ['C4', 'C5', 'C6'])
  assert.deepEqual(chosen('Seat D2'), ['D2'])
  assert.equal(chosen('three seats in row A'), undefined)
  assert.equal(chosen('A1, A2'), undefined)
})

test('editor keeps the final requested color and exports editable, non-networked objects', async () => {
  const { posterDocument } = await import('../ui/poster-file.mjs')
  assert.equal(studioPlan('poster', '改底色，从奶油黄换成蓝色').patch.color, 'blue')
  const before = posterDocument({ date: '06.14', color: '#a5d8ff', sticker: false })
  const scene = posterDocument({ date: '08.24', color: '#ffec99', sticker: true })
  assert.equal(scene.type, 'excalidraw')
  assert.equal(scene.elements[0].backgroundColor, '#ffec99')
  assert.equal(scene.elements[2].text, '08.24')
  assert.equal(scene.elements[2].originalText, '08.24')
  assert.equal(scene.elements[3].x, 781)
  assert.equal(before.elements[3].x, 1395)
  assert.ok(scene.elements.every((e) => !e.locked && !e.link))
  for (const img of scene.elements.filter((e) => e.type === 'image')) {
    const uri = scene.files[img.fileId].dataURL
    assert.match(uri, /^data:image\/svg\+xml;base64,/)
    assert.match(Buffer.from(uri.split(',')[1], 'base64').toString(), /^<svg /)
  }
  assert.throws(() => posterDocument({ color: 'url(example.com)', date: '08.24', sticker: true }))
})
