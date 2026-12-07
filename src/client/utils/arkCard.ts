import { safeWebUrl } from './qqMarkdown'

type ObjectValue = Record<string, unknown>
const object = (value: unknown): value is ObjectValue => !!value && typeof value === 'object' && !Array.isArray(value)
const record = (value: unknown): ObjectValue => object(value) ? value : {}
const text = (value: unknown): string => typeof value === 'string' ? value.trim().slice(0, 2000) : ''

export interface ArkCard {
  kind: 'forum' | 'miniapp' | 'music' | 'contact' | 'link' | 'template' | 'generic'
  label: string
  title: string
  description?: string
  source?: string
  author?: string
  cover?: string
  icon?: string
  url?: string
  video?: boolean
  stats?: { label: string; value: number }[]
  lines?: string[]
  links?: { label: string; url?: string }[]
}

export type ArkCardAdapter = (data: ObjectValue) => ArkCard | null

function richText(value: unknown, depth = 0): string {
  if (depth > 4) return ''
  if (typeof value === 'string') return text(value)
  if (Array.isArray(value)) return value.slice(0, 64).map(item => richText(item, depth + 1)).join('').slice(0, 2000)
  if (!object(value)) return ''
  return text(value.text) || richText(value.text_content ?? value.contents, depth + 1)
}

function imageUrl(value: unknown): string | undefined {
  let url = text(value)
  if (url.startsWith('//')) url = 'https:' + url
  else if (/^(?:[a-z\d-]+\.)+[a-z]{2,}(?::\d+)?\//i.test(url)) url = 'https://' + url
  return safeWebUrl(url)
}

/** Parses QQ Official Bot API v2 Ark templates (`{ template_id: 23 | 24 | 37, kv: [...] }`). */
const officialTemplateAdapter: ArkCardAdapter = data => {
  const rawTemplateId = data.template_id ?? data.templateId
  const templateId = typeof rawTemplateId === 'number' ? rawTemplateId : Number(rawTemplateId)
  if (!Number.isFinite(templateId) || !Array.isArray(data.kv)) return null

  const kvMap = new Map<string, ObjectValue>()
  for (const item of data.kv.slice(0, 64)) {
    if (!object(item)) continue
    const key = text(item.key)
    if (key) kvMap.set(key, item)
  }
  const kvVal = (key: string) => text(kvMap.get(key)?.value)

  // Template 23: link + text list
  if (templateId === 23) {
    const desc = kvVal('#DESC#')
    const prompt = kvVal('#PROMPT#')
    const listObj = kvMap.get('#LIST#')?.obj
    const links: { label: string; url?: string }[] = []
    const lines: string[] = []
    if (Array.isArray(listObj)) {
      for (const entry of listObj.slice(0, 32)) {
        const objKv = object(entry) && Array.isArray(entry.obj_kv) ? entry.obj_kv : []
        let itemDesc = ''
        let itemLink = ''
        for (const pair of objKv) {
          if (!object(pair)) continue
          const k = text(pair.key)
          if (k === 'desc') itemDesc = text(pair.value)
          else if (k === 'link') itemLink = text(pair.value)
        }
        const safeLink = safeWebUrl(itemLink)
        if (itemDesc || safeLink) {
          if (safeLink) links.push({ label: itemDesc || safeLink, url: safeLink })
          else lines.push(itemDesc)
        }
      }
    }
    return {
      kind: 'template',
      label: 'Ark 23 列表卡片',
      title: desc || prompt || '列表消息',
      description: prompt && prompt !== desc ? prompt : undefined,
      lines,
      links,
    }
  }

  // Template 24: text + thumbnail
  if (templateId === 24) {
    const title = kvVal('#TITLE#') || kvVal('#DESC#') || kvVal('#PROMPT#') || '图文卡片'
    const subtitle = kvVal('#SUBTITLE#')
    const desc = kvVal('#METADESC#') || kvVal('#DESC#')
    return {
      kind: 'template',
      label: 'Ark 24 图文卡片',
      title,
      description: [subtitle, desc !== title ? desc : ''].filter(Boolean).join('\n') || undefined,
      cover: imageUrl(kvVal('#IMG#')),
      url: safeWebUrl(kvVal('#LINK#')),
    }
  }

  // Template 37: big image notice card
  if (templateId === 37) {
    const title = kvVal('#METATITLE#') || kvVal('#PROMPT#') || '大图卡片'
    const subtitle = kvVal('#METASUBTITLE#')
    return {
      kind: 'template',
      label: 'Ark 37 大图卡片',
      title,
      description: subtitle || undefined,
      cover: imageUrl(kvVal('#METACOVER#')),
      url: safeWebUrl(kvVal('#METAURL#')),
    }
  }

  // Generic template_id fallback
  const lines: string[] = []
  let title = ''
  let cover: string | undefined
  let url: string | undefined
  for (const [k, item] of kvMap) {
    const val = text(item.value)
    if (!val) continue
    if (!cover && /img|cover|pic|icon/i.test(k)) cover = imageUrl(val)
    else if (!url && /url|link/i.test(k)) url = safeWebUrl(val)
    else if (!title && /title|prompt|desc/i.test(k)) title = val
    else if (lines.length < 6) lines.push(`${k.replace(/^#|#$/g, '')}: ${val}`)
  }
  return {
    kind: 'template',
    label: `Ark ${templateId} 卡片`,
    title: title || `Ark ${templateId}`,
    cover,
    url,
    lines,
  }
}

const forumAdapter: ArkCardAdapter = data => {
  if (data.app !== 'com.tencent.forum') return null
  const detail = record(record(data.meta).detail)
  const feed = record(detail.feed)
  const channel = record(detail.channel_info)
  const poster = record(detail.poster)
  const videos = Array.isArray(feed.videos) ? feed.videos : []
  const images = Array.isArray(feed.images) ? feed.images : []
  const cover = record(record(videos[0]).cover)
  const title = richText(feed.title)
  const contents = richText(feed.contents)
  const stats = [['view_count', '浏览'], ['prefer_count', '赞'], ['comment_count', '评论']]
    .flatMap(([key, label]) => typeof feed[key] === 'number' && Number.isFinite(feed[key]) && feed[key] >= 0
      ? [{ label, value: feed[key] as number }]
      : [])
  if (!title && !contents && !text(channel.guild_name)) return null
  return {
    kind: 'forum',
    label: '频道帖子',
    title: title || contents || text(data.prompt) || '频道帖子',
    description: (contents !== title ? contents : '') || richText(feed.sub_title),
    source: [text(channel.guild_name), text(channel.channel_name)].filter(Boolean).join(' · '),
    author: text(poster.nick),
    icon: imageUrl(channel.guild_icon),
    cover: imageUrl(cover.pic_url) || imageUrl(record(images[0]).pic_url),
    video: videos.length > 0,
    url: safeWebUrl(text(detail.jump_url)),
    stats,
  }
}

/** Bounded traversal of metadata, not config/token/identifiers. Unknown apps share these fields. */
function metadataRecords(meta: unknown): ObjectValue[] {
  const records: ObjectValue[] = []
  const queue = [{ value: meta, depth: 0 }]
  for (let i = 0; i < queue.length && i < 128; i++) {
    const { value, depth } = queue[i]
    if (depth > 5) continue
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 32)) {
        if (queue.length < 128) queue.push({ value: item, depth: depth + 1 })
      }
    } else if (object(value)) {
      records.push(value)
      for (const [key, item] of Object.entries(value)) {
        if (['config', 'token', 'extra'].includes(key)) continue
        if (queue.length < 128 && item && typeof item === 'object') {
          queue.push({ value: item, depth: depth + 1 })
        }
      }
    }
  }
  return records
}

function genericCard(data: ObjectValue): ArkCard {
  const records = metadataRecords(data.meta ?? data)
  const firstText = (keys: string[]) => {
    for (const key of keys) {
      for (const item of records) {
        const value = richText(item[key])
        if (value) return value
      }
    }
    return ''
  }
  const firstUrl = (keys: string[], image = false) => {
    for (const key of keys) {
      for (const item of records) {
        const value = image ? imageUrl(item[key]) : safeWebUrl(text(item[key]))
        if (value) return value
      }
    }
  }
  const app = text(data.app)
  const kind = /miniapp/i.test(app) ? 'miniapp'
    : /music/i.test(app) ? 'music'
      : /contact/i.test(app) ? 'contact'
        : /structmsg/i.test(app) ? 'link'
          : 'generic'
  const labels = {
    miniapp: '小程序',
    music: '音乐',
    contact: '联系人',
    link: '分享链接',
    generic: '卡片消息',
  }
  const title = firstText(['title', 'name', 'nickname', 'nick', 'prompt']) || text(data.prompt) || text(data.desc) || labels[kind]
  const description = firstText(['desc', 'summary', 'description', 'content', 'text', 'sub_title'])
  const lines: string[] = []
  for (const item of records) {
    const line = richText(item.text)
    if (line && line !== title && line !== description && !lines.includes(line) && lines.length < 4) {
      lines.push(line)
    }
  }
  return {
    kind,
    label: labels[kind],
    title,
    description: description === title ? '' : description,
    source: firstText(['tag', 'appname', 'source', 'source_name', 'guild_name']),
    author: firstText(['author', 'singer']),
    cover: firstUrl(['preview', 'image', 'cover', 'pic_url', 'picUrl', 'picture', 'avatar'], true),
    icon: firstUrl(['icon', 'source_icon'], true),
    url: firstUrl(['jump_url', 'jumpUrl', 'qqdocurl', 'url', 'link', 'action_url']) || safeWebUrl(text(data.url)),
    lines,
  }
}

/** Returns display data only. QQ actions and arbitrary remote layout/style fields are never executed. */
export function parseArkCard(raw: string, adapters: readonly ArkCardAdapter[] = []): ArkCard | null {
  if (!raw || raw.length > 256 * 1024) return null
  try {
    const data: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''))
    if (!object(data)) return null
    for (const adapter of [...adapters, officialTemplateAdapter, forumAdapter]) {
      try {
        const result = adapter(data)
        if (result) return result
      } catch { /* use readable fallback */ }
    }
    return genericCard(data)
  } catch {
    return null
  }
}
