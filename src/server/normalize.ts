import path from 'node:path'
import { h } from '@luckylillia-dev/plugin-sdk'
import {
  API_PREFIX,
  type OfficialKeyboardButton,
  type OfficialKeyboardRow,
  type OfficialMessageElement,
  type OfficialScope,
  type PassiveTargetItem,
  type SendMessageRequest,
  type SendMessageSegment,
} from '../shared/types.js'

export interface RawAttachment {
  url?: string
  filename?: string
  content_type?: string
  width?: number
  height?: number
  size?: number
  voice_wav_url?: string
  asr_refer_text?: string
}

export interface RawTencentMessage {
  id?: string
  content?: string
  timestamp?: string
  group_openid?: string
  group_id?: string
  channel_id?: string
  guild_id?: string
  attachments?: RawAttachment[]
  mentions?: Array<{ id?: string; member_openid?: string; user_openid?: string; username?: string; is_you?: boolean }>
  markdown?: { content?: string; custom_template_id?: string; params?: { key: string; values: string[] }[] }
  keyboard?: { id?: string; content?: { rows?: Array<{ buttons?: Array<Record<string, unknown>> }> } }
  ark?: { template_id?: number; kv?: unknown[] }
  author?: {
    id?: string
    username?: string
    avatar?: string
    bot?: boolean
    member_openid?: string
    user_openid?: string
    member_role?: string
  }
  message_scene?: { source?: string; ext?: string[] }
  msg_elements?: Array<{ msg_idx?: string; content?: string; attachments?: RawAttachment[] }>
}

const RAW_CACHE_TTL_MS = 60_000
const RAW_CACHE_MAX = 500

export class RawPayloadCache {
  private readonly entries = new Map<string, { data: RawTencentMessage; at: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  set(botSid: string, rawMsgId: string, data: RawTencentMessage): void {
    if (!rawMsgId) return
    const key = `${botSid}::${rawMsgId}`
    this.entries.delete(key)
    this.entries.set(key, { data, at: this.now() })
    this.sweep()
  }

  take(botSid: string, msgId: string): RawTencentMessage | undefined {
    if (!msgId) return undefined
    const rawId = msgId.startsWith('qqguild:') ? msgId.slice('qqguild:'.length) : msgId
    const key = `${botSid}::${rawId}`
    const hit = this.entries.get(key)
    if (!hit) return undefined
    this.entries.delete(key)
    if (this.now() - hit.at > RAW_CACHE_TTL_MS) return undefined
    return hit.data
  }

  peek(botSid: string, msgId: string): RawTencentMessage | undefined {
    if (!msgId) return undefined
    const rawId = msgId.startsWith('qqguild:') ? msgId.slice('qqguild:'.length) : msgId
    const hit = this.entries.get(`${botSid}::${rawId}`)
    if (!hit || this.now() - hit.at > RAW_CACHE_TTL_MS) return undefined
    return hit.data
  }

  clear(): void {
    this.entries.clear()
  }

  private sweep(): void {
    const now = this.now()
    for (const [k, v] of this.entries) {
      if (now - v.at > RAW_CACHE_TTL_MS) this.entries.delete(k)
    }
    while (this.entries.size > RAW_CACHE_MAX) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
  }
}

export function normalizeUrl(raw: string | undefined): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('//')) return `https:${trimmed}`
  if (/^[a-z][a-z\d+.-]*:/i.test(trimmed)) return trimmed
  if (trimmed.startsWith('/')) return trimmed
  return `https://${trimmed}`
}

function parseRawKeyboardRows(keyboard: RawTencentMessage['keyboard']): OfficialKeyboardRow[] {
  const rawRows = keyboard?.content?.rows
  if (!Array.isArray(rawRows)) return []
  const rows: OfficialKeyboardRow[] = []
  for (const row of rawRows) {
    if (!row || !Array.isArray(row.buttons)) continue
    const buttons: OfficialKeyboardButton[] = []
    for (const btn of row.buttons) {
      if (!btn || typeof btn !== 'object') continue
      const render = (btn.render_data && typeof btn.render_data === 'object' ? btn.render_data : {}) as Record<string, unknown>
      const action = (btn.action && typeof btn.action === 'object' ? btn.action : {}) as Record<string, unknown>
      const actionType = action.type === 0 || action.type === 1 || action.type === 2 ? action.type : 2
      const style = render.style === 0 || render.style === 1 || render.style === 3 || render.style === 4 ? render.style : 1
      buttons.push({
        id: typeof btn.id === 'string' ? btn.id : undefined,
        label: String(render.label ?? action.data ?? '按钮'),
        visitedLabel: typeof render.visited_label === 'string' ? render.visited_label : undefined,
        style,
        actionType,
        data: String(action.data ?? ''),
        enter: typeof action.enter === 'boolean' ? action.enter : undefined,
        reply: typeof action.reply === 'boolean' ? action.reply : undefined,
        unsupportTips: typeof action.unsupport_tips === 'string' ? action.unsupport_tips : undefined,
      })
    }
    if (buttons.length > 0) rows.push({ buttons })
  }
  return rows
}

function extractTextFromChildren(children: readonly h[]): string {
  let out = ''
  for (const child of children) {
    if (child.type === 'text') out += String(child.attrs.content ?? '')
    else if (child.type === 'br') out += '\n'
    else if (child.type === 'p') {
      if (out && !out.endsWith('\n')) out += '\n'
      out += extractTextFromChildren(child.children)
      if (!out.endsWith('\n')) out += '\n'
    } else if (child.type === 'face') {
      out += child.attrs.name ? `[${child.attrs.name}]` : `[表情:${child.attrs.id ?? ''}]`
    } else if (child.type === 'at') {
      out += child.attrs.type === 'all' ? '@全体成员' : `@${child.attrs.name || child.attrs.id || ''}`
    } else if (child.type === 'img' || child.type === 'image') {
      out += '[图片]'
    } else if (child.type === 'audio') {
      out += '[语音]'
    } else if (child.type === 'video') {
      out += '[视频]'
    } else if (child.type === 'file') {
      out += `[文件${child.attrs.title ? `:${child.attrs.title}` : ''}]`
    } else if (child.children.length) {
      out += extractTextFromChildren(child.children)
    }
  }
  return out.trim()
}

function attachmentKind(att: RawAttachment): 'image' | 'audio' | 'video' | 'file' {
  const ct = (att.content_type ?? '').toLowerCase()
  if (ct.startsWith('image')) return 'image'
  if (ct === 'voice' || ct.startsWith('audio')) return 'audio'
  if (ct.startsWith('video')) return 'video'
  return 'file'
}

function findMatchingAttachment(
  attachments: RawAttachment[],
  used: Set<number>,
  kind: 'image' | 'audio' | 'video' | 'file',
  src: string,
): RawAttachment | undefined {
  const normSrc = normalizeUrl(src)
  for (let i = 0; i < attachments.length; i++) {
    if (used.has(i)) continue
    const att = attachments[i]
    const attUrl = normalizeUrl(att.url)
    const wavUrl = normalizeUrl(att.voice_wav_url)
    if (normSrc && (normSrc === attUrl || normSrc === wavUrl)) {
      used.add(i)
      return att
    }
  }
  for (let i = 0; i < attachments.length; i++) {
    if (used.has(i)) continue
    if (attachmentKind(attachments[i]) === kind) {
      used.add(i)
      return attachments[i]
    }
  }
  return undefined
}

function parseButtonElement(el: h): OfficialKeyboardButton {
  const attrs = el.attrs ?? {}
  const rawRender = attrs.render_data ?? attrs.renderData
  const renderObj = (rawRender && typeof rawRender === 'object' ? rawRender : {}) as Record<string, unknown>
  const actionObj = (attrs.action && typeof attrs.action === 'object' ? attrs.action : {}) as Record<string, unknown>
  const label = String(renderObj.label ?? (extractTextFromChildren(el.children) || attrs.text || attrs.href || attrs.id || '按钮'))
  const rawType = attrs.type ?? actionObj.type
  const actionType: 0 | 1 | 2 = rawType === 'link' || rawType === 0 ? 0 : rawType === 'action' || rawType === 1 ? 1 : 2
  const data = String(attrs.data ?? actionObj.data ?? (actionType === 0 ? attrs.href ?? '' : attrs.text ?? attrs.id ?? label))
  const rawStyle = renderObj.style ?? attrs.style
  const style = rawStyle === 0 || rawStyle === 1 || rawStyle === 3 || rawStyle === 4 ? rawStyle : 1
  const visitedRaw = renderObj.visited_label ?? renderObj.visitedLabel
  const tipsRaw = actionObj.unsupport_tips ?? actionObj.unsupportTips
  return {
    id: typeof attrs.id === 'string' ? attrs.id : undefined,
    label,
    visitedLabel: typeof visitedRaw === 'string' ? visitedRaw : undefined,
    style,
    actionType,
    data,
    enter: typeof actionObj.enter === 'boolean' ? actionObj.enter : undefined,
    reply: typeof actionObj.reply === 'boolean' ? actionObj.reply : undefined,
    unsupportTips: typeof tipsRaw === 'string' ? tipsRaw : undefined,
  }
}

export function normalizeIncomingElements(
  elements: readonly h[],
  rawData?: RawTencentMessage,
  options?: { uploadDir?: string },
): OfficialMessageElement[] {
  const out: OfficialMessageElement[] = []
  const rawAttachments = Array.isArray(rawData?.attachments) ? rawData.attachments : []
  const usedAttachments = new Set<number>()
  const looseButtons: OfficialKeyboardButton[] = []

  const flushLooseButtons = () => {
    if (looseButtons.length === 0) return
    out.push({ type: 'keyboard', rows: [{ buttons: looseButtons.splice(0, looseButtons.length) }] })
  }

  const pushText = (text: string) => {
    if (!text) return
    const prev = out[out.length - 1]
    if (prev && prev.type === 'text') {
      prev.text += text
    } else {
      out.push({ type: 'text', text })
    }
  }

  const resolveLocalPreview = (src: string): { url: string; localFile?: string } => {
    if (!options?.uploadDir) return { url: normalizeUrl(src) }
    const isRemote = /^(https?:|data:|base64:)/i.test(src) || src.startsWith('//')
    if (isRemote) return { url: normalizeUrl(src) }
    const abs = path.resolve(src)
    const dir = path.resolve(options.uploadDir)
    if (isInsideDirectory(dir, abs)) {
      const base = path.basename(abs)
      return {
        url: `${API_PREFIX}/media-proxy?local=${encodeURIComponent(base)}`,
        localFile: base,
      }
    }
    return { url: normalizeUrl(src) }
  }

  const visit = (list: readonly h[]) => {
    for (const el of list) {
      const { type, attrs, children } = el
      if (type !== 'button' && type !== 'qq:button') flushLooseButtons()

      if (type === 'text') {
        pushText(String(attrs.content ?? ''))
      } else if (type === 'br') {
        pushText('\n')
      } else if (type === 'p') {
        if (out.length > 0 && out[out.length - 1].type === 'text' && !(out[out.length - 1] as { text: string }).text.endsWith('\n')) {
          pushText('\n')
        }
        visit(children)
        if (out.length > 0 && out[out.length - 1].type === 'text' && !(out[out.length - 1] as { text: string }).text.endsWith('\n')) {
          pushText('\n')
        }
      } else if (type === 'a') {
        const label = extractTextFromChildren(children)
        const href = String(attrs.href ?? '')
        pushText(href && label && label !== href ? `${label} (${href})` : href || label)
      } else if (type === 'at') {
        if (attrs.type === 'all') {
          out.push({ type: 'at', all: true, name: '全体成员' })
        } else {
          out.push({
            type: 'at',
            userId: attrs.id ? String(attrs.id) : undefined,
            name: attrs.name ? String(attrs.name) : undefined,
          })
        }
      } else if (type === 'face') {
        out.push({
          type: 'face',
          id: String(attrs.id ?? ''),
          name: attrs.name ? String(attrs.name) : undefined,
        })
      } else if (type === 'sharp') {
        out.push({
          type: 'sharp',
          channelId: String(attrs.id ?? ''),
          name: attrs.name ? String(attrs.name) : undefined,
        })
      } else if (type === 'quote') {
        const quoteContent = extractTextFromChildren(children)
        out.push({
          type: 'quote',
          msgId: String(attrs.id ?? ''),
          content: quoteContent || undefined,
        })
      } else if (type === 'img' || type === 'image') {
        const rawSrc = String(attrs.src ?? attrs.url ?? '')
        const att = findMatchingAttachment(rawAttachments, usedAttachments, 'image', rawSrc)
        const resolved = resolveLocalPreview(rawSrc || att?.url || '')
        out.push({
          type: 'image',
          url: resolved.url,
          localFile: resolved.localFile,
          width: typeof attrs.width === 'number' ? attrs.width : att?.width,
          height: typeof attrs.height === 'number' ? attrs.height : att?.height,
          filename: String(attrs.title ?? attrs.filename ?? att?.filename ?? '') || undefined,
          size: att?.size,
        })
      } else if (type === 'video') {
        const rawSrc = String(attrs.src ?? attrs.url ?? '')
        const att = findMatchingAttachment(rawAttachments, usedAttachments, 'video', rawSrc)
        const resolved = resolveLocalPreview(rawSrc || att?.url || '')
        out.push({
          type: 'video',
          url: resolved.url,
          localFile: resolved.localFile,
          filename: String(attrs.title ?? attrs.filename ?? att?.filename ?? '') || undefined,
          size: att?.size,
        })
      } else if (type === 'audio') {
        const rawSrc = String(attrs.src ?? attrs.url ?? '')
        const att = findMatchingAttachment(rawAttachments, usedAttachments, 'audio', rawSrc)
        const primaryUrl = att?.url ? normalizeUrl(att.url) : resolveLocalPreview(rawSrc).url
        const resolved = resolveLocalPreview(rawSrc)
        const wavUrl = att?.voice_wav_url ? normalizeUrl(att.voice_wav_url) : (/\.wav(\?|$)/i.test(resolved.url) ? resolved.url : undefined)
        out.push({
          type: 'audio',
          url: resolved.localFile ? resolved.url : primaryUrl,
          wavUrl,
          asrText: att?.asr_refer_text || undefined,
          filename: String(attrs.title ?? attrs.filename ?? att?.filename ?? '') || undefined,
          size: att?.size,
          localFile: resolved.localFile,
        })
      } else if (type === 'file') {
        const rawSrc = String(attrs.src ?? attrs.url ?? '')
        const att = findMatchingAttachment(rawAttachments, usedAttachments, 'file', rawSrc)
        const resolved = resolveLocalPreview(rawSrc || att?.url || '')
        out.push({
          type: 'file',
          url: resolved.url,
          localFile: resolved.localFile,
          filename: String(attrs.title ?? attrs.filename ?? att?.filename ?? '') || undefined,
          size: att?.size,
          contentType: att?.content_type || undefined,
        })
      } else if (type === 'markdown' || type === 'qq:rawmarkdown' || type === 'qq:rawmarkdown-without-keyboard' || type === 'qq:markdown') {
        const mdContent = typeof attrs.content === 'string'
          ? attrs.content
          : typeof attrs.markdown?.content === 'string'
            ? attrs.markdown.content
            : extractTextFromChildren(children)
        const rawTemplateId = attrs.custom_template_id ?? attrs.customTemplateId
          ?? attrs.markdown?.custom_template_id ?? attrs.markdown?.customTemplateId
        const templateId = typeof rawTemplateId === 'string' ? rawTemplateId : undefined
        const params = Array.isArray(attrs.params)
          ? attrs.params
          : Array.isArray(attrs.markdown?.params)
            ? attrs.markdown.params
            : undefined
        out.push({
          type: 'markdown',
          content: mdContent,
          templateId,
          params,
        })
        if (attrs.keyboard) {
          const rows = parseRawKeyboardRows(attrs.keyboard)
          if (rows.length > 0 || attrs.keyboard.id) {
            out.push({ type: 'keyboard', rows, templateId: attrs.keyboard.id })
          }
        }
      } else if (type === 'button-group') {
        const rowButtons = children.filter(c => c.type === 'button' || c.type === 'qq:button').map(parseButtonElement)
        if (rowButtons.length > 0) {
          const prev = out[out.length - 1]
          if (prev && prev.type === 'keyboard') {
            prev.rows.push({ buttons: rowButtons })
          } else {
            out.push({ type: 'keyboard', rows: [{ buttons: rowButtons }] })
          }
        }
      } else if (type === 'button' || type === 'qq:button') {
        looseButtons.push(parseButtonElement(el))
      } else if (type === 'card') {
        out.push({
          type: 'card',
          title: typeof attrs.title === 'string' ? attrs.title : undefined,
          url: typeof attrs.url === 'string' ? attrs.url : undefined,
          desc: typeof attrs.desc === 'string' ? attrs.desc : undefined,
          image: typeof attrs.image === 'string' ? attrs.image : undefined,
          prompt: typeof attrs.prompt === 'string' ? attrs.prompt : undefined,
        })
      } else if (type === 'qq:ark' || type === 'qq:ark23' || type === 'qq:ark24' || type === 'qq:ark37') {
        const raw = (attrs.ark && typeof attrs.ark === 'object' ? attrs.ark
          : attrs.content && typeof attrs.content === 'object' ? attrs.content : attrs) as Record<string, unknown>
        const templateId = typeof raw.template_id === 'number'
          ? raw.template_id
          : type === 'qq:ark23' ? 23 : type === 'qq:ark24' ? 24 : type === 'qq:ark37' ? 37 : undefined
        out.push({ type: 'ark', templateId, raw })
      } else if (type === 'qq:json') {
        const kb = attrs.keyboard
        const rows = parseRawKeyboardRows(kb)
        const tid = typeof attrs.id === 'string' ? attrs.id : typeof attrs.templateId === 'string' ? attrs.templateId : kb?.id
        out.push({ type: 'keyboard', rows, templateId: tid })
      } else if (type === 'passive') {
        // Control element only; do not render
      } else if (children.length > 0) {
        visit(children)
      }
    }
  }

  visit(elements)
  flushLooseButtons()

  // Append any unmatched raw attachments that Satori elements did not carry
  for (let i = 0; i < rawAttachments.length; i++) {
    if (usedAttachments.has(i)) continue
    const att = rawAttachments[i]
    const kind = attachmentKind(att)
    const url = normalizeUrl(att.url)
    if (kind === 'image' && url) {
      out.push({ type: 'image', url, width: att.width, height: att.height, filename: att.filename, size: att.size })
    } else if (kind === 'video' && url) {
      out.push({ type: 'video', url, filename: att.filename, size: att.size })
    } else if (kind === 'audio' && (url || att.voice_wav_url)) {
      out.push({
        type: 'audio',
        url: url || normalizeUrl(att.voice_wav_url),
        wavUrl: att.voice_wav_url ? normalizeUrl(att.voice_wav_url) : undefined,
        asrText: att.asr_refer_text || undefined,
        filename: att.filename,
        size: att.size,
      })
    } else if (url) {
      out.push({ type: 'file', url, filename: att.filename, size: att.size, contentType: att.content_type })
    }
  }

  // Append any raw markdown / keyboard / ark that Satori elements omitted
  if (rawData?.markdown && !out.some(e => e.type === 'markdown')) {
    out.push({
      type: 'markdown',
      content: rawData.markdown.content ?? '',
      templateId: rawData.markdown.custom_template_id,
      params: rawData.markdown.params,
    })
  }
  if (rawData?.keyboard && !out.some(e => e.type === 'keyboard')) {
    const rows = parseRawKeyboardRows(rawData.keyboard)
    if (rows.length > 0 || rawData.keyboard.id) {
      out.push({ type: 'keyboard', rows, templateId: rawData.keyboard.id })
    }
  }
  if (rawData?.ark && !out.some(e => e.type === 'ark')) {
    out.push({
      type: 'ark',
      templateId: rawData.ark.template_id,
      raw: rawData.ark as Record<string, unknown>,
    })
  }

  // Trim dangling whitespace-only text elements if other elements exist
  if (out.length > 1) {
    return out.filter(el => !(el.type === 'text' && el.text.trim() === ''))
  }
  return out
}

export function elementsPreview(elements: readonly OfficialMessageElement[]): string {
  const parts: string[] = []
  for (const el of elements) {
    switch (el.type) {
      case 'text':
        if (el.text.trim()) parts.push(el.text.trim())
        break
      case 'at':
        parts.push(el.all ? '@全体成员' : `@${el.name || el.userId || '成员'}`)
        break
      case 'face':
        parts.push(el.name ? `[${el.name}]` : `[表情:${el.id}]`)
        break
      case 'sharp':
        parts.push(`#${el.name || el.channelId}`)
        break
      case 'image':
        parts.push('[图片]')
        break
      case 'video':
        parts.push('[视频]')
        break
      case 'audio':
        parts.push(el.asrText ? `[语音] ${el.asrText}` : '[语音]')
        break
      case 'file':
        parts.push(el.filename ? `[文件] ${el.filename}` : '[文件]')
        break
      case 'markdown':
        parts.push(el.content.trim() ? el.content.replace(/[#*_`>\[\]()]/g, '').trim().slice(0, 60) : '[Markdown]')
        break
      case 'keyboard':
        parts.push('[按钮消息]')
        break
      case 'ark':
        parts.push('[Ark卡片]')
        break
      case 'card':
        parts.push(el.title ? `[卡片] ${el.title}` : '[卡片]')
        break
      case 'system':
        parts.push(el.text)
        break
      case 'quote':
        break
    }
  }
  const joined = parts.join(' ').replace(/\s+/g, ' ').trim()
  return joined.length > 120 ? `${joined.slice(0, 117)}...` : joined
}

export function isInsideDirectory(rootDir: string, targetPath: string): boolean {
  const resolvedRoot = path.resolve(rootDir)
  const resolvedTarget = path.resolve(targetPath)
  const rel = path.relative(resolvedRoot, resolvedTarget)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

export function resolveUploadedFile(uploadDir: string, rawFilePath: string): { absPath: string; fileName: string } {
  const trimmed = rawFilePath.trim()
  if (!trimmed) throw new Error('文件路径不能为空')
  const candidate = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(uploadDir, trimmed)
  if (!isInsideDirectory(uploadDir, candidate)) {
    throw new Error('非法的文件路径（超出上传目录范围）')
  }
  return { absPath: candidate, fileName: path.basename(candidate) }
}

export interface BuiltOutgoingPayload {
  elements: h[]
  previewElements: OfficialMessageElement[]
  plainText: string
  /** Optional direct Tencent payload for forceProactive text/markdown/ark sends (Group, C2C, Guild, Guild DM). */
  directProactiveBody?: Record<string, unknown>
}

function escapeGroupMarkdownText(text: string): string {
  const entity = (ch: string) => ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : `&#${ch.charCodeAt(0)};`
  const blank = (m: string) => m.endsWith(' ') ? '&nbsp;' : ''
  return text
    .replace(/([&<>*_~`[\]#$]) ?/g, (m, ch: string) => entity(ch) + blank(m))
    .replace(/^([ \t]*)([-+=]) ?/gm, (m, sp: string, ch: string) => sp + entity(ch) + blank(m))
    .replace(/^([ \t]*\d+)([.)]) ?/gm, (m, num: string, ch: string) => num + entity(ch) + blank(m))
}

function stripGuildPrefix(id: string): string {
  if (id.startsWith('private:qqguild:')) return id.slice('private:qqguild:'.length)
  if (id.startsWith('qqguild:')) return id.slice('qqguild:'.length)
  return id
}

function buildKeyboardButtonElement(btn: OfficialKeyboardButton): h {
  const label = (btn.label || btn.data || '按钮').trim()
  return h('button', {
    ...(btn.id ? { id: btn.id } : {}),
    style: btn.style ?? 1,
    render_data: {
      label,
      visited_label: btn.visitedLabel || label,
      style: btn.style ?? 1,
    },
    action: {
      type: btn.actionType,
      data: btn.data ?? '',
      permission: { type: 2 },
      // Explicit `enter: false` for non-link buttons overrides LuckyLillia.Bot `decodeButton`'s `enter: true` default
      ...(btn.actionType !== 0 ? { enter: false } : {}),
      ...(btn.reply !== undefined ? { reply: btn.reply } : {}),
      ...(btn.unsupportTips ? { unsupport_tips: btn.unsupportTips } : {}),
    },
  }, label)
}

function buildDirectKeyboard(rows: OfficialKeyboardRow[]): Record<string, unknown> | undefined {
  const validRows = rows
    .filter(r => Array.isArray(r.buttons) && r.buttons.length > 0)
    .map(r => ({
      buttons: r.buttons.slice(0, 5).map(btn => {
        const label = (btn.label || btn.data || '按钮').trim()
        return {
          ...(btn.id ? { id: btn.id } : {}),
          render_data: {
            label,
            visited_label: btn.visitedLabel || label,
            style: btn.style ?? 1,
          },
          action: {
            type: btn.actionType,
            data: btn.data ?? '',
            permission: { type: 2 },
            ...(btn.reply !== undefined ? { reply: btn.reply } : {}),
            ...(btn.unsupportTips ? { unsupport_tips: btn.unsupportTips } : {}),
          },
        }
      }),
    }))
  if (!validRows.length) return undefined
  return { content: { rows: validRows } }
}

export function buildOutgoingElements(
  req: SendMessageRequest,
  scope: OfficialScope,
  options: { uploadDir: string; passiveTarget?: PassiveTargetItem; botAppId?: string },
): BuiltOutgoingPayload {
  const elements: h[] = []
  const previewElements: OfficialMessageElement[] = []

  if (req.quoteMsgId) {
    elements.push(h('quote', { id: req.quoteMsgId }))
    previewElements.push({ type: 'quote', msgId: req.quoteMsgId })
  }

  if (!req.forceProactive) {
    if (options.passiveTarget) {
      if (options.passiveTarget.eventId) {
        elements.push(h('passive', { eventId: options.passiveTarget.eventId }))
      } else {
        elements.push(h('passive', { messageId: options.passiveTarget.msgId }))
      }
    } else if (!('passiveTarget' in options) && req.passiveMsgId) {
      elements.push(h('passive', { messageId: req.passiveMsgId }))
    }
  }

  let directProactiveBody: Record<string, unknown> | undefined
  const isGuild = scope === 'guild_channel' || scope === 'guild_dm'

  if (req.mode === 'markdown') {
    const md = (req.markdown ?? '').trim()
    const rows = Array.isArray(req.buttons) ? req.buttons.filter(r => r.buttons?.length > 0) : []
    if (!md && rows.length === 0) throw new Error('Markdown 内容与按钮不能同时为空')
    if (md) {
      elements.push(h('markdown', { content: md }))
      previewElements.push({ type: 'markdown', content: md })
    }
    if (rows.length > 0) {
      const sanitizedRows: OfficialKeyboardRow[] = rows.map(row => ({
        buttons: row.buttons.slice(0, 5).map(({ enter: _enter, ...rest }) => rest),
      }))
      for (const row of sanitizedRows) {
        elements.push(h('button-group', {}, row.buttons.map(buildKeyboardButtonElement)))
      }
      previewElements.push({ type: 'keyboard', rows: sanitizedRows })
    }
    const keyboard = buildDirectKeyboard(rows)
    directProactiveBody = {
      msg_type: 2,
      markdown: { content: md || ' ' },
      ...(keyboard ? { keyboard, ...(isGuild && options.botAppId ? { bot_appid: options.botAppId } : {}) } : {}),
    }
  } else if (req.mode === 'ark') {
    const rawText = (req.arkJson ?? '').trim()
    if (!rawText) throw new Error('Ark JSON 不能为空')
    let parsed: Record<string, unknown>
    try {
      const value = JSON.parse(rawText)
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('Ark JSON 必须为对象')
      }
      parsed = value as Record<string, unknown>
    } catch (e) {
      throw new Error(`Ark JSON 格式无效: ${(e as Error).message}`)
    }
    if (typeof parsed.template_id !== 'number' || !Array.isArray(parsed.kv)) {
      throw new Error('Ark 对象必须包含数字 template_id 与数组 kv')
    }
    elements.push(h('qq:ark', { ark: parsed }))
    previewElements.push({ type: 'ark', templateId: parsed.template_id, raw: parsed })
    directProactiveBody = { msg_type: 3, content: ' ', ark: parsed }
  } else {
    const segments: SendMessageSegment[] = Array.isArray(req.segments) && req.segments.length > 0
      ? req.segments
      : (req.text ? [{ type: 'text', text: req.text }] : [])
    if (segments.length === 0) throw new Error('消息内容不能为空')

    let hasMedia = false
    let groupNeedsMarkdown = false
    let plainBuf = ''
    let mdBuf = ''
    let guildBuf = ''

    for (const seg of segments) {
      if (seg.type === 'text') {
        if (!seg.text) continue
        elements.push(h.text(seg.text))
        previewElements.push({ type: 'text', text: seg.text })
        plainBuf += seg.text
        mdBuf += escapeGroupMarkdownText(seg.text)
        guildBuf += seg.text
      } else if (seg.type === 'at') {
        if (seg.all) {
          elements.push(h('at', { type: 'all' }))
          previewElements.push({ type: 'at', all: true, name: '全体成员' })
          if (scope === 'group') {
            plainBuf += '<qqbot-at-everyone />'
            mdBuf += '<qqbot-at-everyone />'
          } else if (isGuild) {
            guildBuf += '@everyone'
          } else {
            plainBuf += '@全体成员'
          }
        } else if (seg.userId) {
          elements.push(h.at(seg.userId, seg.name ? { name: seg.name } : {}))
          previewElements.push({ type: 'at', userId: seg.userId, name: seg.name })
          if (scope === 'group') {
            groupNeedsMarkdown = true
            plainBuf += seg.name ? `@${seg.name}` : ''
            mdBuf += `<qqbot-at-user id="${seg.userId}" />`
          } else if (isGuild) {
            guildBuf += `<@${stripGuildPrefix(seg.userId)}>`
          } else if (seg.name) {
            plainBuf += `@${seg.name}`
          }
        }
      } else if (seg.type === 'face') {
        elements.push(h('face', { id: seg.id, ...(seg.name ? { name: seg.name } : {}) }))
        previewElements.push({ type: 'face', id: seg.id, name: seg.name })
        const fallbackText = seg.name ? `[${seg.name}]` : `[表情:${seg.id}]`
        plainBuf += fallbackText
        mdBuf += escapeGroupMarkdownText(fallbackText)
        guildBuf += `<emoji:${seg.id}>`
      } else if (seg.type === 'image' || seg.type === 'video' || seg.type === 'audio' || seg.type === 'file') {
        if (isGuild && seg.type !== 'image') {
          throw new Error('QQ 频道暂仅支持发送图片媒体，不支持视频/语音/文件')
        }
        hasMedia = true
        let src: string
        let previewUrl: string
        let localFile: string | undefined
        if (seg.filePath) {
          const resolved = resolveUploadedFile(options.uploadDir, seg.filePath)
          src = resolved.absPath
          localFile = resolved.fileName
          previewUrl = `${API_PREFIX}/media-proxy?local=${encodeURIComponent(resolved.fileName)}`
        } else if (seg.url) {
          src = normalizeUrl(seg.url)
          previewUrl = src
        } else {
          throw new Error(`${seg.type} 媒体缺少文件或 URL`)
        }
        const metaAttrs = seg.filename ? { title: seg.filename } : {}
        if (seg.type === 'image') {
          elements.push(h.image(src, metaAttrs))
          previewElements.push({ type: 'image', url: previewUrl, filename: seg.filename, localFile })
        } else if (seg.type === 'video') {
          elements.push(h.video(src, metaAttrs))
          previewElements.push({ type: 'video', url: previewUrl, filename: seg.filename, localFile })
        } else if (seg.type === 'audio') {
          elements.push(h.audio(src, metaAttrs))
          previewElements.push({ type: 'audio', url: previewUrl, filename: seg.filename, localFile })
        } else {
          elements.push(h.file(src, metaAttrs))
          previewElements.push({ type: 'file', url: previewUrl, filename: seg.filename, localFile })
        }
      }
    }

    if (!hasMedia) {
      if (isGuild) {
        if (guildBuf.trim()) directProactiveBody = { content: guildBuf }
      } else if (groupNeedsMarkdown) {
        if (mdBuf.trim()) directProactiveBody = { msg_type: 2, markdown: { content: mdBuf } }
      } else if (plainBuf.trim()) {
        directProactiveBody = { msg_type: 0, content: plainBuf }
      }
    }
  }

  return {
    elements,
    previewElements,
    plainText: elementsPreview(previewElements),
    directProactiveBody,
  }
}
