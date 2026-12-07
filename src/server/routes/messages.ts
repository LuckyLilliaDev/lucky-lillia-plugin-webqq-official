import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { internalOf } from '@luckylillia-dev/plugin-sdk'
import {
  conversationKey,
  detectScope,
  extractPeerId,
  type ClearMessagesRequest,
  type MessagesListResponse,
  type OfficialConversation,
  type OfficialMessage,
  type OfficialMessageReaction,
  type ReactionMessageRequest,
  type RecallMessageRequest,
  type SendMessageRequest,
  type SendMessageResponse,
  qqOfficialAvatarUrl,
} from '../../shared/types.js'
import { getOfficialBot, type OfficialRuntime } from '../bots.js'
import { buildOutgoingElements } from '../normalize.js'

export function createMessagesRoutes(runtime: OfficialRuntime): Hono {
  const router = new Hono()

  router.get('/messages', async (c) => {
    const botSid = c.req.query('botSid')?.trim()
    const channelId = c.req.query('channelId')?.trim()
    if (!botSid || !channelId) return c.json({ success: false, message: '缺少 botSid 或 channelId' }, 400)

    const beforeRaw = c.req.query('beforeTs')
    const beforeTs = beforeRaw ? Number(beforeRaw) : undefined
    const limitRaw = c.req.query('limit')
    const limit = limitRaw ? Number(limitRaw) : 50

    const scope = detectScope(channelId)
    const { messages, hasMore } = await runtime.store.listMessages(botSid, channelId, {
      beforeTs: Number.isFinite(beforeTs) ? beforeTs : undefined,
      limit: Number.isFinite(limit) ? limit : 50,
    })

    let passiveWindow = runtime.passive.getState(botSid, channelId, scope)
    if (!beforeTs && passiveWindow.recentTargets.length === 0) {
      passiveWindow = runtime.passive.seedFromMessages(botSid, channelId, scope, messages)
    }

    const data: MessagesListResponse = { messages, hasMore, passiveWindow }
    return c.json({ success: true, data })
  })

  router.post('/messages', async (c) => {
    let req: SendMessageRequest
    try {
      req = await c.req.json<SendMessageRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }
    const botSid = req.botSid?.trim()
    const channelId = req.channelId?.trim()
    if (!botSid || !channelId) return c.json({ success: false, message: '缺少 botSid 或 channelId' }, 400)

    const bot = getOfficialBot(runtime.ctx, botSid)
    if (!bot) return c.json({ success: false, message: `官方机器人 ${botSid} 未在线或未启用` }, 404)

    const scope = detectScope(channelId)
    const peerId = extractPeerId(channelId)

    // Seed passive tracker from recent history if cold
    if (runtime.passive.getState(botSid, channelId, scope).recentTargets.length === 0) {
      const { messages: recent } = await runtime.store.listMessages(botSid, channelId, { limit: 20 })
      runtime.passive.seedFromMessages(botSid, channelId, scope, recent)
    }

    const activePassive = runtime.passive.pickTarget(
      botSid,
      channelId,
      scope,
      req.forceProactive ? undefined : req.passiveMsgId,
    )
    const passiveTarget = req.forceProactive ? undefined : activePassive

    let built: ReturnType<typeof buildOutgoingElements>
    try {
      built = buildOutgoingElements(req, scope, {
        uploadDir: runtime.uploadDir,
        passiveTarget,
        botAppId: bot.selfId,
      })
    } catch (e) {
      return c.json({ success: false, message: (e as Error).message }, 400)
    }

    const qq = internalOf(bot, 'qq')
    const isGuild = scope === 'guild_channel' || scope === 'guild_dm'
    const canDirectProactive = Boolean(
      req.forceProactive
      && built.directProactiveBody
      && (isGuild ? qq?.guild : qq?.group),
    )

    if (req.forceProactive && !canDirectProactive && activePassive) {
      return c.json({
        success: false,
        message: built.directProactiveBody
          ? '当前处于被动回复窗口内，底层未提供直连主动发送接口，无法强制主动发送'
          : '当前会话存在有效被动回复窗口，含媒体附件的消息无法绕过被动回复强制主动发送；请取消“强制主动发送”或等待被动窗口过期后再试',
      }, 400)
    }

    const releaseOwnSend = runtime.beginOwnSend(bot.sid, channelId)
    let sentResources: Array<Record<string, unknown>> = []
    try {
      if (canDirectProactive && built.directProactiveBody) {
        const res = isGuild
          ? (scope === 'guild_dm'
            ? await qq!.guild.sendDM(peerId.split('_')[0], built.directProactiveBody)
            : await qq!.guild.sendMessage(peerId, built.directProactiveBody))
          : (scope === 'c2c'
            ? await qq!.group.sendPrivateMessage(peerId, built.directProactiveBody)
            : await qq!.group.sendMessage(peerId, built.directProactiveBody))
        const rawId = typeof res?.id === 'string' && res.id
          ? (isGuild && !res.id.startsWith('qqguild:') ? `qqguild:${res.id}` : res.id)
          : undefined
        sentResources = [{
          id: rawId,
          timestamp: res?.timestamp,
          created_at: res?.timestamp ? Date.parse(String(res.timestamp)) : Date.now(),
        }]
      } else {
        sentResources = await bot.sendMessage(channelId, built.elements)
      }
    } catch (e) {
      return c.json({ success: false, message: `发送失败: ${(e as Error).message}` }, 502)
    } finally {
      releaseOwnSend()
    }

    const isPassiveSend = !req.forceProactive && Boolean(passiveTarget)
    const passiveWindow = isPassiveSend
      ? runtime.passive.recordReply(botSid, channelId, scope, passiveTarget?.msgId)
      : runtime.passive.getState(botSid, channelId, scope)

    const botUser = bot.user as { name?: string; avatar?: string } | undefined
    const senderName = botUser?.name || `QQ官方机器人 (${bot.selfId})`
    const senderAvatar = botUser?.avatar || ''
    const now = Date.now()
    const primaryRes = sentResources[0]
    const rawMsgId = primaryRes && typeof primaryRes.id === 'string' && primaryRes.id
      ? primaryRes.id
      : `sent-${randomUUID()}`
    const createdAt = primaryRes && typeof primaryRes.created_at === 'number' && !Number.isNaN(primaryRes.created_at)
      ? primaryRes.created_at
      : now

    const message: OfficialMessage = {
      id: `${bot.sid}::${channelId}::${rawMsgId}`,
      msgId: rawMsgId,
      botSid: bot.sid,
      channelId,
      scope,
      senderId: bot.selfId,
      senderName,
      senderAvatar,
      isSelf: true,
      timestamp: createdAt,
      content: built.plainText || '[消息]',
      elements: built.previewElements,
      quoteMsgId: req.quoteMsgId || undefined,
      recalled: false,
      sendMode: isPassiveSend ? 'passive' : 'proactive',
      passiveMsgId: isPassiveSend ? (passiveTarget?.eventId ?? passiveTarget?.msgId) : undefined,
    }

    const maxHistory = runtime.getSettings().maxHistoryPerChat || 500
    await runtime.store.saveMessage(message, maxHistory)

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
        lastMsgTime: createdAt,
        lastMsgPreview: message.content,
        source: 'manual' as const,
      }),
      hidden: false,
      unreadCount: 0,
      lastMsgTime: Math.max(existing?.lastMsgTime ?? 0, createdAt),
      lastMsgPreview: message.content,
      lastMsgId: rawMsgId,
    }
    const savedConv = await runtime.store.upsertConversation(conv)
    savedConv.passiveWindow = passiveWindow

    runtime.sse.broadcast({
      type: 'message',
      data: { message, conversation: savedConv, passiveWindow },
    })

    const data: SendMessageResponse = {
      messages: [message],
      conversation: savedConv,
      passiveWindow,
    }
    return c.json({ success: true, data })
  })

  router.post('/messages/recall', async (c) => {
    let req: RecallMessageRequest
    try {
      req = await c.req.json<RecallMessageRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }
    const botSid = req.botSid?.trim()
    const channelId = req.channelId?.trim()
    const msgId = req.msgId?.trim()
    if (!botSid || !channelId || !msgId) {
      return c.json({ success: false, message: '缺少 botSid / channelId / msgId' }, 400)
    }
    const bot = getOfficialBot(runtime.ctx, botSid)
    if (!bot) return c.json({ success: false, message: `官方机器人 ${botSid} 未在线` }, 404)
    if (!bot.deleteMessage) return c.json({ success: false, message: '当前机器人不支持撤回消息' }, 400)

    try {
      await bot.deleteMessage(channelId, msgId)
    } catch (e) {
      return c.json({ success: false, message: `撤回失败: ${(e as Error).message}` }, 502)
    }

    await runtime.store.markRecalled(botSid, channelId, msgId)
    runtime.sse.broadcast({
      type: 'message-recalled',
      data: { botSid, channelId, msgId },
    })
    return c.json({ success: true, data: { recalled: true } })
  })

  router.post('/messages/reaction', async (c) => {
    let req: ReactionMessageRequest
    try {
      req = await c.req.json<ReactionMessageRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }
    const botSid = req.botSid?.trim()
    const channelId = req.channelId?.trim()
    const msgId = req.msgId?.trim()
    if (!botSid || !channelId || !msgId || !req.emojiId) {
      return c.json({ success: false, message: '缺少必要参数' }, 400)
    }
    if (detectScope(channelId) !== 'guild_channel') {
      return c.json({ success: false, message: 'QQ 官方机器人仅支持在频道子频道内进行表情表态' }, 400)
    }
    const bot = getOfficialBot(runtime.ctx, botSid)
    if (!bot) return c.json({ success: false, message: `官方机器人 ${botSid} 未在线` }, 404)

    const emoji = `${req.emojiType}:${req.emojiId}`
    try {
      if (req.action === 'remove') {
        if (!bot.deleteReaction) return c.json({ success: false, message: '不支持取消表态' }, 400)
        await bot.deleteReaction(channelId, msgId, emoji)
      } else {
        if (!bot.createReaction) return c.json({ success: false, message: '不支持添加表态' }, 400)
        await bot.createReaction(channelId, msgId, emoji)
      }
    } catch (e) {
      return c.json({ success: false, message: `表情表态失败: ${(e as Error).message}` }, 502)
    }

    const existing = await runtime.store.getMessageByMsgId(botSid, channelId, msgId)
    if (existing) {
      const reactions: OfficialMessageReaction[] = (existing.reactions ?? []).map(r => ({ ...r }))
      const idx = reactions.findIndex(r => r.emojiType === req.emojiType && r.emojiId === req.emojiId)
      if (req.action === 'remove') {
        if (idx >= 0) {
          reactions[idx].count = Math.max(0, reactions[idx].count - 1)
          reactions[idx].me = false
          if (reactions[idx].count === 0) reactions.splice(idx, 1)
        }
      } else if (idx >= 0) {
        if (!reactions[idx].me) reactions[idx].count += 1
        reactions[idx].me = true
      } else {
        reactions.push({ emojiType: req.emojiType, emojiId: req.emojiId, count: 1, me: true })
      }
      await runtime.store.updateReactions(botSid, channelId, msgId, reactions)
      runtime.sse.broadcast({
        type: 'message-reaction',
        data: { botSid, channelId, msgId, reactions },
      })
    }

    return c.json({ success: true, data: { ok: true } })
  })

  router.post('/messages/clear', async (c) => {
    let req: ClearMessagesRequest
    try {
      req = await c.req.json<ClearMessagesRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }
    const botSid = req.botSid?.trim()
    const channelId = req.channelId?.trim()
    if (!botSid || !channelId) return c.json({ success: false, message: '缺少 botSid 或 channelId' }, 400)

    await runtime.store.clearMessages(botSid, channelId)
    const existing = await runtime.store.getConversation(botSid, channelId)
    if (existing) {
      const updated = await runtime.store.upsertConversation({
        ...existing,
        lastMsgPreview: '',
        lastMsgId: undefined,
        unreadCount: 0,
      })
      updated.passiveWindow = runtime.passive.getState(botSid, channelId, updated.scope)
      runtime.sse.broadcast({ type: 'conversation-updated', data: { conversation: updated } })
    }
    return c.json({ success: true, data: { cleared: true } })
  })

  return router
}
