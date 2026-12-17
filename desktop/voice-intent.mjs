import { withdrawn } from '../src/local.mjs'

export function cancelled(text) {
  return (
    withdrawn(text) ||
    /(?:^|[，,。.!！?？\s])(?:请?(?:停|停下|停止|暂停|撤回)(?:操作|执行)?|pause)[。.!！?？]*$/i.test(text)
  )
}

// A recognizer can cut a sentence at a hesitation. Only clear grammatical
// cues justify waiting for more speech. Silence is not an affirmative action.
export function unfinished(text) {
  const phrase = text.trim().replace(/[。.!！]$/, '')
  return (
    /(?:[，,、…]|\.{3})$/.test(text) ||
    /(?:帮我把|请把|导出为|保存为|然后再?|随后|接着|并且)$/.test(phrase) ||
    /^(?:(?:请|请帮我|帮我)?(?:点击|点一下|圈出|指出|把|打开)|please|(?:please )?(?:click|circle|mark))$/i.test(
      phrase,
    ) ||
    /\b(?:then|click (?:on|(?:on )?the)|(?:export|save) .+ as)$/i.test(phrase)
  )
}

// A partial can suggest a target, never authorize input. Keep a closed set of
// labels for single-command speculation so a clipped word, a second instruction or arbitrary dictated text
// cannot silently become a speculative command.
const canvas = new Map(
  [
    ['star', ['收藏', '星标', 'favorite', 'favourite', 'star']],
    ['dusk', ['日落', 'sunset', 'dusk']],
    ['sea', ['海蓝', 'sky', 'sea']],
    ['forest', ['松林', '森林', 'forest']],
    ['title', ['标题', '海报标题', 'title', 'poster title']],
    ['reset', ['还原', 'reset']],
  ].flatMap(([target, names]) => names.map((name) => [name, target])),
)
const themes = new Set(['dusk', 'sea', 'forest'])
const iconLabel =
  /^(?:(?:放大镜|齿轮|搜索|日历|设置|主页|菜单|筛选|帮助)(?:图标)?|(?:magnifying glass|gear|calendar|home|menu|settings|search|filter|help) icon)$/i
const commonLabel =
  /^(?:保存(?:笔记|日程)?|上午场|下午场|晚场|晚上场|save(?: note| agenda)?|(?:morning|afternoon|evening) slot|帮助|详情|菜单|预览|设置|上一页|下一页|搜索|查找|筛选|排序|视图|首页|返回|刷新|日历|收件箱|help|details|menu|preview|settings|previous page|next page|search|find|filter|sort|view|home|back|refresh|calendar|inbox)$/i

const point =
  /^(点击|单击|点一下|圈出|指出|标注|标出|click (?:on )?|circle |mark |highlight |point to )(.+)$/i
const themeZh =
  /^(?:(?:把|将)?(?:海报|(?:海报的?)?(?:主题|配色|颜色|底色|背景色?)))?(?:切换到|切换成|切换为|换成|改为|改成|设置为|设为|选用|选择|选中|用) *(.+?)(?:主题|配色)?$/
const themeEn =
  /^(?:use|choose|select|switch to|(?:set|switch|change) (?:the )?(?:poster )?(?:theme|background|color) to) (?:the )?(.+?)(?: theme)?$/i

// The open vocabulary is for previews and bounded spoken clauses. Exclude sentence
// fragments, corrections, additional verbs, private fields and risky actions.
const clauseZh =
  /不|别|勿|稍等|等一下|暂停|停止|撤销|改成|改为|换成|换为|我是说|应该|也许|可能|如果|假如|除非|要是|只要|只有|否则|的话|若|当|或|和|与|以及|并|再|然后|之后|接着|同时|还要|但是|还是|而是|点击|单击|双击|右击|点一下|圈出|标出|标注|指出|按下|拖动|移动|滚动|输入|填写|填入|打字|粘贴|写入|请|帮我|[的后吗呢吧]$/
const clauseEn =
  /\b(?:no|not|never|wait|pause|undo|actually|rather|instead|sorry|oops|mean|meant|maybe|perhaps|except|if|when|unless|provided|otherwise|after|before|while|until|and|or|then|also|but|again|followed|without|only|please|click|tap|press|mark|circle|highlight|drag|scroll|type|enter|input|write|paste|insert|fill)\b/i
const sensitiveZh =
  /密码|密钥|验证码|口令|令牌|私钥|隐私|机密|账号|账户|身份证|银行卡|信用卡|电话|手机号|邮箱|地址|登录|授权|允许|同意|确认|批准|提交|发送|转发|发布|分享|上传|下载|删除|移除|清空|重置|还原|退出|关闭|安装|执行|支付|付款|转账|汇款|下单|购买|订阅|充值|提现/
const sensitiveEn =
  /\b(?:key|pin|otp|secret|private|account|card|bank|address|phone|email|sign|log|authorize|approve|allow|accept|confirm|submit|send|forward|post|publish|share|upload|download|delete|remove|erase|clear|reset|quit|close|install|execute|pay|transfer|buy|purchase|subscribe|withdraw)\b/i

function localOnly(label) {
  if (!/^[a-z\p{Script=Han}]+(?:[ -](?:[a-z\p{Script=Han}]+|\d{1,2})){0,3}$/iu.test(label)) return false
  if (label.length < 2 || label.length > 36) return false
  if (
    /^(?:这里|那里|这个|那个|按钮|控件|(?:this|that)(?: one)?|these|those|here|there|it|button|ok)$/i.test(
      label,
    )
  )
    return false
  if (/\b(?:a|an|the|on|at|to|for|of|is|this|that)$/i.test(label)) return false
  const compact = label.replace(/[ -]/g, '')
  if (withdrawn(label) || clauseZh.test(compact) || sensitiveZh.test(compact)) return false
  if (/password|passwd|passcode|token|apikey|secret|login|signin|checkout|payment/i.test(compact))
    return false
  const words = label.replace(/([a-z])([A-Z])/g, '$1 $2')
  return !clauseEn.test(words) && !sensitiveEn.test(words)
}

function unquote(value) {
  return value
    .trim()
    .replace(/^"([^"]+)"$|^“([^”]+)”$|^「([^」]+)」$/, '$1$2$3')
    .trim()
}

function parseCommand(text, allowLocalLabel) {
  if (typeof text !== 'string' || text.length > 140 || /[\p{C}\p{Zl}\p{Zp}]/u.test(text)) return null
  const phrase = text
    .normalize('NFC')
    .trim()
    .replace(/ +/g, ' ')
    .replace(/[。.!！]$/, '')
    .trim()
  // Compare the entire utterance, not an alias, a prefix, or a phonetic guess.
  // Even two phrases addressing the same control may express different intent.
  const key = phrase.toLowerCase()
  const command = phrase.replace(/^(?:请 *(?:帮我 *)?|帮我 *|please )/i, '')
  const direct = point.exec(command)
  if (direct) {
    const gesture = /^(?:点击|单击|点一下|click )/i.test(direct[1]) ? 'click' : 'mark'
    const label = unquote(
      direct[2]
        .trim()
        .replace(/^the /i, '')
        .replace(/(?:按钮| button)$/i, ''),
    )
    const target = canvas.get(label.toLowerCase())
    if (target) return { key, label, gesture, target }
    if (commonLabel.test(label) || iconLabel.test(label) || (allowLocalLabel && localOnly(label)))
      return { key, label, gesture }
    return null
  }

  const change = themeZh.exec(command) ?? themeEn.exec(command)
  if (!change) return null
  const label = unquote(change[1])
  const target = canvas.get(label.toLowerCase())
  if (!themes.has(target)) return null
  return { key, label, gesture: 'click', target, desired: true }
}

export function voiceIntent(text) {
  return parseCommand(text, false)
}

// A label alone never authorizes dispatch. A completed clause needs a
// separate boundary check, screenshot grounding and desktop approval.
export function voiceLabel(text) {
  return parseCommand(text, true)
}

// After an explicit sequencing word, keep locating the first control locally
// while the user describes the next step. Never plan against just a prefix.
export function voicePreview(text) {
  const single = voiceLabel(text)
  if (single || typeof text !== 'string' || text.length > 240 || /[\p{C}]/u.test(text)) return single
  const sequence = /^(.+?)(?:[，, ]*(?:然后|接着)|,? (?:and )?then\b)(.*)$/i.exec(text)
  if (
    !sequence ||
    withdrawn(text) ||
    /如果|不要|先别|改成|换成|不是|停|取消|等一下|\b(if|unless|wait|instead|actually|not|stop)\b/i.test(
      sequence[2],
    )
  )
    return null
  const first = voiceLabel(sequence[1])
  return first && { ...first, key: 'sequence:' + first.key }
}

// Only a fixed set of ordinary control names can start an early request.
// A match still needs the same final key and a fresh observation at dispatch.
export function voiceDraft(text) {
  const intent = voiceIntent(text)
  if (!intent || intent.target === 'reset' || intent.target === 'title') return ''
  return intent.key
}

// A single requested click has already been delivered. The next observation
// may verify it or report uncertainty, never dispatch a second interaction.
export function verifyOnly(task) {
  return !!(
    task.config.incremental &&
    !task.config.instructions &&
    task.voice &&
    task.rounds === 2 &&
    task.history?.length === 1 &&
    task.history[0].name === 'click' &&
    voiceDraft(task.goal) &&
    voiceIntent(task.goal)?.gesture === 'click'
  )
}

export const verifyPrompt =
  'The one requested click was already dispatched. Inspect the newest image. Return only done with brief visual evidence or say the result cannot be verified. Never repeat the click or act again.'

export function enforceVerification(actions) {
  if (actions.length !== 1 || actions[0].name !== 'done')
    throw Error('已点击一次，无法确认结果，已阻止后续操作')
  return actions
}
