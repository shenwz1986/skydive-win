import test from 'node:test'
import assert from 'node:assert/strict'
import { voiceDraft, voiceIntent, voiceLabel } from '../desktop/voice-intent.mjs'

test('single spoken actions preserve the exact control text and distinguish click from mark', () => {
  for (const [text, gesture, label] of [
    ['点击保存', 'click', '保存'],
    ['请点击“保存”', 'click', '保存'],
    ['点击保存笔记', 'click', '保存笔记'],
    ['点击上午场', 'click', '上午场'],
    ['Click Morning slot.', 'click', 'Morning slot'],
    ['Please click on the "Save note" button!', 'click', 'Save note'],
    ['圈出 Save note', 'mark', 'Save note'],
    ['请帮我标注「保存笔记」。', 'mark', '保存笔记'],
    ['Circle Save note', 'mark', 'Save note'],
    ['Highlight Evening slot', 'mark', 'Evening slot'],
  ]) {
    const key = voiceDraft(text)
    assert.ok(key, text)
    assert.deepEqual(voiceIntent(text), { key, label, gesture }, text)
  }
})

test('only exact canvas labels have targets; a literal click does not imply a desired state', () => {
  for (const [text, target, label] of [
    ['点击收藏', 'star', '收藏'],
    ['点击收藏按钮', 'star', '收藏'],
    ['Click Favorite', 'star', 'Favorite'],
    ['Click Sunset', 'dusk', 'Sunset'],
    ['点一下海蓝', 'sea', '海蓝'],
    ['单击松林', 'forest', '松林'],
    ['点击标题', 'title', '标题'],
    ['点击还原', 'reset', '还原'],
  ]) {
    const result = voiceIntent(text)
    assert.deepEqual(result, { key: text.toLowerCase(), label, gesture: 'click', target }, text)
  }
  assert.equal(voiceIntent('圈出收藏').gesture, 'mark')
  assert.equal(voiceIntent('点击收藏夹'), null)
  assert.equal(voiceIntent('click Favorite color'), null)
})

test('theme requests specify a desired selection instead of toggling a control', () => {
  for (const [text, target] of [
    ['把主题换成日落', 'dusk'],
    ['把海报底色换成日落', 'dusk'],
    ['请把海报的背景色改为松林', 'forest'],
    ['换成日落', 'dusk'],
    ['选择海蓝主题', 'sea'],
    ['切换到森林', 'forest'],
    ['Switch to Sunset', 'dusk'],
    ['Set the poster background to Sky.', 'sea'],
    ['Choose the Forest theme', 'forest'],
  ]) {
    const result = voiceIntent(text)
    assert.equal(result?.desired, true, text)
    assert.equal(result.target, target)
    assert.equal(result.gesture, 'click')
    assert.equal(voiceDraft(text), result.key)
  }
})

test('draft identity only normalizes spacing, case and a single sentence ending', () => {
  assert.equal(voiceDraft('  CLICK   Morning slot！ '), 'click morning slot')
  assert.equal(voiceDraft('请点击“保存”。'), '请点击“保存”')
  for (const [early, final] of [
    ['点击保存', '点击保存笔记'],
    ['点击收藏', '点击收藏按钮'],
    ['点击收藏', '点击收仓'],
    ['Click Save', 'Click Save note'],
    ['Circle Save note', 'Click Save note'],
    ['Click Sunset', 'Switch to Sunset'],
    ['点击松林', '点击森林'],
    ['选择日落', '选择日落主题'],
    ['换成日落', '换成日落然后点击保存'],
  ]) {
    assert.ok(voiceDraft(early))
    assert.notEqual(voiceDraft(early), voiceDraft(final), final)
  }
})

test('incomplete, conditional, revised, multi-step or sensitive utterances do not speculate', () => {
  for (const text of [
    null,
    42,
    {},
    '',
    'x'.repeat(141),
    '点击',
    '点击保',
    '点击“保存',
    '点击收仓',
    '点一下这里',
    '请把海报改成',
    '换成日',
    '选择收藏',
    '选择日落还是海蓝',
    '不要点击保存',
    '点击保存算了',
    '如果可用就点击保存',
    '点击保存之后',
    '点击保存然后退出',
    '点击保存或收藏',
    '点击保存，改成收藏',
    '点击删除',
    '圈出密码',
    '点击发送',
    '输入标题',
    '点击转账',
    '点击支付',
    '点击重置密码',
    'Click the',
    'Click mornin',
    'Click "Save',
    'Click Save?',
    'Click Save...',
    'Click Save if available',
    'Do not click Save',
    'Click Save instead',
    'Click Save or Cancel',
    'Click Save then click Favorite',
    'click Save\nclick Favorite',
    'click S\u200bave',
    'click 123 456',
    'click Delete',
    'Click Send',
    'click API key',
    'circle jane@example.com',
    'type "click Save"',
    'click Reset account',
  ]) {
    assert.equal(voiceIntent(text), null, String(text))
    assert.equal(voiceDraft(text), '', String(text))
  }
})

test('local-only targets never start an early text request', () => {
  for (const text of ['Click Reset', '点击还原', 'Click Title']) {
    assert.ok(voiceIntent(text))
    assert.equal(voiceDraft(text), '')
  }
})

test('common desktop navigation labels can start an early single-step plan', () => {
  for (const text of ['圈出设置', 'Click Help', '点击收件箱', 'Click the Next Page button']) {
    assert.equal(voiceDraft(text), text.toLowerCase())
  }
})

test('local OCR accepts short labels beyond the draft vocabulary and retains exact casing', () => {
  for (const known of ['点击收藏', '换成日落', 'Circle Save note'])
    assert.deepEqual(voiceLabel(known), voiceIntent(known))
  for (const [text, label, gesture] of [
    ['点击工具箱', '工具箱', 'click'],
    ['请帮我圈出「项目列表」', '项目列表', 'mark'],
    ['Click New folder.', 'New folder', 'click'],
    ['Circle Track Changes', 'Track Changes', 'mark'],
    ['Click the Page 2 button', 'Page 2', 'click'],
  ]) {
    assert.deepEqual(voiceLabel(text), { key: text.toLowerCase().replace(/\.$/, ''), gesture, label })
    assert.equal(voiceIntent(text), null)
    assert.equal(voiceDraft(text), '')
  }
})

test('local OCR declines sensitive fields, command revisions, multiple steps and vague targets', () => {
  for (const text of [
    '点击这里',
    '点击按钮',
    '点击工具箱算了',
    '点击工具箱先停',
    '点击工具箱或文件夹',
    '圈出工具箱然后关闭',
    '点击工具箱不要了',
    '点击工 具 箱再输入',
    '点击“短信验证码”',
    '圈出密 码',
    '点击输入框',
    '点击发送',
    '点击重置密码',
    '点击支付订单',
    '圈出我的手机号',
    '如果有就点击工具箱',
    '点击工具箱，改成项目',
    'click the',
    'click that',
    'click this one',
    'click Save nevermind',
    'click Settings or Help',
    'click Save then',
    'Click Save actually',
    'click Save if possible',
    'click Email',
    'click Delete project',
    'click DeleteAccount',
    'click Send',
    'click API Key',
    'circle AccessToken',
    'click Payment options',
    'click Password field',
    'mark One Time Passcode',
    'click Save then type',
    'circle My New Folder With Notes',
    'click 100 200',
  ])
    assert.equal(voiceLabel(text), null, text)
})
