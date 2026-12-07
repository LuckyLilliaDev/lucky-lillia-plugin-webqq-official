import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { Channel } from '@satorijs/protocol'
import { internalOf, type Bot } from '@luckylillia-dev/plugin-sdk'
import {
  buildChannelId,
  conversationKey,
  detectScope,
  extractPeerId,
  type ChatInfoResponse,
  type ChatMembersResponse,
  type ChatsListResponse,
  type CreateChatRequest,
  type GroupBotState,
  type KickMemberRequest,
  type KickMemberResponse,
  type MuteMemberRequest,
  type MuteMemberResponse,
  type OfficialConversation,
  type OfficialGuildSummary,
  type OfficialMember,
  type OfficialMessage,
  type PatchChatRequest,
  type UpdateContactAliasRequest,
  qqOfficialAvatarUrl,
} from '../../shared/types.js'
import { getOfficialBot, type OfficialRuntime } from '../bots.js'
import { refreshGroupMetadata } from '../events.js'

const MAX_MUTE_SECONDS = 30 * 86400

function normalizeGuildRole(roles?: ReadonlyArray<string | { id?: string; name?: string }>): 'owner' | 'admin' | 'member' {
  if (!Array.isArray(roles)) return 'member'
  const tokens = new Set<string>()
  for (const r of roles) {
    if (typeof r === 'string') {
      tokens.add(r.toLowerCase())
    } else if (r && typeof r === 'object') {
      if (r.id) tokens.add(String(r.id).toLowerCase())
      if (r.name) tokens.add(String(r.name).toLowerCase())
    }
  }
  if (tokens.has('4') || tokens.has('owner')) return 'owner'
  if (tokens.has('2') || tokens.has('admin')) return 'admin'
  return 'member'
}

function formatMuteDuration(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60
  const parts: string[] = []
  if (days > 0) parts.push(`${days} 天`)
  if (hours > 0) parts.push(`${hours} 小时`)
  if (mins > 0) parts.push(`${mins} 分钟`)
  if (secs > 0 || parts.length === 0) parts.push(`${secs} 秒`)
  return parts.join(' ')
}

async function resolveGuildChannelInfo(
  bot: Bot,
  channelId: string,
  existingGuildId?: string,
): Promise<{ guildId?: string; name?: string }> {
  let guildId = existingGuildId
  let name: string | undefined
  const qq = internalOf(bot, 'qq')

  // Raw Tencent GET /channels/{channel.id} returns `guild_id` (whereas bot.getChannel strips it in decodeChannel)
  if (!guildId && qq?.guild?.getChannel) {
    try {
      const rawCh = await qq.guild.getChannel(extractPeerId(channelId))
      if (rawCh && typeof rawCh === 'object') {
        const rec = rawCh as { guild_id?: string; name?: string }
        if (typeof rec.guild_id === 'string' && rec.guild_id) {
          guildId = rec.guild_id.startsWith('qqguild:') ? rec.guild_id : `qqguild:${rec.guild_id}`
        }
        if (typeof rec.name === 'string' && rec.name) name = rec.name
      }
    } catch {}
  }

  if ((!name || !guildId) && bot.getChannel) {
    try {
      const ch = await bot.getChannel(channelId)
      if (!name && ch?.name) name = String(ch.name)
      if (!guildId && typeof ch?.guild_id === 'string' && ch.guild_id) {
        guildId = ch.guild_id.startsWith('qqguild:') ? ch.guild_id : `qqguild:${ch.guild_id}`
      }
    } catch {}
  }

  return { guildId, name }
}

async function fetchGuildBotRole(
  bot: Bot,
  rawGuildId: string,
): Promise<{ role: 'owner' | 'admin' | 'member'; botGuildUserId?: string } | undefined> {
  const qq = internalOf(bot, 'qq')
  if (!qq?.guild?.getMe || !qq?.guild?.getGuildMember) return undefined
  const me = await qq.guild.getMe()
  const meId = me && typeof me === 'object' ? String((me as { id?: unknown }).id ?? '') : ''
  if (!meId) return undefined
  const member = await qq.guild.getGuildMember(rawGuildId, meId)
  const roles = member && typeof member === 'object' ? (member as { roles?: string[] }).roles : undefined
  return {
    role: normalizeGuildRole(roles),
    botGuildUserId: meId,
  }
}

type ModerationAction = 'mute' | 'kick'

type ModerationCheckResult =
  | { ok: false; status: 400 | 403 | 404; message: string }
  | {
    ok: true
    bot: Bot
    scope: 'group' | 'guild_channel'
    peerId: string
    targetGuildId: string
    targetUserId: string
    targetDisplayName: string
  }

async function resolveModerationTarget(
  runtime: OfficialRuntime,
  params: { botSid: string; channelId: string; userId: string; action: ModerationAction },
): Promise<ModerationCheckResult> {
  const { botSid, channelId, userId, action } = params
  const actionVerb = action === 'mute' ? '禁言' : '移出'
  const scope = detectScope(channelId)
  if (scope !== 'group' && scope !== 'guild_channel') {
    return { ok: false, status: 400, message: `仅群聊和频道支持${actionVerb}成员` }
  }

  const bot = getOfficialBot(runtime.ctx, botSid)
  if (!bot) return { ok: false, status: 404, message: `官方机器人 ${botSid} 未在线或未启用` }
  if (action === 'mute' && !bot.muteGuildMember) {
    return { ok: false, status: 400, message: '当前机器人不支持禁言成员' }
  }
  if (action === 'kick' && !bot.kickGuildMember) {
    return { ok: false, status: 400, message: '当前机器人不支持移出成员' }
  }
  if (userId === bot.selfId) {
    return { ok: false, status: 400, message: `不能${actionVerb}机器人自身` }
  }

  const conv = await runtime.store.getConversation(botSid, channelId)
  const peerId = extractPeerId(channelId)
  const qq = internalOf(bot, 'qq')
  let targetDisplayName = (await runtime.store.getAlias(botSid, userId)) || ''

  if (scope === 'group') {
    let botRole: string | undefined
    let botMemberOpenid: string | undefined
    if (qq?.group?.getBotGroupState) {
      try {
        const st = await qq.group.getBotGroupState(peerId)
        if (st && typeof st === 'object') {
          const rec = st as {
            member_openid?: string
            joined_at?: string
            allow_proactive_msg?: boolean
            recv_msg_setting?: string
            member_role?: string
          }
          botRole = rec.member_role
          botMemberOpenid = rec.member_openid
          if (conv) {
            await runtime.store.patchConversation(botSid, channelId, {
              botState: {
                ...conv.botState,
                allowProactiveMsg: typeof rec.allow_proactive_msg === 'boolean' ? rec.allow_proactive_msg : conv.botState?.allowProactiveMsg,
                recvMsgSetting: rec.recv_msg_setting ?? conv.botState?.recvMsgSetting,
                memberRole: rec.member_role ?? conv.botState?.memberRole,
                joinedAt: rec.joined_at ?? conv.botState?.joinedAt,
                updatedAt: Date.now(),
              },
            })
          }
        }
      } catch {
        botRole = conv?.botState?.memberRole
      }
    } else {
      botRole = conv?.botState?.memberRole
    }

    if (botMemberOpenid && userId === botMemberOpenid) {
      return { ok: false, status: 400, message: `不能${actionVerb}机器人自身` }
    }
    if (botRole !== 'owner' && botRole !== 'admin') {
      return { ok: false, status: 403, message: `机器人在该群不是管理员或群主，无法执行${actionVerb}` }
    }

    let targetRole: string | undefined
    if (qq?.group?.getGroupMember) {
      try {
        const member = await qq.group.getGroupMember(peerId, userId)
        if (member && typeof member === 'object') {
          const rec = member as { username?: string; member_role?: string }
          if (!targetDisplayName && rec.username) targetDisplayName = rec.username
          if (rec.member_role) targetRole = rec.member_role
        }
      } catch {}
    }
    if (!targetRole || !targetDisplayName) {
      const observed = await runtime.store.getObservedMembers(botSid, channelId, bot.selfId)
      const match = observed.find(m => m.userId === userId)
      if (match) {
        if (!targetRole && match.role) targetRole = match.role
        if (!targetDisplayName) targetDisplayName = match.remark || match.name
      }
    }

    if (botRole === 'admin' && (targetRole === 'owner' || targetRole === 'admin')) {
      return { ok: false, status: 403, message: `管理员无法${actionVerb}群主或其他管理员` }
    }

    return {
      ok: true,
      bot,
      scope,
      peerId,
      targetGuildId: peerId,
      targetUserId: userId,
      targetDisplayName: targetDisplayName || userId,
    }
  }

  const resolvedChannel = await resolveGuildChannelInfo(bot, channelId, conv?.guildId)
  const guildId = resolvedChannel.guildId
  if (!guildId) {
    return { ok: false, status: 400, message: '无法确定该子频道所属的频道 ID，请先同步频道列表' }
  }
  if (conv && guildId !== conv.guildId) {
    await runtime.store.patchConversation(botSid, channelId, { guildId })
  }

  const rawGuildId = extractPeerId(guildId)
  const rawTargetUserId = extractPeerId(userId)
  if (!targetDisplayName && rawTargetUserId !== userId) {
    targetDisplayName = (await runtime.store.getAlias(botSid, rawTargetUserId)) || ''
  }

  let botRole: string | undefined
  let botGuildUserId: string | undefined
  try {
    const resolved = await fetchGuildBotRole(bot, rawGuildId)
    if (resolved) {
      botRole = resolved.role
      botGuildUserId = resolved.botGuildUserId
      if (conv) {
        await runtime.store.patchConversation(botSid, channelId, {
          botState: { ...conv.botState, memberRole: resolved.role, updatedAt: Date.now() },
        })
      }
    } else {
      botRole = conv?.botState?.memberRole
    }
  } catch {
    botRole = conv?.botState?.memberRole
  }

  if (botGuildUserId && (rawTargetUserId === botGuildUserId || userId === botGuildUserId)) {
    return { ok: false, status: 400, message: `不能${actionVerb}机器人自身` }
  }
  if (botRole !== 'owner' && botRole !== 'admin') {
    return { ok: false, status: 403, message: `机器人在该频道不是管理员或频道主，无法执行${actionVerb}` }
  }

  let targetRole: string | undefined
  if (qq?.guild?.getGuildMember) {
    try {
      const member = await qq.guild.getGuildMember(rawGuildId, rawTargetUserId)
      if (member && typeof member === 'object') {
        const rec = member as { nick?: string; roles?: string[]; user?: { username?: string } }
        if (!targetDisplayName) targetDisplayName = rec.nick || rec.user?.username || ''
        if (Array.isArray(rec.roles)) targetRole = normalizeGuildRole(rec.roles)
      }
    } catch {}
  }
  if (!targetRole || !targetDisplayName) {
    const observed = await runtime.store.getObservedMembers(botSid, channelId, bot.selfId)
    const match = observed.find(m => m.userId === userId || extractPeerId(m.userId) === rawTargetUserId)
    if (match) {
      if (!targetRole && match.role) targetRole = normalizeGuildRole([match.role])
      if (!targetDisplayName) targetDisplayName = match.remark || match.name
    }
  }

  if (botRole === 'admin' && (targetRole === 'owner' || targetRole === 'admin')) {
    return { ok: false, status: 403, message: `管理员无法${actionVerb}频道主或其他管理员` }
  }

  return {
    ok: true,
    bot,
    scope,
    peerId,
    targetGuildId: guildId.startsWith('qqguild:') ? guildId : `qqguild:${guildId}`,
    targetUserId: userId.startsWith('qqguild:') ? userId : `qqguild:${userId}`,
    targetDisplayName: targetDisplayName || userId,
  }
}

async function appendModerationSystemMessage(
  runtime: OfficialRuntime,
  params: {
    bot: Bot
    botSid: string
    channelId: string
    scope: 'group' | 'guild_channel'
    peerId: string
    targetGuildId: string
    msgIdPrefix: 'sys-mute' | 'sys-kick'
    sysText: string
  },
): Promise<void> {
  const { bot, botSid, channelId, scope, peerId, targetGuildId, msgIdPrefix, sysText } = params
  const now = Date.now()
  const msgId = `${msgIdPrefix}-${randomUUID()}`
  const botUser = bot.user as { name?: string; avatar?: string } | undefined
  const sysMessage: OfficialMessage = {
    id: `${botSid}::${channelId}::${msgId}`,
    msgId,
    botSid,
    channelId,
    scope,
    senderId: bot.selfId,
    senderName: botUser?.name || `QQ官方机器人 (${bot.selfId})`,
    senderAvatar: botUser?.avatar || '',
    isSelf: true,
    timestamp: now,
    content: sysText,
    elements: [{ type: 'system', text: sysText }],
    recalled: false,
  }
  await runtime.store.saveMessage(sysMessage, runtime.getSettings().maxHistoryPerChat || 500)

  const existingConv = await runtime.store.getConversation(botSid, channelId)
  const updatedConv: OfficialConversation = {
    ...(existingConv ?? {
      key: conversationKey(botSid, channelId),
      botSid,
      channelId,
      scope,
      peerId,
      guildId: scope === 'group' ? channelId : targetGuildId,
      name: `${scope === 'group' ? '群聊' : '频道'} ${peerId.slice(0, 8)}`,
      remark: '',
      avatar: '',
      pinned: false,
      unreadCount: 0,
      lastMsgTime: now,
      lastMsgPreview: sysText,
      source: 'event' as const,
    }),
    hidden: false,
    lastMsgTime: Math.max(existingConv?.lastMsgTime ?? 0, now),
    lastMsgPreview: sysText,
    lastMsgId: msgId,
  }
  const savedConv = await runtime.store.upsertConversation(updatedConv)
  const passiveWindow = runtime.passive.getState(botSid, channelId, scope)
  savedConv.passiveWindow = passiveWindow

  runtime.sse.broadcast({
    type: 'message',
    data: { message: sysMessage, conversation: savedConv, passiveWindow },
  })
}

function deriveGuildSummaries(conversations: OfficialConversation[], cached?: OfficialGuildSummary[]): OfficialGuildSummary[] {
  const map = new Map<string, OfficialGuildSummary>()
  for (const g of cached ?? []) {
    if (g.guildId) map.set(g.guildId, g)
  }
  for (const conv of conversations) {
    if (conv.scope === 'guild_channel' && conv.guildId && !map.has(conv.guildId)) {
      map.set(conv.guildId, {
        guildId: conv.guildId,
        name: conv.guildName || extractPeerId(conv.guildId),
        icon: conv.guildIcon || '',
      })
    }
  }
  return [...map.values()]
}

export function createChatsRoutes(runtime: OfficialRuntime): Hono {
  const router = new Hono()

  router.get('/chats', async (c) => {
    const botSid = c.req.query('botSid')?.trim()
    if (!botSid) return c.json({ success: false, message: '缺少 botSid 参数' }, 400)
    const conversations = await runtime.store.listConversations(botSid)
    for (const conv of conversations) {
      conv.passiveWindow = runtime.passive.getState(botSid, conv.channelId, conv.scope)
    }
    const guilds = deriveGuildSummaries(conversations, runtime.guildsByBot.get(botSid))
    const data: ChatsListResponse = { conversations, guilds }
    return c.json({ success: true, data })
  })

  router.post('/chats', async (c) => {
    let body: CreateChatRequest
    try {
      body = await c.req.json<CreateChatRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }
    const botSid = body.botSid?.trim()
    if (!botSid) return c.json({ success: false, message: '缺少 botSid' }, 400)
    const bot = getOfficialBot(runtime.ctx, botSid)
    const appId = bot?.selfId || (botSid.includes(':') ? botSid.split(':')[1] : botSid)

    let channelId = body.channelId?.trim() || ''
    let guildId = body.guildId?.trim() || undefined
    const rawPeer = body.peerId?.trim() || ''
    const scope = body.scope

    if (!channelId) {
      if (!rawPeer) return c.json({ success: false, message: '请提供目标 OpenID / 群 ID / 子频道 ID' }, 400)
      if (scope === 'group' || scope === 'c2c') {
        channelId = buildChannelId(scope, rawPeer)
        if (scope === 'group') guildId = channelId
      } else if (scope === 'guild_channel') {
        channelId = rawPeer.startsWith('qqguild:') ? rawPeer : `qqguild:${rawPeer}`
        if (guildId && !guildId.startsWith('qqguild:')) guildId = `qqguild:${guildId}`
      } else if (scope === 'guild_dm') {
        if (rawPeer.startsWith('private:qqguild:')) {
          channelId = rawPeer
        } else if (bot?.createDirectChannel) {
          try {
            const targetUser = rawPeer.startsWith('qqguild:') ? rawPeer : `qqguild:${rawPeer}`
            const sourceGuild = guildId ? (guildId.startsWith('qqguild:') ? guildId : `qqguild:${guildId}`) : undefined
            const created = await bot.createDirectChannel(targetUser, sourceGuild)
            channelId = String(created.id)
          } catch (e) {
            return c.json({ success: false, message: `创建频道私信失败: ${(e as Error).message}` }, 502)
          }
        } else {
          channelId = `private:qqguild:${rawPeer}`
        }
      }
    }

    const detectedScope = detectScope(channelId)
    const peerId = extractPeerId(channelId)
    const existing = await runtime.store.getConversation(botSid, channelId)

    let name = body.name?.trim() || existing?.name || ''
    let memberCount = existing?.memberCount
    let botState: GroupBotState | undefined = existing?.botState
    const remark = body.remark !== undefined ? body.remark.trim() : (existing?.remark ?? '')

    if (detectedScope === 'group' && bot) {
      try {
        const meta = await refreshGroupMetadata(runtime, bot, channelId)
        if (meta?.name && !body.name?.trim()) name = meta.name
        if (meta?.memberCount !== undefined) memberCount = meta.memberCount
        if (meta?.botState) botState = meta.botState
      } catch {
        // Group metadata lookup may lack permissions; keep manual entry usable
      }
    }

    if (detectedScope === 'c2c' && remark) {
      await runtime.store.setAlias(botSid, peerId, remark)
    }

    if (!name) {
      name = detectedScope === 'c2c'
        ? `用户 ${peerId.slice(0, 8)}`
        : detectedScope === 'group'
          ? `群聊 ${peerId.slice(0, 8)}`
          : `频道 ${peerId.slice(0, 8)}`
    }

    const avatar = existing?.avatar || (detectedScope === 'c2c' ? qqOfficialAvatarUrl(appId, peerId, 100) : '')
    const conv: OfficialConversation = {
      ...(existing ?? {
        key: conversationKey(botSid, channelId),
        botSid,
        channelId,
        scope: detectedScope,
        peerId,
        guildId,
        name,
        remark,
        avatar,
        pinned: false,
        unreadCount: 0,
        lastMsgTime: Date.now(),
        lastMsgPreview: '',
        source: 'manual' as const,
      }),
      name,
      remark,
      avatar,
      memberCount,
      botState,
      guildId: guildId ?? existing?.guildId,
      hidden: false,
      lastMsgTime: existing?.lastMsgTime || Date.now(),
    }

    const saved = await runtime.store.upsertConversation(conv)
    saved.passiveWindow = runtime.passive.getState(botSid, channelId, saved.scope)
    runtime.sse.broadcast({ type: 'conversation-updated', data: { conversation: saved } })
    return c.json({ success: true, data: saved })
  })

  router.post('/chats/sync-guilds', async (c) => {
    let body: { botSid?: string }
    try {
      body = await c.req.json<{ botSid?: string }>()
    } catch {
      body = {}
    }
    const botSid = body.botSid?.trim() || c.req.query('botSid')?.trim()
    if (!botSid) return c.json({ success: false, message: '缺少 botSid' }, 400)
    const bot = getOfficialBot(runtime.ctx, botSid)
    if (!bot) return c.json({ success: false, message: `未找到官方机器人 ${botSid}` }, 404)
    if (!bot.getGuildList) return c.json({ success: false, message: '当前机器人不支持获取频道列表' }, 400)

    const guilds: OfficialGuildSummary[] = []
    try {
      let next: string | undefined
      for (let page = 0; page < 5; page++) {
        const res = await bot.getGuildList(next)
        const list = res?.data ?? []
        for (const g of list) {
          if (!g?.id) continue
          guilds.push({
            guildId: String(g.id),
            name: String(g.name ?? g.id),
            icon: String(g.avatar ?? g.icon ?? ''),
            memberCount: typeof g.member_count === 'number' ? g.member_count : undefined,
          })
        }
        if (!res?.next || list.length === 0) break
        next = res.next
      }
    } catch (e) {
      return c.json({ success: false, message: `同步频道列表失败: ${(e as Error).message}` }, 502)
    }

    runtime.guildsByBot.set(botSid, guilds)

    for (const guild of guilds) {
      if (!bot.getChannelList) continue
      let channels: Array<Record<string, unknown>> = []
      try {
        const res = await bot.getChannelList(guild.guildId)
        channels = (res?.data ?? []) as Array<Record<string, unknown>>
      } catch {
        continue
      }
      for (const ch of channels) {
        const channelId = typeof ch.id === 'string' ? ch.id : ''
        if (!channelId) continue
        // Skip category groupings (Channel.Type.CATEGORY = 2 in Satori, raw type 4 in QQ)
        if (ch.type === Channel.Type.CATEGORY) continue
        const existing = await runtime.store.getConversation(botSid, channelId)
        const conv: OfficialConversation = {
          ...(existing ?? {
            key: conversationKey(botSid, channelId),
            botSid,
            channelId,
            scope: 'guild_channel' as const,
            peerId: extractPeerId(channelId),
            name: String(ch.name ?? channelId),
            remark: '',
            avatar: guild.icon,
            pinned: false,
            unreadCount: 0,
            lastMsgTime: 0,
            lastMsgPreview: '',
            source: 'guild_sync' as const,
          }),
          guildId: guild.guildId,
          guildName: guild.name,
          guildIcon: guild.icon,
          channelSubType: typeof ch.type === 'number' ? ch.type : existing?.channelSubType,
          name: String(ch.name ?? existing?.name ?? channelId),
          avatar: existing?.avatar || guild.icon,
          hidden: existing?.hidden ?? false,
        }
        const saved = await runtime.store.upsertConversation(conv)
        saved.passiveWindow = runtime.passive.getState(botSid, channelId, saved.scope)
        runtime.sse.broadcast({ type: 'conversation-updated', data: { conversation: saved } })
      }
    }

    const conversations = await runtime.store.listConversations(botSid)
    for (const conv of conversations) {
      conv.passiveWindow = runtime.passive.getState(botSid, conv.channelId, conv.scope)
    }
    const data: ChatsListResponse = { conversations, guilds }
    return c.json({ success: true, data })
  })

  router.patch('/chats', async (c) => {
    let body: PatchChatRequest
    try {
      body = await c.req.json<PatchChatRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }
    const botSid = body.botSid?.trim()
    const channelId = body.channelId?.trim()
    if (!botSid || !channelId) return c.json({ success: false, message: '缺少 botSid 或 channelId' }, 400)

    const updated = await runtime.store.patchConversation(botSid, channelId, {
      ...(body.remark !== undefined ? { remark: body.remark.trim() } : {}),
      ...(body.pinned !== undefined ? { pinned: Boolean(body.pinned) } : {}),
      ...(body.unreadCount !== undefined ? { unreadCount: Math.max(0, Number(body.unreadCount)) } : {}),
      ...(body.hidden !== undefined ? { hidden: Boolean(body.hidden) } : {}),
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
    })
    if (!updated) return c.json({ success: false, message: '会话不存在' }, 404)

    if (updated.scope === 'c2c' && body.remark !== undefined) {
      await runtime.store.setAlias(botSid, updated.peerId, body.remark.trim())
    }

    updated.passiveWindow = runtime.passive.getState(botSid, channelId, updated.scope)
    if (updated.hidden) {
      runtime.sse.broadcast({ type: 'conversation-removed', data: { botSid, channelId } })
    } else {
      runtime.sse.broadcast({ type: 'conversation-updated', data: { conversation: updated } })
    }
    return c.json({ success: true, data: updated })
  })

  router.delete('/chats', async (c) => {
    const botSid = c.req.query('botSid')?.trim()
    const channelId = c.req.query('channelId')?.trim()
    if (!botSid || !channelId) return c.json({ success: false, message: '缺少 botSid 或 channelId' }, 400)
    const deleted = await runtime.store.deleteConversation(botSid, channelId)
    runtime.passive.clear(botSid, channelId)
    if (deleted) {
      runtime.sse.broadcast({ type: 'conversation-removed', data: { botSid, channelId } })
    }
    return c.json({ success: true, data: { deleted } })
  })

  router.get('/chats/info', async (c) => {
    const botSid = c.req.query('botSid')?.trim()
    const channelId = c.req.query('channelId')?.trim()
    if (!botSid || !channelId) return c.json({ success: false, message: '缺少 botSid 或 channelId' }, 400)

    let conv = await runtime.store.getConversation(botSid, channelId)
    const scope = conv?.scope ?? detectScope(channelId)
    const bot = getOfficialBot(runtime.ctx, botSid)

    if (!conv) {
      const peerId = extractPeerId(channelId)
      const appId = bot?.selfId || (botSid.includes(':') ? botSid.split(':')[1] : botSid)
      conv = await runtime.store.upsertConversation({
        key: conversationKey(botSid, channelId),
        botSid,
        channelId,
        scope,
        peerId,
        guildId: scope === 'group' ? channelId : undefined,
        name: scope === 'c2c' ? `用户 ${peerId.slice(0, 8)}` : `${scope === 'group' ? '群聊' : '频道'} ${peerId.slice(0, 8)}`,
        remark: '',
        avatar: scope === 'c2c' ? qqOfficialAvatarUrl(appId, peerId, 100) : '',
        pinned: false,
        unreadCount: 0,
        lastMsgTime: 0,
        lastMsgPreview: '',
        source: 'manual',
      })
    }

    let botState = conv.botState
    if (bot) {
      if (scope === 'group') {
        try {
          const meta = await refreshGroupMetadata(runtime, bot, channelId)
          if (meta) {
            botState = meta.botState ?? botState
            const patched = await runtime.store.patchConversation(botSid, channelId, {
              ...(meta.name ? { name: meta.name } : {}),
              ...(meta.memberCount !== undefined ? { memberCount: meta.memberCount } : {}),
              ...(meta.botState ? { botState: meta.botState } : {}),
            })
            if (patched) conv = patched
          }
        } catch {
          // Keep stored info on API error
        }
      } else if (scope === 'guild_channel') {
        const resolvedChannel = await resolveGuildChannelInfo(bot, channelId, conv.guildId)
        const guildId = resolvedChannel.guildId
        const chName = resolvedChannel.name
        let guildBotState: GroupBotState | undefined
        if (guildId) {
          try {
            const resolved = await fetchGuildBotRole(bot, extractPeerId(guildId))
            if (resolved) {
              guildBotState = {
                ...botState,
                memberRole: resolved.role,
                updatedAt: Date.now(),
              }
              botState = guildBotState
            }
          } catch {}
        }
        const resolvedNewGuildId = guildId && guildId !== conv.guildId ? guildId : undefined
        if (chName || guildBotState || resolvedNewGuildId) {
          const patched = await runtime.store.patchConversation(botSid, channelId, {
            ...(chName ? { name: chName } : {}),
            ...(resolvedNewGuildId ? { guildId: resolvedNewGuildId } : {}),
            ...(guildBotState ? { botState: guildBotState } : {}),
          })
          if (patched) conv = patched
        }
      }
    }

    let passiveWindow = runtime.passive.getState(botSid, channelId, scope)
    if (passiveWindow.recentTargets.length === 0) {
      const { messages } = await runtime.store.listMessages(botSid, channelId, { limit: 20 })
      passiveWindow = runtime.passive.seedFromMessages(botSid, channelId, scope, messages)
    }
    conv.passiveWindow = passiveWindow

    const data: ChatInfoResponse = { conversation: conv, botState, passiveWindow }
    return c.json({ success: true, data })
  })

  router.get('/chats/members', async (c) => {
    const botSid = c.req.query('botSid')?.trim()
    const channelId = c.req.query('channelId')?.trim()
    if (!botSid || !channelId) return c.json({ success: false, message: '缺少 botSid 或 channelId' }, 400)

    const bot = getOfficialBot(runtime.ctx, botSid)
    const appId = bot?.selfId || (botSid.includes(':') ? botSid.split(':')[1] : botSid)
    const conv = await runtime.store.getConversation(botSid, channelId)
    const scope = conv?.scope ?? detectScope(channelId)

    const aliases = await runtime.store.listAliases(botSid)
    const observed = await runtime.store.getObservedMembers(botSid, channelId, appId)
    const memberMap = new Map<string, OfficialMember>()
    let hasApi = false
    let apiError: string | undefined

    const targetGuildId = scope === 'group' ? channelId : conv?.guildId
    if (bot?.getGuildMemberList && targetGuildId && (scope === 'group' || scope === 'guild_channel')) {
      try {
        const res = await bot.getGuildMemberList(targetGuildId)
        for (const item of res?.data ?? []) {
          const user = (item.user ?? {}) as { id?: string; name?: string; avatar?: string }
          const userId = String(user.id ?? '')
          if (!userId) continue
          hasApi = true
          const remark = aliases.get(userId)
          const role = Array.isArray(item.roles) && item.roles.length > 0
            ? (scope === 'guild_channel'
              ? normalizeGuildRole(item.roles as Array<string | { id?: string; name?: string }>)
              : String((item.roles[0] as { id?: string; name?: string }).name ?? (item.roles[0] as { id?: string }).id ?? ''))
            : undefined
          memberMap.set(userId, {
            userId,
            name: String(item.nick || user.name || userId),
            remark: remark || undefined,
            avatar: String(user.avatar || (scope === 'group' ? qqOfficialAvatarUrl(appId, userId, 100) : '')),
            role: role || undefined,
            joinedAt: typeof item.joined_at === 'number' ? item.joined_at : undefined,
            source: 'api',
          })
        }
      } catch (e) {
        apiError = (e as Error).message
      }
    }

    let hasObservedAdded = false
    for (const obs of observed) {
      if (!memberMap.has(obs.userId)) {
        memberMap.set(obs.userId, obs)
        hasObservedAdded = true
      }
    }

    const source: ChatMembersResponse['source'] = hasApi && hasObservedAdded
      ? 'mixed'
      : hasApi
        ? 'api'
        : 'observed'

    const data: ChatMembersResponse = {
      members: [...memberMap.values()],
      source,
      ...(apiError ? { apiError } : {}),
    }
    return c.json({ success: true, data })
  })

  router.patch('/contacts/alias', async (c) => {
    let body: UpdateContactAliasRequest
    try {
      body = await c.req.json<UpdateContactAliasRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }
    const botSid = body.botSid?.trim()
    const userId = body.userId?.trim()
    if (!botSid || !userId) return c.json({ success: false, message: '缺少 botSid 或 userId' }, 400)

    const remark = await runtime.store.setAlias(botSid, userId, body.remark ?? '')
    const c2cChannelId = buildChannelId('c2c', userId)
    const updatedConv = await runtime.store.patchConversation(botSid, c2cChannelId, { remark })
    if (updatedConv) {
      updatedConv.passiveWindow = runtime.passive.getState(botSid, c2cChannelId, 'c2c')
      runtime.sse.broadcast({ type: 'conversation-updated', data: { conversation: updatedConv } })
    }
    return c.json({ success: true, data: { userId, remark } })
  })

  router.post('/chats/mute', async (c) => {
    let body: MuteMemberRequest
    try {
      body = await c.req.json<MuteMemberRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }

    const botSid = body.botSid?.trim()
    const channelId = body.channelId?.trim()
    const userId = body.userId?.trim()
    const durationSeconds = body.durationSeconds

    if (!botSid || !channelId || !userId) {
      return c.json({ success: false, message: '缺少 botSid、channelId 或 userId' }, 400)
    }
    if (
      typeof durationSeconds !== 'number'
      || !Number.isFinite(durationSeconds)
      || !Number.isInteger(durationSeconds)
      || durationSeconds < 0
      || durationSeconds > MAX_MUTE_SECONDS
    ) {
      return c.json({ success: false, message: '禁言时长必须为 0 至 2592000 秒（30 天）之间的整数' }, 400)
    }

    const check = await resolveModerationTarget(runtime, { botSid, channelId, userId, action: 'mute' })
    if (!check.ok) return c.json({ success: false, message: check.message }, check.status)

    try {
      await check.bot.muteGuildMember!(check.targetGuildId, check.targetUserId, durationSeconds * 1000)
    } catch (e) {
      return c.json({ success: false, message: `禁言操作失败: ${(e as Error).message}` }, 502)
    }

    const sysText = durationSeconds > 0
      ? `已禁言 ${check.targetDisplayName}（${formatMuteDuration(durationSeconds)}）`
      : `已解除 ${check.targetDisplayName} 的禁言`

    await appendModerationSystemMessage(runtime, {
      bot: check.bot,
      botSid,
      channelId,
      scope: check.scope,
      peerId: check.peerId,
      targetGuildId: check.targetGuildId,
      msgIdPrefix: 'sys-mute',
      sysText,
    })

    const data: MuteMemberResponse = {
      ok: true,
      muted: durationSeconds > 0,
      durationSeconds,
      userId,
    }
    return c.json({ success: true, data })
  })

  router.post('/chats/kick', async (c) => {
    let body: KickMemberRequest
    try {
      body = await c.req.json<KickMemberRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }

    const botSid = body.botSid?.trim()
    const channelId = body.channelId?.trim()
    const userId = body.userId?.trim()

    if (!botSid || !channelId || !userId) {
      return c.json({ success: false, message: '缺少 botSid、channelId 或 userId' }, 400)
    }

    const check = await resolveModerationTarget(runtime, { botSid, channelId, userId, action: 'kick' })
    if (!check.ok) return c.json({ success: false, message: check.message }, check.status)

    const permanent = check.scope === 'group' ? Boolean(body.permanent) : false

    try {
      await check.bot.kickGuildMember!(check.targetGuildId, check.targetUserId, permanent)
    } catch (e) {
      return c.json({ success: false, message: `移出成员失败: ${(e as Error).message}` }, 502)
    }

    const sysText = check.scope === 'group'
      ? `已将 ${check.targetDisplayName} 移出群聊${permanent ? '（并拒绝再次加群）' : ''}`
      : `已将 ${check.targetDisplayName} 移出频道`

    await appendModerationSystemMessage(runtime, {
      bot: check.bot,
      botSid,
      channelId,
      scope: check.scope,
      peerId: check.peerId,
      targetGuildId: check.targetGuildId,
      msgIdPrefix: 'sys-kick',
      sysText,
    })

    const data: KickMemberResponse = {
      ok: true,
      userId,
      permanent,
    }
    return c.json({ success: true, data })
  })

  return router
}
