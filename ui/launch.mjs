import { en, t, connectionMessage, probeMessage } from './language.mjs'
import { DEFAULT_OPENAI_MODEL } from '../src/openai-models.mjs'
import { paint } from './art.mjs'
import { openMic, endMic } from './media.mjs'

const $ = (id) => document.getElementById(id)
const providerButtons = { launchOpenAI: 'openai', launchDeepSeek: 'deepseek', launchCustom: 'proxy' }

export function preferredBrain() {
  return localStorage.getItem('brain') === 'dual' ? 'dual' : 'single'
}

export function preferredTaskReview() {
  return localStorage.getItem('groupKeyboardApproval') === 'on'
}

export function preferredAutoOrdinary() {
  return localStorage.getItem('autoOrdinary') === 'on'
}

export function dualDisclosure(fast) {
  if (!fast) return t('同一模型独立核对点击位置，共用密钥，可能额外计费。')
  const name = [fast.name, fast.model].filter(Boolean).join(' · ')
  const notice = en
    ? `${name} (${fast.endpoint}) also receives screenshots and speech transcripts to check actions.`
    : `快脑 ${name}（${fast.endpoint}）也会收到截图和语音转写，用于核对指令和动作。`
  return fast.endpoint?.startsWith('http:') ? notice + ' ' + t('当前连接使用明文 HTTP。') : notice
}

export function axSlotSupported(slot, model) {
  return (
    ['primary', 'alternate', 'deepseek', 'anthropic', 'chat'].includes(slot) &&
    !!model &&
    !model.textOnly
  )
}

export function axDisclosure(caps, { modelName, endpoint, area }) {
  const target = [modelName, endpoint].filter(Boolean).join(' · ') || endpoint || 'model'
  const base = en
    ? `In addition to screenshots, sends visible control names, parent context, roles, states and geometry in ${area} to ${target}. Uses single-brain standard planning (speculative speech, continuous steps and prelocate off); every control click requires confirmation.`
    : `除截图外，还会向 ${target} 发送${area}内可见控件的名称、父级上下文、角色、状态与几何位置。启用后使用单脑普通规划（关闭边说边规划、逐句执行和提前定位），每次控件点击均需确认。`
  if (caps?.axTree?.trusted === false) {
    return (
      base +
      ' ' +
      (en
        ? 'Accessibility permission is currently unavailable; sessions fall back to vision-only without prompting.'
        : '当前未授予辅助功能权限，将自动降级为纯视觉模式，不会反复弹窗。')
    )
  }
  return base
}

// Keep setup separate from the active desktop. Editing the draft, unlocking
// a key and installing speech must never open a mic or start screen sharing.
export function createLaunch({ call, connected, settings, practice, micDevice }) {
  let caps,
    brain,
    provider,
    compact = false,
    micCheck,
    busy = false

  function stopCheck(message = '') {
    if (!micCheck) return
    clearTimeout(micCheck.timer)
    micCheck = null
    endMic()
    call('testMic', false)
    $('micLevel').value = 0
    $('checkMicLabel').textContent = t('开始检测')
    $('micResult').textContent = message || t('点击检测后，请允许麦克风访问并说几句话。只检测音量，6 秒后自动停止。')
  }
  $('checkMic').onclick = async () => {
    if (micCheck) return stopCheck()
    const check = (micCheck = {})
    $('checkMicLabel').textContent = t('停止检测')
    $('micPermission').hidden = true
    $('micResult').textContent = t('请允许使用麦克风…')
    try {
      const allowed = await call('testMic', true)
      if (check !== micCheck) return
      if (!allowed) throw Error()
      await openMic(16000, {
        deviceId: micDevice(),
        onSamples(samples) {
          let peak = 0
          for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
          if (peak > 0.015) check.heard = true
          $('micLevel').value = Math.max($('micLevel').value * 0.93, Math.sqrt(peak))
        },
        onEnded: () => stopCheck(t('麦克风已断开，请重新检测。')),
      })
      if (check !== micCheck) return
      $('micResult').textContent = t('请说几句话，看看音量条是否移动。')
      check.timer = setTimeout(() => stopCheck(t(check.heard ? '已检测到声音，麦克风可用。' : '未检测到声音，请检查静音开关或更换输入设备。')), 6000)
    } catch (error) {
      if (check !== micCheck) return
      const denied = error.name === 'NotAllowedError'
      stopCheck(t(denied ? '请在系统隐私设置中允许麦克风访问，然后重试。' : '无法使用麦克风，请检查设备连接后重试。'))
      $('micPermission').hidden = !denied || !['darwin', 'win32'].includes(caps.platform)
    }
  }
  $('micPermission').onclick = () => call('openSettings', 'microphone')
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCheck() })
  window.addEventListener('pagehide', () => stopCheck())
  window.addEventListener('blur', () => { if (micCheck?.timer) stopCheck() })

  async function permissions() {
    if (!caps?.platform || $('launchDesktop').hidden || compact) return
    const box = $('launchPermissions')
    if (caps.platform !== 'darwin') {
      box.textContent = caps.platform === 'linux'
        ? t('桌面控制需要 X11 会话。Wayland 下仍可使用练习画布。')
        : t('请让 Open Skydive 与目标应用使用相同的权限级别。')
      return
    }
    const access = await call('permissions')
    box.replaceChildren()
    for (const [name, label] of [['accessibility', '辅助功能'], ['screen', '屏幕录制']]) {
      const item = document.createElement(access?.[name] ? 'span' : 'button')
      item.textContent = access?.[name] ? '✓ ' + t(label) : t(label) + ' ↗'
      if (!access?.[name]) item.onclick = () => call('openSettings', name)
      box.append(item)
    }
    if (!access?.screen || !access?.accessibility) box.prepend(t('请在系统设置中授权，按提示重启应用。'))
  }
  window.addEventListener('focus', permissions)

  function step(name) {
    stopCheck()
    if (compact && name !== 'compact') call('expand')
    compact = name === 'compact'
    document.body.classList.toggle('standby', compact)
    $('welcome').hidden = name !== 'welcome'
    $('launchAudio').hidden = name !== 'voice'
    $('launchDesktop').hidden = !compact && name !== 'desktop'
    $('launchBack').hidden = name === 'welcome'
    $('launchBack').title = t('返回首页')
    $('launchPractice').hidden = name === 'voice'
    $('launchKey').value = $('quickCommand').value = ''
    $('launchError').hidden = true
    $('launchOptions').open = !compact && (brain === 'dual' || preferredAutoOrdinary())
    resetTest()
    if (!compact && name && !$('launchLandscape').dataset.drawn) {
      paint($('launchLandscape'), 'sea')
      $('launchLandscape').dataset.drawn = 'yes'
    }
    $('launch').scrollTop = document.querySelector('.launchPane').scrollTop = 0
    if (name) {
      update()
      permissions()
    }
  }
  $('launchBack').onclick = () => show(true)
  $('welcomeVoice').onclick = () => step('voice')
  $('welcomeDesktop').onclick = $('voiceDesktop').onclick = () => step('desktop')

  const draft = () => ({
    provider, token: $('launchKey').value.trim(),
    ...(provider === 'openai' && { model: DEFAULT_OPENAI_MODEL }),
  })

  function setBrain(value) {
    brain = value
    const dual = value === 'dual'
    $('brainSingle').setAttribute('aria-pressed', String(!dual))
    $('brainDual').setAttribute('aria-pressed', String(dual))
    $('brainHint').textContent = dual ? dualDisclosure(caps?.fastDecider) : t('一个视觉模型直接定位目标，响应更快。')
    update()
  }
  $('brainSingle').onclick = () => setBrain('single')
  $('brainDual').onclick = () => setBrain('dual')

  function update(voiceState) {
    const slot = caps.defaultVisionSlot
    const { source, unreadable, canPersist } = caps.connection
    const locked = source === 'locked'
    const needsKey = !slot && source === 'default' && !unreadable
    const ready = !!slot && !locked && !unreadable
    $('modelIntro').hidden = !needsKey
    $('launchStart').hidden = $('launchOptions').hidden = !ready && !needsKey
    $('quickCommand').hidden = !compact || !ready
    $('launchKeyLabel').textContent = t(provider === 'deepseek' ? 'DeepSeek API 密钥' : 'OpenAI API 密钥')
    $('launchCreateKey').textContent = t(provider === 'deepseek' ? '创建 DeepSeek API 密钥' : '创建 OpenAI API 密钥')
    $('launchKeyHint').textContent = provider === 'deepseek'
      ? t('默认使用 DeepSeek V4.1 Flash。粘贴 DeepSeek 开放平台创建的 API 密钥。')
      : 'OpenAI · ' + DEFAULT_OPENAI_MODEL
    for (const [id, name] of Object.entries(providerButtons))
      $(id).setAttribute('aria-pressed', String(needsKey && provider === name))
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
        : t('请选择视觉模型')
    const endpoint = ['primary', 'alternate'].includes(slot) ? caps.endpoint : model?.endpoint
    const recipient = needsKey
      ? provider === 'openai' ? 'OpenAI' : 'DeepSeek'
      : slot === 'deepseek' ? 'DeepSeek (' + endpoint + ')' : endpoint
    const canGuide = needsKey || ready
    $('launchGuideRow').hidden = !canGuide
    if (!canGuide) $('launchGuide').checked = false
    const guideEnabled = canGuide && $('launchGuide').checked
    const canAx =
      !!caps?.axTree?.supported &&
      brain === 'single' &&
      (needsKey || (ready && axSlotSupported(slot, model)))
    $('launchAxRow').hidden = !canAx
    if (!canAx) $('launchAx').checked = false
    const axEnabled = canAx && $('launchAx').checked
    const canAutoOrdinary = !guideEnabled && brain === 'single' && (needsKey || ready)
    $('launchAutoOrdinaryRow').hidden = !canAutoOrdinary
    if (!canAutoOrdinary) $('launchAutoOrdinary').checked = false
    const autoOrdinaryEnabled = canAutoOrdinary && $('launchAutoOrdinary').checked
    $('launchDisclosure').hidden = !ready && !needsKey
    const modelLabel = ready ? model?.model || recipient : recipient
    if (guideEnabled) {
      $('launchDisclosure').textContent = en
        ? `Audio stays local. ${recipient} receives ${axEnabled ? 'commands, recent actions and main screen images' : 'partial transcripts, commands, recent actions and main screen images'}. API fees may apply. Open Skydive will only draw annotations on screen without clicking or typing. Press Esc twice to exit.`
        : `语音在本机识别。${recipient} 接收${axEnabled ? '指令、近期操作和主屏截图' : '转写片段、指令、近期操作和主屏截图'}，可能计费。Open Skydive 只会在屏幕上绘制标注，不会点击或输入。双按 Esc 退出。`
      if (axEnabled) {
        $('launchDisclosure').textContent +=
          ' ' +
          axDisclosure(caps, {
            modelName: modelLabel,
            endpoint: recipient,
            area: en ? 'the main screen' : '整个主屏',
          })
      }
    } else if (axEnabled) {
      $('launchDisclosure').textContent =
        (en
          ? `Audio stays local. ${recipient} receives commands, recent actions and main screen images. API fees may apply. Press Esc twice to exit. `
          : `语音在本机识别。${recipient} 接收指令、近期操作和主屏截图，可能计费。双按 Esc 退出。`) +
        axDisclosure(caps, {
          modelName: modelLabel,
          endpoint: recipient,
          area: en ? 'the main screen' : '整个主屏',
        })
    } else {
      $('launchDisclosure').textContent = en
        ? `Audio stays local. ${recipient} receives partial transcripts, commands, recent actions and main screen images. API fees may apply. Steps can run as you speak. Press Esc twice to exit.`
        : `语音在本机识别。${recipient} 接收转写片段、指令、近期操作和主屏截图，可能计费。边说边执行。双按 Esc 退出。`
      const reviewNote = autoOrdinaryEnabled
        ? '文字指令的点击、输入和常规快捷键将自动执行；发送、Enter、拖拽、无障碍控件和高风险操作仍需确认。'
        : preferredTaskReview()
          ? '文字指令可合并确认连续输入。每次点击都需确认。'
          : '核对后确认点击。'
      $('launchDisclosure').textContent += ' ' + t(reviewNote)
    }
    if (!guideEnabled && axEnabled && autoOrdinaryEnabled) {
      $('launchDisclosure').textContent +=
        ' ' + t('文字指令的点击、输入和常规快捷键将自动执行；发送、Enter、拖拽、无障碍控件和高风险操作仍需确认。')
    }
    if (endpoint?.startsWith('http:')) $('launchDisclosure').textContent += ' ' + t('当前连接使用明文 HTTP。')
    $('launchStartLabel').textContent = t(
      guideEnabled ? '允许截图并仅绘制标注（不点击或输入）' : '允许截图并开启桌面控制',
    )
    if (brain === 'dual' && !$('launchOptions').open) $('launchDisclosure').textContent += ' ' + dualDisclosure(caps.fastDecider)
    $('launchPrelocateRow').hidden = guideEnabled || axEnabled || (needsKey ? provider !== 'deepseek' : slot !== 'deepseek')
    if ($('launchPrelocateRow').hidden) $('launchPrelocate').checked = false
    const hasKey = !!$('launchKey').value.trim()
    $('launchStart').disabled = busy || (!ready && !(needsKey && hasKey))
    $('launchTest').disabled = busy || !hasKey
    for (const id of [
      'launchKey',
      ...Object.keys(providerButtons),
      'launchCreateKey',
      'launchPersist',
      'launchUnlock',
      'brainSingle',
      'brainDual',
      'launchGuide',
      'launchPrelocate',
      'launchAx',
      'launchAutoOrdinary',
      'launchSettings',
      'launchPractice',
      'launchBack',
      'quickCommand',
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

  function resetTest() {
    $('launchTestResult').hidden = true
    $('launchTestResult').textContent = ''
  }

  function show(visible, page = 'welcome') {
    document.body.classList.toggle('starting', visible)
    $('launchSettings').hidden = $('launch').hidden = !visible
    $('home').hidden = visible
    provider = 'openai'
    $('launchPersist').checked =
      $('launchGuide').checked =
      $('launchPrelocate').checked =
      $('launchAx').checked =
        false
    $('launchAutoOrdinary').checked = preferredAutoOrdinary()
    $('launchError').hidden = true
    resetTest()
    if (visible) setBrain(preferredBrain())
    step(visible && page)
  }

  async function begin(unlock) {
    if (busy) return
    busy = true
    const guide = !$('launchGuideRow').hidden && $('launchGuide').checked
    const prelocate = !guide && !$('launchPrelocateRow').hidden && $('launchPrelocate').checked
    const axTree = !$('launchAxRow').hidden && $('launchAx').checked
    const saveAutoOrdinary = !guide && !$('launchAutoOrdinaryRow').hidden
    const autoOrdinary = saveAutoOrdinary && $('launchAutoOrdinary').checked
    const command = compact && !unlock && $('quickCommand').value.trim()
    $('launchError').hidden = true
    update()
    try {
      if (unlock || !$('launchCredentials').hidden) {
        const next = unlock
          ? await call('unlockConnection')
          : await call('saveConnection', {
              ...draft(),
              persist: $('launchPersist').checked,
            })
        $('launchKey').value = ''
        $('launchGuide').checked = false
        $('launchAx').checked = false
        $('launchAutoOrdinary').checked = false
        connected(next)
        // Unlocking can reveal a different endpoint. Get fresh consent.
        if (unlock || next.defaultVisionSlot !== (provider === 'deepseek' ? 'deepseek' : 'primary')) return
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
        guide,
        axTree,
        incremental: !axTree,
        continuous: !axTree,
        prelocate: !guide && !axTree && modelSlot === 'deepseek' && prelocate,
        quick: true,
        fastClicks: false,
        taskReview: !guide && preferredTaskReview(),
        autoOrdinary,
        countdown: false,
      })
      if (saveAutoOrdinary) localStorage.setItem('autoOrdinary', autoOrdinary ? 'on' : 'off')
      if (command) await call('submit', command)
    } catch (e) {
      if (compact) step('desktop')
      $('launchError').textContent = connectionMessage(e.message)
      $('launchError').hidden = false
    } finally {
      busy = false
      update()
    }
  }
  $('launchGuide').onchange = () => update()
  $('launchOptions').ontoggle = () => update()
  $('launchAx').onchange = () => update()
  $('launchAutoOrdinary').onchange = () => update()
  $('launchKey').oninput = () => {
    $('launchError').hidden = true
    resetTest()
    update()
  }
  $('launchCreateKey').onclick = async () => {
    try {
      await call('openApiKeys', provider)
    } catch (e) {
      $('launchError').textContent = connectionMessage(e.message)
      $('launchError').hidden = false
    }
  }
  $('launchTest').onclick = async () => {
    const token = $('launchKey').value.trim()
    if (busy || !token) return
    busy = true
    $('launchError').hidden = true
    const result = $('launchTestResult')
    result.dataset.error = 'no'
    result.textContent = t('正在测试连接…')
    result.hidden = false
    update()
    try {
      const code = await call('testConnection', draft())
      result.dataset.error = code === 'vision' ? 'no' : 'yes'
      result.textContent = code === 'vision' ? t('图片测试通过。可以开启桌面控制。') : probeMessage(code, provider)
    } catch (e) {
      result.dataset.error = 'yes'
      result.textContent = connectionMessage(e.message)
    } finally {
      busy = false
      update()
    }
  }
  $('launchUnlock').onclick = () => begin(true)
  $('launchStart').onclick = () => begin(false)
  $('launchDemo').onclick = $('voiceTry').onclick = $('launchPractice').onclick = (event) => {
    show(false)
    practice(event.currentTarget === $('launchDemo'))
  }
  function openSettings(slot, provider) {
    stopCheck()
    if (compact) step('desktop')
    $('launchKey').value = ''
    $('launchGuide').checked = $('launchPrelocate').checked = $('launchAx').checked = false
    resetTest()
    update()
    settings(slot, brain, provider)
  }
  for (const [id, name] of Object.entries(providerButtons)) {
    $(id).onclick = () => {
      if (name === 'proxy' || $('launchCredentials').hidden) return openSettings(null, name)
      if (provider !== name) {
        provider = name
        $('launchKey').value = ''
        $('launchError').hidden = true
        resetTest()
        update()
      }
      $('launchKey').focus()
    }
  }
  $('launchSettings').onclick = () => openSettings($('launchReady').hidden ? null : caps.defaultVisionSlot, $('launchCredentials').hidden ? null : provider)
  return {
    show,
    stopCheck,
    refresh(next, voiceState) {
      if (caps !== next) $('launchGuide').checked = $('launchPrelocate').checked = $('launchAx').checked = false
      caps = next
      update(voiceState)
    },
  }
}
