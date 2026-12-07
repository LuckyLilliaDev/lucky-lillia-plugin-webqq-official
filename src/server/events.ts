import { randomUUID } from 'node:crypto'
import { internalOf, type Bot, type h, type Session } from '@luckylillia-dev/plugin-sdk'
import {
  buildChannelId,
  conversationKey,
  detectScope,
  extractPeerId,
  type GroupBotState,
  type OfficialConversation,
  type OfficialMessage,
  type OfficialMessageReaction,
  type OfficialNotification,
  qqOfficialAvatarUrl,
} from '../shared/types.js'
import { listOfficialBotInfos, type OfficialRuntime } from './bots.js'
import { elementsPreview, normalizeIncomingElements, type RawTencentMessage } from './normalize.js'

const RAW_MESSAGE_INTERNAL_TYPES = new Set([
  'qq/group-at-message-create',
  'qq/group-message-create',
  'qq/c2c-message-create',
  'qq/at-message-create',
  'qq/message-create',
  'qq/direct-message-create',
])

const groupEnrichInFlight = new Set<string>()

function referrerOf(referrer: unknown): { msgId?: string; eventId?: string } {
  if (!referrer || typeof referrer !== 'object') return {}
  const rec = referrer as Record<string, unknown>
  return {
    msgId: typeof rec.msg_id === 'string' ? rec.msg_id : undefined,
    eventId: typeof rec.event_id === 'string' ? rec.event_id : undefined,
  }
}

export async function refreshGroupMetadata(
  runtime: OfficialRuntime,
  bot: Bot,
  groupOpenid: string,
): Promise<{ name?: string; memberCount?: number; botState?: GroupBotState } | undefined> {
  const qq = internalOf(bot, 'qq')
  if (!qq?.group) return undefined
  const out: { name?: string; memberCount?: number; botState?: GroupBotState } = {}
  const [infoRes, stateRes] = await Promise.allSettled([
    qq.group.getGroupInfo(groupOpenid),
    qq.group.getBotGroupState(groupOpenid),
  ])
  if (infoRes.status === 'fulfilled' && infoRes.value && typeof infoRes.value === 'object') {
    const info = infoRes.value as { group_name?: string; group_member_num?: number }
    if (info.group_name) out.name = info.group_name
    if (typeof info.group_member_num === 'number') out.memberCount = info.group_member_num
  }
  if (stateRes.status === 'fulfilled' && stateRes.value && typeof stateRes.value === 'object') {
    const st = stateRes.value as {
      allow_proactive_msg?: boolean
      recv_msg_setting?: string
      member_role?: string
      joined_at?: string
    }
    out.botState = {
      allowProactiveMsg: typeof st.allow_proactive_msg === 'boolean' ? st.allow_proactive_msg : undefined,
      recvMsgSetting: st.recv_msg_setting,
      memberRole: st.member_role,
      joinedAt: st.joined_at,
      memberCount: out.memberCount,
      updatedAt: Date.now(),
    }
  }
  return out
}

function scheduleGroupEnrich(runtime: OfficialRuntime, bot: Bot, channelId: string): void {
  const key = conversationKey(bot.sid, channelId)
  if (groupEnrichInFlight.has(key)) return
  groupEnrichInFlight.add(key)
  void refreshGroupMetadata(runtime, bot, channelId)
    .then(async (meta) => {
      if (!meta || (!meta.name && meta.memberCount === undefined && !meta.botState)) return
      const updated = await runtime.store.patchConversation(bot.sid, channelId, {
        ...(meta.name ? { name: meta.name } : {}),
        ...(meta.memberCount !== undefined ? { memberCount: meta.memberCount } : {}),
        ...(meta.botState ? { botState: meta.botState } : {}),
      })
      if (updated) {
        updated.passiveWindow = runtime.passive.getState(bot.sid, channelId, updated.scope)
        runtime.sse.broadcast({ type: 'conversation-updated', data: { conversation: updated } })
      }
    })
    .catch(() => {})
    .finally(() => {
      groupEnrichInFlight.delete(key)
    })
}

async function resolveSenderMeta(
  runtime: OfficialRuntime,
  bot: Bot,
  scope: ReturnType<typeof detectScope>,
  senderId: string,
  eventUser?: { name?: string; nick?: string; avatar?: string },
  memberNick?: string,
): Promise<{ name: string; avatar: string }> {
  const alias = senderId ? await runtime.store.getAlias(bot.sid, senderId) : undefined
  const name = alias || memberNick || eventUser?.name || eventUser?.nick || senderId || '未知用户'
  const avatar = eventUser?.avatar
    || ((scope === 'group' || scope === 'c2c') && senderId ? qqOfficialAvatarUrl(bot.selfId, senderId, 100) : '')
  return { name, avatar }
}

async function emitNotification(runtime: OfficialRuntime, notif: OfficialNotification): Promise<void> {
  await runtime.store.saveNotification(notif)
  const unreadCount = await runtime.store.countUnreadNotifications(notif.botSid)
  runtime.sse.broadcast({
    type: 'notification',
    data: { notification: notif, unreadCount },
  })
}

async function handleInternalEvent(runtime: OfficialRuntime, session: Session): Promise<void> {
  const internalType = session.event._type
  const raw = session.event._data as Record<string, unknown> | undefined
  if (!internalType || !raw || typeof raw !== 'object') return

  if (RAW_MESSAGE_INTERNAL_TYPES.has(internalType)) {
    const rawMsg = raw as unknown as RawTencentMessage
    if (typeof rawMsg.id === 'string' && rawMsg.id) {
      runtime.rawCache.set(session.bot.sid, rawMsg.id, rawMsg)
    }
    return
  }

  if (internalType === 'qq/c2c-msg-receive' || internalType === 'qq/c2c-msg-reject') {
    const openid = typeof raw.openid === 'string' ? raw.openid : ''
    if (!openid) return
    const channelId = buildChannelId('c2c', openid)
    const timestamp = typeof raw.timestamp === 'number' ? raw.timestamp * 1000 : session.timestamp || Date.now()
    const allowed = internalType === 'qq/c2c-msg-receive'
    const existing = await runtime.store.getConversation(session.bot.sid, channelId)
    const alias = await runtime.store.getAlias(session.bot.sid, openid)
    const conv: OfficialConversation = existing ?? {
      key: conversationKey(session.bot.sid, channelId),
      botSid: session.bot.sid,
      channelId,
      scope: 'c2c',
      peerId: openid,
      name: alias || `用户 ${openid.slice(0, 8)}`,
      remark: alias || '',
      avatar: qqOfficialAvatarUrl(session.bot.selfId, openid, 100),
      pinned: false,
      unreadCount: 0,
      lastMsgTime: timestamp,
      lastMsgPreview: allowed ? '[系统] 用户已开启主动消息接收' : '[系统] 用户已关闭主动消息接收',
      source: 'event',
    }
    conv.hidden = false
    conv.botState = { ...conv.botState, allowProactiveMsg: allowed, updatedAt: Date.now() }
    const saved = await runtime.store.upsertConversation(conv)
    saved.passiveWindow = runtime.passive.getState(session.bot.sid, channelId, 'c2c')
    runtime.sse.broadcast({ type: 'conversation-updated', data: { conversation: saved } })

    await emitNotification(runtime, {
      id: `notif-${randomUUID()}`,
      botSid: session.bot.sid,
      eventType: internalType,
      title: allowed ? '用户允许主动私聊' : '用户拒绝主动私聊',
      description: `${saved.remark || saved.name} (${openid}) ${allowed ? '开启了' : '关闭了'}机器人主动私聊消息`,
      channelId,
      peerId: openid,
      userId: openid,
      userName: saved.remark || saved.name,
      timestamp,
      read: false,
      rawJson: JSON.stringify(raw),
    })
  }
}

async function handleMessageCreated(runtime: OfficialRuntime, session: Session): Promise<void> {
  const channelId = session.channelId
  if (!channelId) return
  const bot = session.bot
  const scope = detectScope(channelId)
  const peerId = extractPeerId(channelId)
  const msgId = session.messageId || `msg-${randomUUID()}`
  const isSelf = session.userId === bot.selfId
  const timestamp = session.event.message?.created_at || session.timestamp || Date.now()

  const rawData = runtime.rawCache.take(bot.sid, msgId)
  const elements = normalizeIncomingElements(session.elements, rawData, { uploadDir: runtime.uploadDir })
  const preview = elementsPreview(elements) || session.content || '[消息]'

  const senderId = session.userId || rawData?.author?.member_openid || rawData?.author?.user_openid || rawData?.author?.id || ''
  const roleTokens = [
    ...(session.event.member?.roles ?? []).flatMap(r => [r.id, r.name].filter(Boolean) as string[]),
    ...(rawData?.author?.member_role ? [rawData.author.member_role] : []),
  ].map(r => r.toLowerCase())
  const senderRole = roleTokens.includes('owner') || roleTokens.includes('4')
    ? 'owner'
    : roleTokens.includes('admin') || roleTokens.includes('2')
      ? 'admin'
      : roleTokens.length > 0
        ? (rawData?.author?.member_role || 'member')
        : undefined
  const { name: senderName, avatar: senderAvatar } = isSelf
    ? {
      name: (bot.user as { name?: string } | undefined)?.name || `QQ官方机器人 (${bot.selfId})`,
      avatar: (bot.user as { avatar?: string } | undefined)?.avatar || '',
    }
    : await resolveSenderMeta(runtime, bot, scope, senderId, session.event.user, session.event.member?.nick)

  const quoteEl = elements.find(e => e.type === 'quote')
  const message: OfficialMessage = {
    id: `${bot.sid}::${channelId}::${msgId}`,
    msgId,
    botSid: bot.sid,
    channelId,
    scope,
    senderId: isSelf ? bot.selfId : senderId,
    senderName,
    senderAvatar,
    senderRole,
    isSelf,
    timestamp,
    content: preview,
    elements,
    quoteMsgId: quoteEl?.type === 'quote' ? quoteEl.msgId : undefined,
    recalled: false,
    rawJson: rawData ? JSON.stringify(rawData) : undefined,
  }

  const maxHistory = runtime.getSettings().maxHistoryPerChat || 500
  await runtime.store.saveMessage(message, maxHistory)

  // Upsert conversation
  const existing = await runtime.store.getConversation(bot.sid, channelId)
  const defaultName = scope === 'c2c'
    ? senderName
    : scope === 'group'
      ? (session.event.guild?.name || `群聊 ${peerId.slice(0, 8)}`)
      : (session.event.channel?.name || `频道 ${peerId.slice(0, 8)}`)
  const defaultAvatar = scope === 'c2c'
    ? (senderAvatar || qqOfficialAvatarUrl(bot.selfId, peerId, 100))
    : (session.event.guild?.avatar || '')

  const conv: OfficialConversation = {
    ...(existing ?? {
      key: conversationKey(bot.sid, channelId),
      botSid: bot.sid,
      channelId,
      scope,
      peerId,
      guildId: session.guildId,
      guildName: session.event.guild?.name,
      guildIcon: session.event.guild?.avatar,
      name: defaultName,
      remark: '',
      avatar: defaultAvatar,
      pinned: false,
      unreadCount: 0,
      lastMsgTime: timestamp,
      lastMsgPreview: preview,
      source: 'event' as const,
    }),
    hidden: false,
    lastMsgTime: Math.max(existing?.lastMsgTime ?? 0, timestamp),
    lastMsgPreview: isSelf ? preview : (scope === 'group' || scope === 'guild_channel' ? `${senderName}: ${preview}` : preview),
    lastMsgId: msgId,
    unreadCount: isSelf ? (existing?.unreadCount ?? 0) : (existing?.unreadCount ?? 0) + 1,
    ...(scope === 'c2c' && !existing?.name && senderName ? { name: senderName } : {}),
    ...(scope === 'c2c' && !existing?.avatar && senderAvatar ? { avatar: senderAvatar } : {}),
    ...(session.guildId && !existing?.guildId ? { guildId: session.guildId } : {}),
  }

  const savedConv = await runtime.store.upsertConversation(conv)

  // Update passive reply tracker on inbound non-self messages
  let passiveWindow = runtime.passive.getState(bot.sid, channelId, scope)
  if (!isSelf) {
    const ref = referrerOf(session.event.referrer)
    passiveWindow = runtime.passive.recordInbound(bot.sid, channelId, scope, {
      msgId: ref.msgId || msgId,
      eventId: ref.eventId,
      receivedAt: timestamp,
      preview,
      senderName,
    })
  }
  savedConv.passiveWindow = passiveWindow

  runtime.sse.broadcast({
    type: 'message',
    data: {
      message,
      conversation: savedConv,
      passiveWindow,
    },
  })

  // Lazily fetch real group name & bot_state when first discovered or stale (>10m)
  if (scope === 'group') {
    const stateAge = Date.now() - (savedConv.botState?.updatedAt ?? 0)
    if (!existing || !savedConv.botState || stateAge > 10 * 60_000) {
      scheduleGroupEnrich(runtime, bot, channelId)
    }
  }
}

async function handleMessageDeleted(runtime: OfficialRuntime, session: Session): Promise<void> {
  const channelId = session.channelId
  const msgId = session.messageId
  if (!channelId || !msgId) return
  await runtime.store.markRecalled(session.bot.sid, channelId, msgId)
  runtime.sse.broadcast({
    type: 'message-recalled',
    data: { botSid: session.bot.sid, channelId, msgId },
  })
}

async function handleReaction(runtime: OfficialRuntime, session: Session, added: boolean): Promise<void> {
  const channelId = session.channelId
  const msgId = session.messageId
  const rawEmoji = session.event.message?.content || ''
  if (!channelId || !msgId || !rawEmoji.includes(':')) return
  const [typeStr, emojiId] = rawEmoji.split(':')
  const emojiType = Number(typeStr)
  if (!Number.isFinite(emojiType) || !emojiId) return

  const existing = await runtime.store.getMessageByMsgId(session.bot.sid, channelId, msgId)
  if (!existing) return
  const reactions: OfficialMessageReaction[] = (existing.reactions ?? []).map(r => ({ ...r }))
  const isSelf = session.userId === session.bot.selfId
  const idx = reactions.findIndex(r => r.emojiType === emojiType && r.emojiId === emojiId)
  if (added) {
    if (idx >= 0) {
      reactions[idx].count += 1
      if (isSelf) reactions[idx].me = true
    } else {
      reactions.push({ emojiType, emojiId, count: 1, ...(isSelf ? { me: true } : {}) })
    }
  } else if (idx >= 0) {
    reactions[idx].count = Math.max(0, reactions[idx].count - 1)
    if (isSelf) reactions[idx].me = false
    if (reactions[idx].count === 0) reactions.splice(idx, 1)
  }
  await runtime.store.updateReactions(session.bot.sid, channelId, msgId, reactions)
  runtime.sse.broadcast({
    type: 'message-reaction',
    data: { botSid: session.bot.sid, channelId, msgId, reactions },
  })
}

async function handleLifecycleEvent(runtime: OfficialRuntime, session: Session): Promise<void> {
  const bot = session.bot
  const type = session.type
  const channelId = session.channelId
  const guildId = session.guildId
  const userId = session.userId || session.event.operator?.id
  const userName = session.event.user?.name || session.event.operator?.name
  const timestamp = session.timestamp || Date.now()
  const ref = referrerOf(session.event.referrer)

  let title = ''
  let description = ''
  let discoverChannelId = channelId

  switch (type) {
    case 'guild-added': {
      const isGuild = guildId?.startsWith('qqguild:')
      title = isGuild ? '机器人加入频道' : '机器人加入群聊'
      const targetName = session.event.guild?.name || extractPeerId(guildId || channelId || '')
      description = `已加入 ${targetName}${session.event.operator?.id ? `（操作者 ${session.event.operator.id}）` : ''}`
      if (!isGuild && discoverChannelId) {
        const existing = await runtime.store.getConversation(bot.sid, discoverChannelId)
        const conv: OfficialConversation = existing ?? {
          key: conversationKey(bot.sid, discoverChannelId),
          botSid: bot.sid,
          channelId: discoverChannelId,
          scope: 'group',
          peerId: extractPeerId(discoverChannelId),
          guildId: discoverChannelId,
          name: session.event.guild?.name || `群聊 ${extractPeerId(discoverChannelId).slice(0, 8)}`,
          remark: '',
          avatar: '',
          pinned: false,
          unreadCount: 0,
          lastMsgTime: timestamp,
          lastMsgPreview: '[系统] 机器人已加入群聊',
          source: 'event',
        }
        conv.hidden = false
        const saved = await runtime.store.upsertConversation(conv)
        if (ref.eventId) {
          saved.passiveWindow = runtime.passive.recordInbound(bot.sid, discoverChannelId, 'group', {
            eventId: ref.eventId,
            receivedAt: timestamp,
            preview: '入群事件',
            senderName: '系统',
          })
        } else {
          saved.passiveWindow = runtime.passive.getState(bot.sid, discoverChannelId, 'group')
        }
        runtime.sse.broadcast({ type: 'conversation-updated', data: { conversation: saved } })
        scheduleGroupEnrich(runtime, bot, discoverChannelId)
      }
      break
    }
    case 'guild-removed':
    case 'guild-deleted': {
      const isGuild = guildId?.startsWith('qqguild:')
      title = isGuild ? '机器人离开频道' : '机器人移出群聊'
      description = `已离开 ${session.event.guild?.name || extractPeerId(guildId || channelId || '')}`
      break
    }
    case 'group-msg-receive':
    case 'group-msg-reject': {
      const allowed = type === 'group-msg-receive'
      title = allowed ? '群聊开启主动推送' : '群聊关闭主动推送'
      description = `群 ${extractPeerId(channelId || guildId || '')} ${allowed ? '允许' : '关闭'}了机器人主动发言`
      if (discoverChannelId) {
        const existing = await runtime.store.getConversation(bot.sid, discoverChannelId)
        if (existing) {
          const updated = await runtime.store.patchConversation(bot.sid, discoverChannelId, {
            botState: { ...existing.botState, allowProactiveMsg: allowed, updatedAt: Date.now() },
          })
          if (updated) {
            if (allowed && ref.eventId) {
              updated.passiveWindow = runtime.passive.recordInbound(bot.sid, discoverChannelId, 'group', {
                eventId: ref.eventId,
                receivedAt: timestamp,
                preview: '开启主动推送事件',
                senderName: '系统',
              })
            } else {
              updated.passiveWindow = runtime.passive.getState(bot.sid, discoverChannelId, 'group')
            }
            runtime.sse.broadcast({ type: 'conversation-updated', data: { conversation: updated } })
          }
        }
      }
      break
    }
    case 'friend-added': {
      title = '新增好友'
      const peer = userId || extractPeerId(channelId || '')
      discoverChannelId = channelId || (peer ? buildChannelId('c2c', peer) : undefined)
      description = `${userName || peer} 添加了机器人为好友`
      if (discoverChannelId && peer) {
        const existing = await runtime.store.getConversation(bot.sid, discoverChannelId)
        const alias = await runtime.store.getAlias(bot.sid, peer)
        const conv: OfficialConversation = existing ?? {
          key: conversationKey(bot.sid, discoverChannelId),
          botSid: bot.sid,
          channelId: discoverChannelId,
          scope: 'c2c',
          peerId: peer,
          name: alias || userName || `用户 ${peer.slice(0, 8)}`,
          remark: alias || '',
          avatar: session.event.user?.avatar || qqOfficialAvatarUrl(bot.selfId, peer, 100),
          pinned: false,
          unreadCount: 0,
          lastMsgTime: timestamp,
          lastMsgPreview: '[系统] 已成为好友',
          source: 'event',
        }
        conv.hidden = false
        const saved = await runtime.store.upsertConversation(conv)
        if (ref.eventId) {
          saved.passiveWindow = runtime.passive.recordInbound(bot.sid, discoverChannelId, 'c2c', {
            eventId: ref.eventId,
            receivedAt: timestamp,
            preview: '加好友事件',
            senderName: conv.name,
          })
        } else {
          saved.passiveWindow = runtime.passive.getState(bot.sid, discoverChannelId, 'c2c')
        }
        runtime.sse.broadcast({ type: 'conversation-updated', data: { conversation: saved } })
      }
      break
    }
    case 'friend-deleted': {
      title = '好友移除'
      const peer = userId || extractPeerId(channelId || '')
      description = `${userName || peer} 删除了机器人好友`
      break
    }
    case 'guild-member-added': {
      title = '新成员加入'
      description = `${userName || userId || '成员'} 加入 ${extractPeerId(guildId || channelId || '')}`
      break
    }
    case 'guild-member-removed': {
      title = '成员退出/移出'
      description = `${userName || userId || '成员'} 离开 ${extractPeerId(guildId || channelId || '')}`
      break
    }
    case 'guild-member-request': {
      title = '入群申请'
      description = `${userName || userId || '用户'} 申请加入 ${extractPeerId(guildId || channelId || '')}${session.content ? `：${session.content}` : ''}`
      break
    }
    case 'channel-added':
    case 'channel-updated':
    case 'channel-deleted': {
      title = type === 'channel-added' ? '新增子频道' : type === 'channel-updated' ? '子频道更新' : '子频道删除'
      description = `${session.event.channel?.name || extractPeerId(channelId || '')} (${extractPeerId(guildId || '')})`
      break
    }
    case 'interaction/button': {
      title = '按钮交互回调'
      const btnId = session.event.button?.id || ''
      const btnData = session.event.button?.data || ''
      description = `${userName || userId || '用户'} 点击按钮 ${btnId || btnData}`
      if (discoverChannelId && ref.eventId) {
        const scope = detectScope(discoverChannelId)
        const passiveWindow = runtime.passive.recordInbound(bot.sid, discoverChannelId, scope, {
          eventId: ref.eventId,
          receivedAt: timestamp,
          preview: `按钮回调 ${btnId || btnData}`.trim(),
          senderName: userName || userId || '用户',
        })
        runtime.sse.broadcast({
          type: 'passive-updated',
          data: { botSid: bot.sid, channelId: discoverChannelId, passiveWindow },
        })
      }
      break
    }
    default:
      return
  }

  await emitNotification(runtime, {
    id: `notif-${randomUUID()}`,
    botSid: bot.sid,
    eventType: type,
    title,
    description,
    channelId: discoverChannelId,
    peerId: discoverChannelId ? extractPeerId(discoverChannelId) : undefined,
    userId,
    userName,
    timestamp,
    read: false,
    rawJson: JSON.stringify(session.event),
  })
}

async function captureOtherPluginSend(
  runtime: OfficialRuntime,
  bot: Bot,
  channelId: string,
  elements: h[],
): Promise<void> {
  const scope = detectScope(channelId)
  const peerId = extractPeerId(channelId)
  const normalized = normalizeIncomingElements(elements, undefined, { uploadDir: runtime.uploadDir })
  if (normalized.length === 0) return
  const preview = elementsPreview(normalized) || '[插件消息]'
  const timestamp = Date.now()
  const msgId = `plugin-${randomUUID()}`
  const botUser = bot.user as { name?: string; avatar?: string } | undefined

  const passiveBefore = runtime.passive.pickTarget(bot.sid, channelId, scope)
  const passiveWindow = passiveBefore
    ? runtime.passive.recordReply(bot.sid, channelId, scope, passiveBefore.msgId)
    : runtime.passive.getState(bot.sid, channelId, scope)

  const message: OfficialMessage = {
    id: `${bot.sid}::${channelId}::${msgId}`,
    msgId,
    botSid: bot.sid,
    channelId,
    scope,
    senderId: bot.selfId,
    senderName: botUser?.name || `QQ官方机器人 (${bot.selfId})`,
    senderAvatar: botUser?.avatar || '',
    isSelf: true,
    timestamp,
    content: preview,
    elements: normalized,
    recalled: false,
    sendMode: 'other_plugin',
    passiveMsgId: passiveBefore?.msgId,
  }

  await runtime.store.saveMessage(message, runtime.getSettings().maxHistoryPerChat || 500)

  const existing = await runtime.store.getConversation(bot.sid, channelId)
  const conv: OfficialConversation = {
    ...(existing ?? {
      key: conversationKey(bot.sid, channelId),
      botSid: bot.sid,
      channelId,
      scope,
      peerId,
      guildId: scope === 'group' ? channelId : undefined,
      name: scope === 'c2c' ? `用户 ${peerId.slice(0, 8)}` : `${scope === 'group' ? '群聊' : '频道'} ${peerId.slice(0, 8)}`,
      remark: '',
      avatar: scope === 'c2c' ? qqOfficialAvatarUrl(bot.selfId, peerId, 100) : '',
      pinned: false,
      unreadCount: 0,
      lastMsgTime: timestamp,
      lastMsgPreview: preview,
      source: 'event' as const,
    }),
    hidden: false,
    lastMsgTime: Math.max(existing?.lastMsgTime ?? 0, timestamp),
    lastMsgPreview: preview,
    lastMsgId: msgId,
  }
  const savedConv = await runtime.store.upsertConversation(conv)
  savedConv.passiveWindow = passiveWindow

  runtime.sse.broadcast({
    type: 'message',
    data: { message, conversation: savedConv, passiveWindow },
  })
}

export function registerOfficialEvents(runtime: OfficialRuntime): void {
  const { ctx } = runtime
  const logger = ctx.logger('webqq-official')

  ctx.on('bot/session', (session) => {
    if (session.bot.platform !== 'qq') return
    let task: Promise<void> | undefined
    if (session.type === 'internal') {
      task = handleInternalEvent(runtime, session)
    } else if (session.type === 'message-created') {
      task = handleMessageCreated(runtime, session)
    } else if (session.type === 'message-deleted') {
      task = handleMessageDeleted(runtime, session)
    } else if (session.type === 'reaction-added') {
      task = handleReaction(runtime, session, true)
    } else if (session.type === 'reaction-removed') {
      task = handleReaction(runtime, session, false)
    } else {
      task = handleLifecycleEvent(runtime, session)
    }
    task?.catch((e: unknown) => {
      logger.warn('处理官方机器人事件 %s 失败: %s', session.type, (e as Error)?.message ?? String(e))
    })
  })

  ctx.on('bot/before-send', async (bot, channelId, content, next) => {
    const outgoing = await next()
    try {
      if (
        bot.platform === 'qq'
        && outgoing.length > 0
        && runtime.getSettings().captureOtherPluginMessages
        && !runtime.isOwnSend(bot.sid, channelId)
      ) {
        const snapshot = outgoing.slice()
        void captureOtherPluginSend(runtime, bot, channelId, snapshot).catch((e: unknown) => {
          logger.warn('记录其他插件发出消息失败: %s', (e as Error)?.message ?? String(e))
        })
      }
    } catch (e: unknown) {
      logger.warn('处理 bot/before-send 钩子失败: %s', (e as Error)?.message ?? String(e))
    }
    return outgoing
  })

  ctx.on('bot/status', (bot) => {
    if (bot.platform !== 'qq') return
    runtime.sse.broadcast({
      type: 'bots-changed',
      data: { bots: listOfficialBotInfos(ctx) },
    })
  })
}
