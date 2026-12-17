import { en, t, connectionMessage } from './language.mjs'

const $ = (id) => document.getElementById(id)

export function preferredBrain() {
  return localStorage.getItem('brain') === 'dual' ? 'dual' : 'single'
}

export function dualDisclosure(fast) {
  if (!fast) return t('同一模型独立核对点击位置，共用密钥，可能额外计费。')
  const name = [fast.name, fast.model].filter(Boolean).join(' · ')
  const notice = en
    ? `${name} (${fast.endpoint}) also receives screenshots and speech transcripts to check actions.`
    : `快脑 ${name}（${fast.endpoint}）也会收到截图和语音转写，用于核对指令和动作。`
  return fast.endpoint?.startsWith('http:') ? notice + ' ' + t('当前连接使用明文 HTTP。') : notice
}

// Keep setup separate from the active desktop. Editing the draft, unlocking
// a key and installing speech must never open a mic or start screen sharing.
export function createLaunch({ call, connected, settings, practice }) {
  let caps,
    brain,
    busy = false

  function setBrain(value) {
    brain = value
    const dual = value === 'dual'
    $('brainSingle').setAttribute('aria-pressed', String(!dual))
    $('brainDual').setAttribute('aria-pressed', String(dual))
    $('brainHint').textContent = dual ? dualDisclosure(caps?.fastDecider) : t('一个视觉模型直接定位目标，响应更快。')
  }
  $('brainSingle').onclick = () => setBrain('single')
  $('brainDual').onclick = () => setBrain('dual')

  function update(voiceState) {
    const slot = caps.defaultVisionSlot
    const { source, unreadable, canPersist } = caps.connection
    const locked = source === 'locked'
    const needsKey = !slot && source === 'default' && !unreadable
    const ready = !!slot && !locked && !unreadable
    $('launchCredentials').hidden = !needsKey
    $('rememberRow').hidden = !canPersist
    if (caps.platform === 'darwin')
      $('rememberRow').title = $('launchUnlock').title = t('保存或解锁可能需要允许访问钥匙串。')
    $('launchConnected').hidden = needsKey
    $('launchReady').hidden = !ready
    $('launchUnlock').hidden = !locked
    const model = slot === 'primary' ? caps : caps[slot]
    $('launchModel').textContent = locked
      ? t('连接已锁定')
      : ready
        ? slot === 'deepseek'
          ? t('DeepSeek 视觉')
          : model.model
        : t('请在更多设置中选择视觉模型')
    const endpoint = ['primary', 'alternate'].includes(slot) ? caps.endpoint : model?.endpoint
    const recipient = slot && slot !== 'deepseek' ? endpoint : 'DeepSeek'
    $('launchDisclosure').hidden = !ready && !needsKey
    $('launchDisclosure').textContent = en
      ? `Audio stays local. ${recipient} receives partial transcripts, commands, recent actions and main screen images. API fees may apply. Steps can run as you speak. Approve clicks. Press Esc twice to exit.`
      : `语音在本机识别。${recipient} 接收转写片段、指令、近期操作和主屏截图，可能计费。边说边执行，点击需确认。双按 Esc 退出。`
    if (endpoint?.startsWith('http:')) $('launchDisclosure').textContent += t('当前连接使用明文 HTTP。')
    $('launchPrelocateRow').hidden = !needsKey && !(ready && slot === 'deepseek')
    $('launchStart').disabled = busy || (!ready && !(needsKey && $('launchKey').value.trim()))
    for (const id of [
      'launchKey',
      'launchPersist',
      'launchUnlock',
      'brainSingle',
      'brainDual',
      'launchPrelocate',
      'launchSettings',
      'launchPractice',
      'language',
    ])
      $(id).disabled = busy
    if (!voiceState) return
    const loading = voiceState === 'loading'
    const failed = voiceState === 'failed'
    $('launchVoice').hidden = caps.voice || loading || !caps.canInstallVoice
    $('launchVoice').textContent = failed ? t('重新下载') : (en ? 'Download' : t('下载语音包')) + ' · 134 MB'
    $('launchVoice').title = t('从 GitHub 下载，仅用文字可跳过')
    $('launchVoiceState').hidden = !$('launchVoice').hidden && !failed
    $('launchVoiceState').textContent = t(
      caps.voice ? '已就绪' : loading ? '正在下载并校验语音包…' : failed ? '下载失败' : '请检查语音包路径',
    )
    $('launchVoiceState').dataset.ready = String(!!caps.voice)
  }

  function show(visible) {
    document.body.classList.toggle('starting', visible)
    $('launchSettings').hidden = $('launch').hidden = !visible
    $('home').hidden = visible
    $('launchKey').value = ''
    $('launchPersist').checked = $('launchPrelocate').checked = false
    $('launchError').hidden = true
    if (visible) {
      setBrain(preferredBrain())
      update()
    }
  }

  async function begin(unlock) {
    if (busy) return
    busy = true
    const prelocate = $('launchPrelocate').checked
    $('launchError').hidden = true
    update()
    try {
      if (unlock || !$('launchCredentials').hidden) {
        const next = unlock
          ? await call('unlockConnection')
          : await call('saveConnection', {
              provider: 'deepseek',
              token: $('launchKey').value.trim(),
              persist: $('launchPersist').checked,
            })
        $('launchKey').value = ''
        connected(next)
        // Unlocking can reveal a different endpoint. Get fresh consent.
        if (unlock || next.defaultVisionSlot !== 'deepseek') return
      }
      const modelSlot = caps.defaultVisionSlot
      if (!modelSlot) return
      await call('configure', {
        desktop: true,
        mode: 'vision',
        modelSlot,
        brain,
        region: null,
        speed: 'fast',
        incremental: true,
        continuous: true,
        prelocate: modelSlot === 'deepseek' && prelocate,
        quick: true,
        fastClicks: false,
        countdown: false,
      })
    } catch (e) {
      $('launchError').textContent = connectionMessage(e.message)
      $('launchError').hidden = false
    } finally {
      busy = false
      update()
    }
  }
  $('launchKey').oninput = () => {
    $('launchError').hidden = true
    $('launchStart').disabled = busy || !$('launchKey').value.trim()
  }
  $('launchUnlock').onclick = () => begin(true)
  $('launchStart').onclick = () => begin(false)
  $('launchPractice').onclick = () => {
    show(false)
    practice()
  }
  $('launchSettings').onclick = () => {
    $('launchKey').value = ''
    $('launchPrelocate').checked = false
    update()
    settings($('launchReady').hidden ? null : caps.defaultVisionSlot, brain)
  }
  return {
    show,
    refresh(next, voiceState) {
      if (caps !== next) $('launchPrelocate').checked = false
      caps = next
      update(voiceState)
    },
  }
}
