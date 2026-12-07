import type { Context } from 'cordis'
import type {} from '@cordisjs/plugin-database'
import {
  conversationKey,
  detectScope,
  extractPeerId,
  type GroupBotState,
  type OfficialConversation,
  type OfficialMember,
  type OfficialMessage,
  type OfficialMessageElement,
  type OfficialMessageReaction,
  type OfficialNotification,
  type OfficialScope,
  qqOfficialAvatarUrl,
} from '../shared/types.js'

export interface ConversationRow {
  key: string
  botSid: string
  channelId: string
  scope: string
  peerId: string
  guildId: string
  guildName: string
  guildIcon: string
  channelSubType: number
  name: string
  remark: string
  avatar: string
  pinned: boolean
  unreadCount: number
  lastMsgTime: number
  lastMsgPreview: string
  lastMsgId: string
  memberCount: number
  botStateJson: string
  hidden: boolean
  source: string
}

export interface MessageRow {
  id: string
  msgId: string
  botSid: string
  channelId: string
  scope: string
  senderId: string
  senderName: string
  senderAvatar: string
  senderRole: string
  isSelf: boolean
  timestamp: number
  content: string
  elementsJson: string
  quoteMsgId: string
  recalled: boolean
  sendMode: string
  passiveMsgId: string
  reactionsJson: string
  rawJson: string
}

export interface NotificationRow {
  id: string
  botSid: string
  eventType: string
  title: string
  description: string
  channelId: string
  peerId: string
  userId: string
  userName: string
  timestamp: number
  read: boolean
  rawJson: string
}

export interface AliasRow {
  key: string
  botSid: string
  userId: string
  remark: string
}

declare module '@cordisjs/plugin-database' {
  interface Tables {
    webqq_official_conversations: ConversationRow
    webqq_official_messages: MessageRow
    webqq_official_notifications: NotificationRow
    webqq_official_aliases: AliasRow
  }
}

export type OfficialTableName =
  | 'webqq_official_conversations'
  | 'webqq_official_messages'
  | 'webqq_official_notifications'
  | 'webqq_official_aliases'

export interface OfficialTableMap {
  webqq_official_conversations: ConversationRow
  webqq_official_messages: MessageRow
  webqq_official_notifications: NotificationRow
  webqq_official_aliases: AliasRow
}

export interface DatabaseLike {
  get<K extends OfficialTableName>(
    table: K,
    query: Record<string, unknown>,
    cursor?: {
      limit?: number
      offset?: number
      sort?: Partial<Record<string, 'asc' | 'desc'>>
    },
  ): Promise<OfficialTableMap[K][]>
  create<K extends OfficialTableName>(table: K, data: OfficialTableMap[K]): Promise<OfficialTableMap[K]>
  upsert<K extends OfficialTableName>(table: K, rows: OfficialTableMap[K][], keys?: string | string[]): Promise<unknown>
  set<K extends OfficialTableName>(table: K, query: Record<string, unknown>, update: Partial<OfficialTableMap[K]>): Promise<unknown>
  remove<K extends OfficialTableName>(table: K, query: Record<string, unknown>): Promise<unknown>
}

export function initOfficialTables(ctx: Context): void {
  ctx.database.extend('webqq_official_conversations', {
    key: 'string(255)',
    botSid: 'string(64)',
    channelId: 'string(160)',
    scope: 'string(32)',
    peerId: 'string(160)',
    guildId: 'string(160)',
    guildName: 'string(255)',
    guildIcon: 'text',
    channelSubType: { type: 'integer', initial: -1 },
    name: 'string(255)',
    remark: 'string(255)',
    avatar: 'text',
    pinned: { type: 'boolean', initial: false },
    unreadCount: { type: 'unsigned', initial: 0 },
    lastMsgTime: { type: 'unsigned', initial: 0 },
    lastMsgPreview: 'text',
    lastMsgId: 'string(160)',
    memberCount: { type: 'integer', initial: -1 },
    botStateJson: 'text',
    hidden: { type: 'boolean', initial: false },
    source: { type: 'string', length: 32, initial: 'event' },
  }, {
    primary: 'key',
    indexes: [
      ['botSid', 'lastMsgTime'],
      ['botSid', 'channelId'],
    ],
  })

  ctx.database.extend('webqq_official_messages', {
    id: 'string(255)',
    msgId: 'string(160)',
    botSid: 'string(64)',
    channelId: 'string(160)',
    scope: 'string(32)',
    senderId: 'string(160)',
    senderName: 'string(255)',
    senderAvatar: 'text',
    senderRole: 'string(64)',
    isSelf: { type: 'boolean', initial: false },
    timestamp: { type: 'unsigned', initial: 0 },
    content: 'text',
    elementsJson: 'text',
    quoteMsgId: 'string(160)',
    recalled: { type: 'boolean', initial: false },
    sendMode: 'string(32)',
    passiveMsgId: 'string(160)',
    reactionsJson: 'text',
    rawJson: 'text',
  }, {
    primary: 'id',
    indexes: [
      ['botSid', 'channelId', 'timestamp'],
      ['botSid', 'channelId', 'msgId'],
    ],
  })

  ctx.database.extend('webqq_official_notifications', {
    id: 'string(128)',
    botSid: 'string(64)',
    eventType: 'string(64)',
    title: 'string(255)',
    description: 'text',
    channelId: 'string(160)',
    peerId: 'string(160)',
    userId: 'string(160)',
    userName: 'string(255)',
    timestamp: { type: 'unsigned', initial: 0 },
    read: { type: 'boolean', initial: false },
    rawJson: 'text',
  }, {
    primary: 'id',
    indexes: [
      ['botSid', 'timestamp'],
    ],
  })

  ctx.database.extend('webqq_official_aliases', {
    key: 'string(255)',
    botSid: 'string(64)',
    userId: 'string(160)',
    remark: 'string(255)',
  }, {
    primary: 'key',
    indexes: [['botSid']],
  })
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function rowToConversation(row: ConversationRow): OfficialConversation {
  const botState = row.botStateJson ? safeJsonParse<GroupBotState | undefined>(row.botStateJson, undefined) : undefined
  const scope = (row.scope || detectScope(row.channelId)) as OfficialScope
  return {
    key: row.key,
    botSid: row.botSid,
    channelId: row.channelId,
    scope,
    peerId: row.peerId || extractPeerId(row.channelId),
    guildId: row.guildId || undefined,
    guildName: row.guildName || undefined,
    guildIcon: row.guildIcon || undefined,
    channelSubType: row.channelSubType >= 0 ? row.channelSubType : undefined,
    name: row.name || row.peerId || row.channelId,
    remark: row.remark || '',
    avatar: row.avatar || '',
    pinned: Boolean(row.pinned),
    unreadCount: Math.max(0, Number(row.unreadCount || 0)),
    lastMsgTime: Number(row.lastMsgTime || 0),
    lastMsgPreview: row.lastMsgPreview || '',
    lastMsgId: row.lastMsgId || undefined,
    memberCount: row.memberCount >= 0 ? row.memberCount : undefined,
    botState,
    hidden: Boolean(row.hidden),
    source: (row.source === 'guild_sync' || row.source === 'manual' ? row.source : 'event'),
  }
}

export function conversationToRow(conv: OfficialConversation): ConversationRow {
  return {
    key: conv.key || conversationKey(conv.botSid, conv.channelId),
    botSid: conv.botSid,
    channelId: conv.channelId,
    scope: conv.scope,
    peerId: conv.peerId,
    guildId: conv.guildId ?? '',
    guildName: conv.guildName ?? '',
    guildIcon: conv.guildIcon ?? '',
    channelSubType: typeof conv.channelSubType === 'number' ? conv.channelSubType : -1,
    name: conv.name ?? '',
    remark: conv.remark ?? '',
    avatar: conv.avatar ?? '',
    pinned: Boolean(conv.pinned),
    unreadCount: Math.max(0, Number(conv.unreadCount || 0)),
    lastMsgTime: Number(conv.lastMsgTime || 0),
    lastMsgPreview: conv.lastMsgPreview ?? '',
    lastMsgId: conv.lastMsgId ?? '',
    memberCount: typeof conv.memberCount === 'number' ? conv.memberCount : -1,
    botStateJson: conv.botState ? JSON.stringify(conv.botState) : '',
    hidden: Boolean(conv.hidden),
    source: conv.source ?? 'event',
  }
}

export function rowToMessage(row: MessageRow): OfficialMessage {
  const elements = safeJsonParse<OfficialMessageElement[]>(row.elementsJson, [])
  const reactions = row.reactionsJson ? safeJsonParse<OfficialMessageReaction[] | undefined>(row.reactionsJson, undefined) : undefined
  const sendMode = row.sendMode === 'passive' || row.sendMode === 'proactive' || row.sendMode === 'other_plugin'
    ? row.sendMode
    : undefined
  return {
    id: row.id,
    msgId: row.msgId,
    botSid: row.botSid,
    channelId: row.channelId,
    scope: (row.scope || detectScope(row.channelId)) as OfficialScope,
    senderId: row.senderId,
    senderName: row.senderName,
    senderAvatar: row.senderAvatar,
    senderRole: row.senderRole || undefined,
    isSelf: Boolean(row.isSelf),
    timestamp: Number(row.timestamp || 0),
    content: row.content || '',
    elements,
    quoteMsgId: row.quoteMsgId || undefined,
    recalled: Boolean(row.recalled),
    sendMode,
    passiveMsgId: row.passiveMsgId || undefined,
    reactions: reactions && reactions.length ? reactions : undefined,
    rawJson: row.rawJson || undefined,
  }
}

export function messageToRow(msg: OfficialMessage): MessageRow {
  return {
    id: msg.id,
    msgId: msg.msgId,
    botSid: msg.botSid,
    channelId: msg.channelId,
    scope: msg.scope,
    senderId: msg.senderId,
    senderName: msg.senderName,
    senderAvatar: msg.senderAvatar,
    senderRole: msg.senderRole ?? '',
    isSelf: Boolean(msg.isSelf),
    timestamp: Number(msg.timestamp || 0),
    content: msg.content ?? '',
    elementsJson: JSON.stringify(msg.elements ?? []),
    quoteMsgId: msg.quoteMsgId ?? '',
    recalled: Boolean(msg.recalled),
    sendMode: msg.sendMode ?? '',
    passiveMsgId: msg.passiveMsgId ?? '',
    reactionsJson: msg.reactions?.length ? JSON.stringify(msg.reactions) : '',
    rawJson: msg.rawJson ?? '',
  }
}

export function rowToNotification(row: NotificationRow): OfficialNotification {
  return {
    id: row.id,
    botSid: row.botSid,
    eventType: row.eventType,
    title: row.title,
    description: row.description,
    channelId: row.channelId || undefined,
    peerId: row.peerId || undefined,
    userId: row.userId || undefined,
    userName: row.userName || undefined,
    timestamp: Number(row.timestamp || 0),
    read: Boolean(row.read),
    rawJson: row.rawJson || undefined,
  }
}

export function notificationToRow(n: OfficialNotification): NotificationRow {
  return {
    id: n.id,
    botSid: n.botSid,
    eventType: n.eventType,
    title: n.title,
    description: n.description,
    channelId: n.channelId ?? '',
    peerId: n.peerId ?? '',
    userId: n.userId ?? '',
    userName: n.userName ?? '',
    timestamp: Number(n.timestamp || 0),
    read: Boolean(n.read),
    rawJson: n.rawJson ?? '',
  }
}

export function aliasKey(botSid: string, userId: string): string {
  return `${botSid}::${userId}`
}

export class OfficialStore {
  constructor(private readonly db: DatabaseLike) {}

  async listConversations(botSid: string, includeHidden = false): Promise<OfficialConversation[]> {
    const rows = await this.db.get(
      'webqq_official_conversations',
      { botSid },
      { sort: { lastMsgTime: 'desc' } },
    )
    const list = rows.map(rowToConversation).filter(item => includeHidden || !item.hidden)
    list.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      return b.lastMsgTime - a.lastMsgTime
    })
    return list
  }

  async getConversation(botSid: string, channelId: string): Promise<OfficialConversation | undefined> {
    const key = conversationKey(botSid, channelId)
    const rows = await this.db.get('webqq_official_conversations', { key }, { limit: 1 })
    return rows[0] ? rowToConversation(rows[0]) : undefined
  }

  async upsertConversation(conv: OfficialConversation): Promise<OfficialConversation> {
    const normalized: OfficialConversation = {
      ...conv,
      key: conv.key || conversationKey(conv.botSid, conv.channelId),
      peerId: conv.peerId || extractPeerId(conv.channelId),
    }
    await this.db.upsert('webqq_official_conversations', [conversationToRow(normalized)], ['key'])
    return normalized
  }

  async patchConversation(
    botSid: string,
    channelId: string,
    patch: Partial<Pick<OfficialConversation, 'remark' | 'pinned' | 'unreadCount' | 'hidden' | 'name' | 'avatar' | 'memberCount' | 'botState' | 'guildId' | 'guildName' | 'guildIcon'>>,
  ): Promise<OfficialConversation | undefined> {
    const existing = await this.getConversation(botSid, channelId)
    if (!existing) return undefined
    const updated: OfficialConversation = {
      ...existing,
      ...(patch.remark !== undefined ? { remark: patch.remark } : {}),
      ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
      ...(patch.unreadCount !== undefined ? { unreadCount: Math.max(0, patch.unreadCount) } : {}),
      ...(patch.hidden !== undefined ? { hidden: patch.hidden } : {}),
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.avatar !== undefined ? { avatar: patch.avatar } : {}),
      ...(patch.memberCount !== undefined ? { memberCount: patch.memberCount } : {}),
      ...(patch.botState !== undefined ? { botState: patch.botState } : {}),
      ...(patch.guildId !== undefined ? { guildId: patch.guildId } : {}),
      ...(patch.guildName !== undefined ? { guildName: patch.guildName } : {}),
      ...(patch.guildIcon !== undefined ? { guildIcon: patch.guildIcon } : {}),
    }
    await this.upsertConversation(updated)
    return updated
  }

  async deleteConversation(botSid: string, channelId: string): Promise<boolean> {
    const existing = await this.getConversation(botSid, channelId)
    if (!existing) return false
    await this.db.remove('webqq_official_conversations', { key: existing.key })
    await this.db.remove('webqq_official_messages', { botSid, channelId })
    return true
  }

  async listMessages(
    botSid: string,
    channelId: string,
    options: { beforeTs?: number; limit?: number } = {},
  ): Promise<{ messages: OfficialMessage[]; hasMore: boolean }> {
    const limit = Math.max(1, Math.min(200, options.limit ?? 50))
    const query: Record<string, unknown> = { botSid, channelId }
    if (typeof options.beforeTs === 'number' && Number.isFinite(options.beforeTs) && options.beforeTs > 0) {
      query.timestamp = { $lt: options.beforeTs }
    }
    const rows = await this.db.get('webqq_official_messages', query, {
      sort: { timestamp: 'desc' },
      limit: limit + 1,
    })
    const hasMore = rows.length > limit
    const slice = hasMore ? rows.slice(0, limit) : rows
    // Return oldest -> newest for chat display
    const messages = slice.map(rowToMessage).reverse()
    return { messages, hasMore }
  }

  async getMessageByMsgId(botSid: string, channelId: string, msgId: string): Promise<OfficialMessage | undefined> {
    const rows = await this.db.get('webqq_official_messages', { botSid, channelId, msgId }, { limit: 1 })
    return rows[0] ? rowToMessage(rows[0]) : undefined
  }

  async saveMessage(msg: OfficialMessage, maxHistoryPerChat = 500): Promise<OfficialMessage> {
    await this.db.upsert('webqq_official_messages', [messageToRow(msg)], ['id'])
    if (maxHistoryPerChat > 0) {
      const overflow = await this.db.get(
        'webqq_official_messages',
        { botSid: msg.botSid, channelId: msg.channelId },
        { sort: { timestamp: 'desc' }, offset: maxHistoryPerChat, limit: 200 },
      )
      if (overflow.length > 0) {
        const ids = overflow.map(item => item.id)
        await this.db.remove('webqq_official_messages', { id: { $in: ids } })
      }
    }
    return msg
  }

  async markRecalled(botSid: string, channelId: string, msgId: string): Promise<boolean> {
    const existing = await this.getMessageByMsgId(botSid, channelId, msgId)
    if (!existing) return false
    await this.db.set('webqq_official_messages', { id: existing.id }, { recalled: true })
    return true
  }

  async updateReactions(
    botSid: string,
    channelId: string,
    msgId: string,
    reactions: OfficialMessageReaction[],
  ): Promise<OfficialMessage | undefined> {
    const existing = await this.getMessageByMsgId(botSid, channelId, msgId)
    if (!existing) return undefined
    await this.db.set(
      'webqq_official_messages',
      { id: existing.id },
      { reactionsJson: reactions.length ? JSON.stringify(reactions) : '' },
    )
    return { ...existing, reactions }
  }

  async clearMessages(botSid: string, channelId: string): Promise<void> {
    await this.db.remove('webqq_official_messages', { botSid, channelId })
  }

  async getObservedMembers(botSid: string, channelId: string, appId: string): Promise<OfficialMember[]> {
    const rows = await this.db.get(
      'webqq_official_messages',
      { botSid, channelId },
      { sort: { timestamp: 'desc' }, limit: 500 },
    )
    const aliases = await this.listAliases(botSid)
    const seen = new Map<string, OfficialMember>()
    const scope = detectScope(channelId)
    for (const row of rows) {
      if (row.isSelf || !row.senderId || seen.has(row.senderId)) continue
      const remark = aliases.get(row.senderId)
      const avatar = row.senderAvatar || (scope === 'group' || scope === 'c2c' ? qqOfficialAvatarUrl(appId, row.senderId, 100) : '')
      seen.set(row.senderId, {
        userId: row.senderId,
        name: row.senderName || row.senderId,
        remark: remark || undefined,
        avatar,
        role: row.senderRole || undefined,
        source: 'observed',
      })
    }
    return [...seen.values()]
  }

  async listNotifications(botSid: string, limit = 100): Promise<{ notifications: OfficialNotification[]; unreadCount: number }> {
    const clamped = Math.max(1, Math.min(500, limit))
    const rows = await this.db.get('webqq_official_notifications', { botSid }, {
      sort: { timestamp: 'desc' },
      limit: clamped,
    })
    const unreadRows = await this.db.get('webqq_official_notifications', { botSid, read: false })
    return {
      notifications: rows.map(rowToNotification),
      unreadCount: unreadRows.length,
    }
  }

  async countUnreadNotifications(botSid: string): Promise<number> {
    const rows = await this.db.get('webqq_official_notifications', { botSid, read: false })
    return rows.length
  }

  async saveNotification(notif: OfficialNotification, maxNotifications = 500): Promise<OfficialNotification> {
    await this.db.upsert('webqq_official_notifications', [notificationToRow(notif)], ['id'])
    if (maxNotifications > 0) {
      const overflow = await this.db.get(
        'webqq_official_notifications',
        { botSid: notif.botSid },
        { sort: { timestamp: 'desc' }, offset: maxNotifications, limit: 100 },
      )
      if (overflow.length > 0) {
        await this.db.remove('webqq_official_notifications', { id: { $in: overflow.map(r => r.id) } })
      }
    }
    return notif
  }

  async markNotificationsRead(botSid: string, id?: string): Promise<void> {
    if (id) {
      await this.db.set('webqq_official_notifications', { botSid, id }, { read: true })
    } else {
      await this.db.set('webqq_official_notifications', { botSid, read: false }, { read: true })
    }
  }

  async clearNotifications(botSid: string): Promise<void> {
    await this.db.remove('webqq_official_notifications', { botSid })
  }

  async getAlias(botSid: string, userId: string): Promise<string | undefined> {
    const rows = await this.db.get('webqq_official_aliases', { key: aliasKey(botSid, userId) }, { limit: 1 })
    return rows[0]?.remark || undefined
  }

  async listAliases(botSid: string): Promise<Map<string, string>> {
    const rows = await this.db.get('webqq_official_aliases', { botSid })
    const map = new Map<string, string>()
    for (const row of rows) {
      if (row.remark) map.set(row.userId, row.remark)
    }
    return map
  }

  async setAlias(botSid: string, userId: string, remark: string): Promise<string> {
    const trimmed = remark.trim()
    const key = aliasKey(botSid, userId)
    if (!trimmed) {
      await this.db.remove('webqq_official_aliases', { key })
      return ''
    }
    await this.db.upsert('webqq_official_aliases', [{ key, botSid, userId, remark: trimmed }], ['key'])
    return trimmed
  }
}
