import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { loadConfig } from '../desktop/config.mjs'
import { decisionsUrl } from '../desktop/valen-decision.mjs'

const decisionKeys = {
  planner: [],
  valen: ['VALEN_API_URL', 'VALEN_API_KEY', 'VALEN_MODEL'],
  jev: ['TYPESAFE_API_KEY', 'JEV_API_KEY', 'JEV_MODEL'],
  'jev-proxy': ['BASE_URL', 'AUTH_TOKEN', 'JEV_MODEL'],
  decisions: ['DECISION_BASE_URL', 'DECISION_API_KEY', 'DECISION_MODEL'],
  proxy: ['BASE_URL', 'AUTH_TOKEN', 'DECISION_MODEL'],
}
export const voiceDeciders = Object.keys(decisionKeys)

// The same recording and profile must exercise the same execution policy on
// the practice canvas and the disposable desktop. Text is a legacy control.
export const voiceOptions = {
  route: { type: 'string' },
  brain: { type: 'string' },
  baseline: { type: 'boolean' },
  'plan-only': { type: 'boolean' },
  continuous: { type: 'boolean' },
  env: { type: 'string' },
  audio: { type: 'string' },
  sequence: { type: 'string' },
  help: { type: 'boolean' },
}

export function voiceProfile(options) {
  const { env, route = env ? 'vision' : 'text', brain = 'single', baseline = false } = options
  const planOnly = options['plan-only'] === true
  if (
    !['text', 'vision'].includes(route) ||
    !['single', 'dual'].includes(brain) ||
    (route === 'text' && (brain !== 'single' || options.continuous)) ||
    (route === 'vision' && !env) ||
    (baseline && planOnly) ||
    (options.continuous && (baseline || planOnly))
  )
    throw Error('Invalid trial options')
  return { route, brain, baseline, continuous: route === 'vision' && !baseline && !planOnly }
}

export function voiceEnvironment(path, route, decider = 'planner') {
  if (!voiceDeciders.includes(decider) || (decider !== 'planner' && (!path || route !== 'vision')))
    throw Error('Invalid voice decider')
  // Electron may load .env independently. Keep only the explicitly selected
  // credentials, even when the checkout contains several different profiles.
  const env = {
    SKYDIVE_TIMINGS: '1',
    SKYDIVE_DUAL_DECIDER: decider,
    VALEN_DISABLED: decider === 'valen' ? '0' : '1',
    SKYDIVE_ALTERNATE_MODEL: '',
    SKYDIVE_MODEL: 'deepseek-v4.1-flash',
    OPENAI_BASE_URL: '',
    OPENAI_API_KEY: '',
    DEEPSEEK_API_KEY: '',
    ANTHROPIC_API_KEY: '',
    CHAT_BASE_URL: '',
    CHAT_API_KEY: '',
    OPENROUTER_API_KEY: '',
  }
  for (const key of Object.values(decisionKeys).flat()) env[key] = ''
  for (const key of [
    'PATH',
    'HOME',
    'USER',
    'LANG',
    'LC_ALL',
    'TMPDIR',
    'DISPLAY',
    'XAUTHORITY',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
    'LD_LIBRARY_PATH',
    'SKYDIVE_ASR_DIR',
    'SystemRoot',
    'TEMP',
    'USERPROFILE',
  ])
    if (process.env[key]) env[key] = process.env[key]
  if (!path) return env
  if (route === 'vision') {
    const profile = parseEnv(readFileSync(path, 'utf8'))
    if (profile.SKYDIVE_ASR_DIR) env.SKYDIVE_ASR_DIR = profile.SKYDIVE_ASR_DIR
    env.DEEPSEEK_API_KEY = profile.DEEPSEEK_API_KEY?.trim()
    if (!env.DEEPSEEK_API_KEY) throw Error('Missing DeepSeek vision key')
    for (const key of decisionKeys[decider]) env[key] = profile[key]?.trim() || ''
    if (env.VALEN_API_URL) decisionsUrl(env.VALEN_API_URL)
    if (decider === 'jev' && !env.TYPESAFE_API_KEY && !env.JEV_API_KEY) throw Error('Missing Jev key')
    if (decider === 'decisions') {
      if (!env.DECISION_BASE_URL || !env.DECISION_MODEL) throw Error('Missing decisions URL or model')
      decisionsUrl(env.DECISION_BASE_URL)
    }
    if (decider === 'proxy' || decider === 'jev-proxy') {
      if (!env.BASE_URL || !env.AUTH_TOKEN) throw Error('Missing proxy URL or token')
      decisionsUrl(env.BASE_URL)
      if (decider === 'proxy') env.DECISION_MODEL ||= 'valen-4b'
    }
  } else {
    const config = loadConfig(path, {})
    if (config.voicePath) env.SKYDIVE_ASR_DIR = config.voicePath
    const model = config.textOnly ? config : config.alternate
    if (!config.token || !model?.textOnly) throw Error('Missing DeepSeek text profile')
    env.BASE_URL = config.responses.href
    env.AUTH_TOKEN = config.token
    env.SKYDIVE_MODEL = model.model
  }
  return env
}
