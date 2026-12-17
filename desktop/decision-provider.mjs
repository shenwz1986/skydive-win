import { isJevModel, officialJev, queryJev } from './jev-decision.mjs'
import { queryValen } from './valen-decision.mjs'

// The source-only bindings are absent from every installer. Treat an
// unspecified runtime as packaged, even when inherited shell variables
// request a development profile.
export async function developmentDecisions(config, packaged = true) {
  if (packaged !== false || !config.usesProxy || !config.token) return
  if (config.goalDecider !== 'jev-proxy' && !['jev-proxy', 'proxy'].includes(config.dualDecider)) return
  const { internalDecisions } = await import(new URL('../tools/internal-decisions.mjs', import.meta.url))
  return internalDecisions(config)
}

// Only normalized responses cross this boundary. The renderer receives
// the model and origin, never a request function or credential.
export function jevProvider(client) {
  if (!client) return null
  const { name, model, endpoint } = client
  return { name, model, endpoint, query: (request, signal, send) => queryJev(client, request, signal, send) }
}

export function decisionsProvider(name, url, key, model) {
  if (!url || !model || isJevModel(model)) return null
  const provider = { valenUrl: url, valenKey: key, model }
  return {
    name, model, endpoint: url.origin,
    query: (request, signal, send) => queryValen(provider, request, signal, send),
  }
}

export function decisionProvider(config, development) {
  switch (config.dualDecider) {
    case 'valen':
      return decisionsProvider('Valen', config.valenUrl, config.valenKey, config.valenDualModel)
    case 'decisions':
      return decisionsProvider('Decisions', config.decisionUrl, config.decisionKey, config.decisionModel)
    case 'jev':
      return jevProvider(officialJev(config))
    default:
      return development?.dual ?? null
  }
}
