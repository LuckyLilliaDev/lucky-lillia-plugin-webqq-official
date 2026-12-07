import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import { createTestApp, type TestApp } from '@luckylillia-dev/plugin-sdk/testing'
import { createOfficialRoutes } from '../../src/index.js'
import { createOwnSendTracker, type OfficialRuntime } from '../../src/server/bots.js'
import { OfficialStore } from '../../src/server/db.js'
import { RawPayloadCache } from '../../src/server/normalize.js'
import { PassiveTracker } from '../../src/server/passive.js'
import { createFaceRoutes } from '../../src/server/routes/face.js'
import { isAllowedMediaUrl } from '../../src/server/routes/proxy.js'
import { SSEHub } from '../../src/server/sse.js'
import { API_PREFIX, FACE_PREFIX } from '../../src/shared/types.js'
import { MemoryDatabase } from './mockDb.js'

describe('Official WebQQ Hono Routes & Security', () => {
  let app: TestApp
  let runtime: OfficialRuntime
  let http: Hono
  let uploadDir: string

  beforeEach(async () => {
    app = await createTestApp()
    uploadDir = mkdtempSync(path.join(tmpdir(), 'webqq-official-routes-'))
    const ownSend = createOwnSendTracker()
    runtime = {
      ctx: app.ctx,
      store: new OfficialStore(new MemoryDatabase()),
      passive: new PassiveTracker(),
      sse: new SSEHub(0),
      rawCache: new RawPayloadCache(),
      uploadDir,
      getSettings: () => ({
        autoHideSidebar: false,
        fullscreenButton: true,
        captureOtherPluginMessages: true,
        maxHistoryPerChat: 200,
      }),
      beginOwnSend: ownSend.beginOwnSend,
      isOwnSend: ownSend.isOwnSend,
      guildsByBot: new Map(),
    }
    http = new Hono()
      .route(API_PREFIX, createOfficialRoutes(runtime))
      .route(FACE_PREFIX, createFaceRoutes())
  })

  afterEach(async () => {
    runtime.sse.dispose()
    await app.dispose()
    rmSync(uploadDir, { recursive: true, force: true })
  })

  it('lists qq bots, manages conversations, syncs guilds, merges members, and manages aliases', async () => {
    const bot = app.bot({ platform: 'qq', selfId: '1905402647', features: ['message.markdown'] })
    // Also register a non-qq bot to confirm filtering
    app.bot({ platform: 'ntqq', selfId: '123456' })

    ;(bot as unknown as Record<string, unknown>).getGuildList = vi.fn().mockResolvedValue({
      data: [{ id: 'qqguild:G1', name: '官方测试频道', avatar: 'https://q.qlogo.cn/g.png', member_count: 15 }],
    })
    ;(bot as unknown as Record<string, unknown>).getChannelList = vi.fn().mockResolvedValue({
      data: [
        { id: 'qqguild:CAT1', name: '分组', type: 2 },
        { id: 'qqguild:CH1', name: '综合讨论', type: 0 },
      ],
    })
    ;(bot as unknown as Record<string, unknown>).getGuildMemberList = vi.fn().mockRejectedValue(new Error('403 no perm'))

    // GET /bots
    const botsRes = await http.request(`${API_PREFIX}/bots`)
    expect(botsRes.status).toBe(200)
    const botsJson = await botsRes.json()
    expect(botsJson.data).toHaveLength(1)
    expect(botsJson.data[0].sid).toBe('qq:1905402647')

    // POST /chats (manual C2C with remark)
    const createRes = await http.request(`${API_PREFIX}/chats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', scope: 'c2c', peerId: 'OPENID_A', remark: '老板' }),
    })
    expect(createRes.status).toBe(200)
    const created = (await createRes.json()).data
    expect(created.channelId).toBe('private:OPENID_A')
    expect(created.remark).toBe('老板')

    // POST /chats/sync-guilds
    const syncRes = await http.request(`${API_PREFIX}/chats/sync-guilds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647' }),
    })
    expect(syncRes.status).toBe(200)
    const syncData = (await syncRes.json()).data
    expect(syncData.guilds).toHaveLength(1)
    expect(syncData.conversations.some((c: { channelId: string }) => c.channelId === 'qqguild:CH1')).toBe(true)
    expect(syncData.conversations.some((c: { channelId: string }) => c.channelId === 'qqguild:CAT1')).toBe(false)

    // GET /chats/members degrades gracefully when API throws 403
    await runtime.store.saveMessage({
      id: 'm-obs',
      msgId: 'm-obs',
      botSid: 'qq:1905402647',
      channelId: 'qqguild:CH1',
      scope: 'guild_channel',
      senderId: 'qqguild:U9',
      senderName: '路人甲',
      senderAvatar: '',
      isSelf: false,
      timestamp: Date.now(),
      content: 'hi',
      elements: [{ type: 'text', text: 'hi' }],
      recalled: false,
    })
    const memRes = await http.request(`${API_PREFIX}/chats/members?botSid=qq:1905402647&channelId=qqguild:CH1`)
    const memJson = await memRes.json()
    expect(memJson.data.source).toBe('observed')
    expect(memJson.data.apiError).toContain('403')
    expect(memJson.data.members[0].userId).toBe('qqguild:U9')

    // PATCH /contacts/alias syncs C2C remark
    const aliasRes = await http.request(`${API_PREFIX}/contacts/alias`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', userId: 'OPENID_A', remark: '新备注' }),
    })
    expect(aliasRes.status).toBe(200)
    expect((await runtime.store.getConversation('qq:1905402647', 'private:OPENID_A'))?.remark).toBe('新备注')
  })

  it('sends passive & forceProactive messages, recalls, and toggles guild reactions', async () => {
    const sendGroupDirect = vi.fn().mockResolvedValue({ id: 'PRO_1', timestamp: new Date().toISOString() })
    const sendGuildDirect = vi.fn().mockResolvedValue({ id: 'GUILD_PRO_1', timestamp: new Date().toISOString() })
    const sendGuildDMDirect = vi.fn().mockResolvedValue({ id: 'DM_PRO_1', timestamp: new Date().toISOString() })
    const bot = app.bot({
      platform: 'qq',
      selfId: '1905402647',
      features: ['message.markdown', 'message.button'],
      internal: {
        group: { sendMessage: sendGroupDirect },
        guild: { sendMessage: sendGuildDirect, sendDM: sendGuildDMDirect },
      } as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>,
    })
    const sendSpy = vi.spyOn(bot, 'sendMessage')
    const deleteMessage = vi.fn().mockResolvedValue(undefined)
    const createReaction = vi.fn().mockResolvedValue(undefined)
    const deleteReaction = vi.fn().mockResolvedValue(undefined)
    ;(bot as unknown as Record<string, unknown>).deleteMessage = deleteMessage
    ;(bot as unknown as Record<string, unknown>).createReaction = createReaction
    ;(bot as unknown as Record<string, unknown>).deleteReaction = deleteReaction

    // Seed passive target
    runtime.passive.recordInbound('qq:1905402647', 'GRP_SEND', 'group', {
      msgId: 'IN_1',
      receivedAt: Date.now(),
      preview: 'ping',
      senderName: 'User',
    })

    // Passive reply send with quote does NOT pass duplicate { quote } option to bot.sendMessage
    const sendRes = await http.request(`${API_PREFIX}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botSid: 'qq:1905402647',
        channelId: 'GRP_SEND',
        mode: 'markdown',
        markdown: '**Pong**',
        quoteMsgId: 'IN_1',
        passiveMsgId: 'IN_1',
      }),
    })
    expect(sendRes.status).toBe(200)
    expect(sendSpy).toHaveBeenCalledTimes(1)
    expect(sendSpy.mock.calls[0][2]).toBeUndefined()
    const sendData = (await sendRes.json()).data
    expect(sendData.messages[0].sendMode).toBe('passive')
    expect(sendData.passiveWindow.usedCount).toBe(1)

    // Force proactive send bypasses passive window via qq.group.sendMessage
    const proRes = await http.request(`${API_PREFIX}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botSid: 'qq:1905402647',
        channelId: 'GRP_SEND',
        mode: 'normal',
        text: '主动推送测试',
        forceProactive: true,
      }),
    })
    expect(proRes.status).toBe(200)
    expect(sendGroupDirect).toHaveBeenCalledWith('GRP_SEND', { msg_type: 0, content: '主动推送测试' })
    const proData = (await proRes.json()).data
    expect(proData.messages[0].sendMode).toBe('proactive')
    expect(proData.messages[0].msgId).toBe('PRO_1')

    // Force proactive send with media during active passive window returns 400 (never silently sends passively)
    const mediaBlocked = await http.request(`${API_PREFIX}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botSid: 'qq:1905402647',
        channelId: 'GRP_SEND',
        mode: 'normal',
        segments: [{ type: 'image', url: 'https://q.qlogo.cn/a.png' }],
        forceProactive: true,
      }),
    })
    expect(mediaBlocked.status).toBe(400)

    // Force proactive send on guild channel & guild DM routes through qq.guild.* with bot_appid
    runtime.passive.recordInbound('qq:1905402647', 'qqguild:CH_PRO', 'guild_channel', {
      msgId: 'qqguild:M_IN',
      receivedAt: Date.now(),
      preview: 'hi',
      senderName: 'Member',
    })
    const guildProRes = await http.request(`${API_PREFIX}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botSid: 'qq:1905402647',
        channelId: 'qqguild:CH_PRO',
        mode: 'markdown',
        markdown: 'Guild Proactive',
        buttons: [{ buttons: [{ label: 'Open', actionType: 0, data: 'https://qq.com' }] }],
        forceProactive: true,
      }),
    })
    expect(guildProRes.status).toBe(200)
    expect(sendGuildDirect).toHaveBeenCalledWith(
      'CH_PRO',
      expect.objectContaining({ msg_type: 2, bot_appid: '1905402647' }),
    )
    expect((await guildProRes.json()).data.messages[0].msgId).toBe('qqguild:GUILD_PRO_1')

    const dmProRes = await http.request(`${API_PREFIX}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botSid: 'qq:1905402647',
        channelId: 'private:qqguild:DMG1_DMC1',
        mode: 'normal',
        text: 'DM Proactive',
        forceProactive: true,
      }),
    })
    expect(dmProRes.status).toBe(200)
    expect(sendGuildDMDirect).toHaveBeenCalledWith('DMG1', { content: 'DM Proactive' })
    expect((await dmProRes.json()).data.messages[0].msgId).toBe('qqguild:DM_PRO_1')

    // Recall message
    const recallRes = await http.request(`${API_PREFIX}/messages/recall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_SEND', msgId: 'PRO_1' }),
    })
    expect(recallRes.status).toBe(200)
    expect(deleteMessage).toHaveBeenCalledWith('GRP_SEND', 'PRO_1')
    expect((await runtime.store.getMessageByMsgId('qq:1905402647', 'GRP_SEND', 'PRO_1'))?.recalled).toBe(true)

    // Reaction rejected on group scope, allowed on guild_channel
    const badReact = await http.request(`${API_PREFIX}/messages/reaction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_SEND', msgId: 'PRO_1', emojiType: 1, emojiId: '4', action: 'add' }),
    })
    expect(badReact.status).toBe(400)

    const okReact = await http.request(`${API_PREFIX}/messages/reaction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'qqguild:CH1', msgId: 'qqguild:M1', emojiType: 1, emojiId: '4', action: 'add' }),
    })
    expect(okReact.status).toBe(200)
    expect(createReaction).toHaveBeenCalledWith('qqguild:CH1', 'qqguild:M1', '1:4')
  })

  it('uploads files safely (including >20MB without size cap), rejects empty files, serves local proxy & faces, and blocks SSRF & path traversal', async () => {
    // Reject empty file
    const emptyForm = new FormData()
    emptyForm.append('file', new File([], 'empty.bin', { type: 'application/octet-stream' }))
    const emptyRes = await http.request(`${API_PREFIX}/upload`, { method: 'POST', body: emptyForm })
    expect(emptyRes.status).toBe(400)

    // Upload a tiny PNG
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
    const form = new FormData()
    form.append('file', new File([pngBytes], 'test.png', { type: 'image/png' }))
    const upRes = await http.request(`${API_PREFIX}/upload`, { method: 'POST', body: form })
    expect(upRes.status).toBe(200)
    const uploaded = (await upRes.json()).data
    expect(uploaded.kind).toBe('image')
    expect(uploaded.size).toBe(pngBytes.length)
    expect(uploaded.previewUrl).toContain(`${API_PREFIX}/media-proxy?local=`)

    // Upload a >20MB file (21MB) — no size limit, streamed cleanly to disk
    const bigSize = 21 * 1024 * 1024
    const bigForm = new FormData()
    bigForm.append('file', new File([new Uint8Array(bigSize)], 'large.mp4', { type: 'video/mp4' }))
    const bigRes = await http.request(`${API_PREFIX}/upload`, { method: 'POST', body: bigForm })
    expect(bigRes.status).toBe(200)
    const bigUploaded = (await bigRes.json()).data
    expect(bigUploaded.kind).toBe('video')
    expect(bigUploaded.size).toBe(bigSize)

    // Local proxy serves the uploaded PNG with nosniff + sandbox CSP
    const localRes = await http.request(uploaded.previewUrl)
    expect(localRes.status).toBe(200)
    expect(localRes.headers.get('content-type')).toBe('image/png')
    expect(localRes.headers.get('x-content-type-options')).toBe('nosniff')
    expect(localRes.headers.get('content-security-policy')).toContain('sandbox')

    // Path traversal blocked on ?local=
    for (const evil of ['../secret.txt', '..%2Fsecret.txt', '/etc/passwd', 'a/b.png']) {
      const r = await http.request(`${API_PREFIX}/media-proxy?local=${evil}`)
      expect([400, 403]).toContain(r.status)
    }

    // SSRF allowlist tests
    expect(isAllowedMediaUrl('https://q.qlogo.cn/qqapp/123/abc/100').ok).toBe(true)
    expect(isAllowedMediaUrl('https://multimedia.nt.qq.com.cn/download?a=1').ok).toBe(true)
    expect(isAllowedMediaUrl('https://gchat.qpic.cn/gchatpic_new/foo').ok).toBe(true)
    for (const bad of [
      'http://127.0.0.1:3081/api/plugins',
      'http://169.254.169.254/latest/meta-data/',
      'http://localhost:3081/',
      'http://[::1]:3081/',
      'https://evil.example.com/pic.png',
      'file:///etc/passwd',
      'https://user:pass@q.qlogo.cn/x.png',
    ]) {
      expect(isAllowedMediaUrl(bad).ok).toBe(false)
      const r = await http.request(`${API_PREFIX}/media-proxy?url=${encodeURIComponent(bad)}`)
      expect(r.status).toBe(403)
    }

    // Face routes serve bundled PNG and reject traversal
    const faceOk = await http.request(`${FACE_PREFIX}/0.png`)
    expect(faceOk.status).toBe(200)
    expect(faceOk.headers.get('content-type')).toBe('image/png')
    const faceBad = await http.request(`${FACE_PREFIX}/..%2Ficon.svg`)
    expect(faceBad.status).toBe(404)

    // Ensure non-existent file outside upload dir cannot leak
    writeFileSync(path.join(uploadDir, 'hello.txt'), 'world')
    const okTxt = await http.request(`${API_PREFIX}/media-proxy?local=hello.txt`)
    expect(okTxt.status).toBe(200)
  })

  it('enforces admin role checks and executes POST /chats/mute for groups and guilds', async () => {
    const getBotGroupState = vi.fn()
    const getGroupMember = vi.fn()
    const getMe = vi.fn().mockResolvedValue({ id: 'BOT_G_ID', username: 'Bot' })
    const getGuildMember = vi.fn()
    const getGuildChannelRaw = vi.fn()
    const muteGuildMember = vi.fn().mockResolvedValue(undefined)

    const bot = app.bot({
      platform: 'qq',
      selfId: '1905402647',
      internal: {
        group: { getBotGroupState, getGroupMember },
        guild: { getMe, getGuildMember, getChannel: getGuildChannelRaw },
      } as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>,
    })
    ;(bot as unknown as Record<string, unknown>).muteGuildMember = muteGuildMember
    // Real decodeChannel omits guild_id
    ;(bot as unknown as Record<string, unknown>).getChannel = vi.fn().mockResolvedValue({
      id: 'qqguild:CH_NO_GID',
      name: '恢复的子频道',
      type: 0,
    })

    // 1) Group admin mutes regular member (600s) -> 200 + calls muteGuildMember(groupOpenid, userId, 600_000) + saves system msg
    getBotGroupState.mockResolvedValueOnce({ member_openid: 'BOT_OPENID', member_role: 'admin', allow_proactive_msg: true })
    getGroupMember.mockResolvedValueOnce({ member_openid: 'MEM_1', username: '张三', member_role: 'member' })

    const muteOk = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_MUTE', userId: 'MEM_1', durationSeconds: 600 }),
    })
    expect(muteOk.status).toBe(200)
    expect(await muteOk.json()).toEqual({
      success: true,
      data: { ok: true, muted: true, durationSeconds: 600, userId: 'MEM_1' },
    })
    expect(muteGuildMember).toHaveBeenCalledWith('GRP_MUTE', 'MEM_1', 600_000)
    const { messages: afterMute } = await runtime.store.listMessages('qq:1905402647', 'GRP_MUTE')
    expect(afterMute).toHaveLength(1)
    expect(afterMute[0].elements).toEqual([{ type: 'system', text: '已禁言 张三（10 分钟）' }])

    // 2) Group unmute (durationSeconds: 0) -> 200 + calls muteGuildMember(..., 0)
    getBotGroupState.mockResolvedValueOnce({ member_openid: 'BOT_OPENID', member_role: 'owner' })
    getGroupMember.mockResolvedValueOnce({ member_openid: 'MEM_1', username: '张三', member_role: 'member' })
    const unmuteOk = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_MUTE', userId: 'MEM_1', durationSeconds: 0 }),
    })
    expect(unmuteOk.status).toBe(200)
    expect(await unmuteOk.json()).toEqual({
      success: true,
      data: { ok: true, muted: false, durationSeconds: 0, userId: 'MEM_1' },
    })
    expect(muteGuildMember).toHaveBeenLastCalledWith('GRP_MUTE', 'MEM_1', 0)

    // 3) Group non-admin (member_role: 'member') -> 403
    getBotGroupState.mockResolvedValueOnce({ member_openid: 'BOT_OPENID', member_role: 'member' })
    const nonAdmin = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_MUTE', userId: 'MEM_1', durationSeconds: 60 }),
    })
    expect(nonAdmin.status).toBe(403)

    // 4) Group admin trying to mute owner/admin -> 403
    getBotGroupState.mockResolvedValueOnce({ member_openid: 'BOT_OPENID', member_role: 'admin' })
    getGroupMember.mockResolvedValueOnce({ member_openid: 'OWNER_1', username: '群主', member_role: 'owner' })
    const adminVsOwner = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_MUTE', userId: 'OWNER_1', durationSeconds: 60 }),
    })
    expect(adminVsOwner.status).toBe(403)

    // 5) Guild admin mute -> 200; Guild non-admin -> 403; GET /chats/info populates guild botState.memberRole
    await runtime.store.upsertConversation({
      key: 'qq:1905402647::qqguild:CH_MUTE',
      botSid: 'qq:1905402647',
      channelId: 'qqguild:CH_MUTE',
      scope: 'guild_channel',
      peerId: 'CH_MUTE',
      guildId: 'qqguild:G_MUTE',
      name: '管理频道',
      remark: '',
      avatar: '',
      pinned: false,
      unreadCount: 0,
      lastMsgTime: 1000,
      lastMsgPreview: '',
      source: 'guild_sync',
    })

    getGuildMember.mockImplementation(async (_gid: string, uid: string) => {
      if (uid === 'BOT_G_ID') return { roles: ['1', '2'], user: { id: 'BOT_G_ID' } }
      return { roles: ['1'], nick: '频道成员', user: { id: uid, username: 'member' } }
    })

    const infoRes = await http.request(`${API_PREFIX}/chats/info?botSid=qq:1905402647&channelId=qqguild:CH_MUTE`)
    expect(infoRes.status).toBe(200)
    expect((await infoRes.json()).data.botState?.memberRole).toBe('admin')

    const guildMuteOk = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'qqguild:CH_MUTE', userId: 'qqguild:U_TARGET', durationSeconds: 3600 }),
    })
    expect(guildMuteOk.status).toBe(200)
    expect(muteGuildMember).toHaveBeenLastCalledWith('qqguild:G_MUTE', 'qqguild:U_TARGET', 3_600_000)

    getGuildMember.mockImplementationOnce(async () => ({ roles: ['1'], user: { id: 'BOT_G_ID' } }))
    const guildNonAdmin = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'qqguild:CH_MUTE', userId: 'qqguild:U_TARGET', durationSeconds: 60 }),
    })
    expect(guildNonAdmin.status).toBe(403)

    // 5b) Guild channel missing conv.guildId falls back to qq.guild.getChannel(peerId) and persists guildId
    await runtime.store.upsertConversation({
      key: 'qq:1905402647::qqguild:CH_NO_GID',
      botSid: 'qq:1905402647',
      channelId: 'qqguild:CH_NO_GID',
      scope: 'guild_channel',
      peerId: 'CH_NO_GID',
      name: '未同步子频道',
      remark: '',
      avatar: '',
      pinned: false,
      unreadCount: 0,
      lastMsgTime: 1000,
      lastMsgPreview: '',
      source: 'manual',
    })
    getGuildChannelRaw.mockResolvedValue({ id: 'CH_NO_GID', guild_id: 'G_RESOLVED', name: '恢复的子频道' })

    const fallbackMute = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'qqguild:CH_NO_GID', userId: 'qqguild:U_TARGET', durationSeconds: 120 }),
    })
    expect(fallbackMute.status).toBe(200)
    expect(getGuildChannelRaw).toHaveBeenCalledWith('CH_NO_GID')
    expect(muteGuildMember).toHaveBeenLastCalledWith('qqguild:G_RESOLVED', 'qqguild:U_TARGET', 120_000)
    expect((await runtime.store.getConversation('qq:1905402647', 'qqguild:CH_NO_GID'))?.guildId).toBe('qqguild:G_RESOLVED')

    // Also verify GET /chats/info resolves & persists guildId via qq.guild.getChannel when absent
    await runtime.store.upsertConversation({
      key: 'qq:1905402647::qqguild:CH_NO_GID2',
      botSid: 'qq:1905402647',
      channelId: 'qqguild:CH_NO_GID2',
      scope: 'guild_channel',
      peerId: 'CH_NO_GID2',
      name: '未同步子频道2',
      remark: '',
      avatar: '',
      pinned: false,
      unreadCount: 0,
      lastMsgTime: 1000,
      lastMsgPreview: '',
      source: 'manual',
    })
    getGuildChannelRaw.mockResolvedValueOnce({ id: 'CH_NO_GID2', guild_id: 'G_RESOLVED_2', name: '子频道2' })
    const infoFallbackRes = await http.request(`${API_PREFIX}/chats/info?botSid=qq:1905402647&channelId=qqguild:CH_NO_GID2`)
    expect(infoFallbackRes.status).toBe(200)
    const infoFallbackData = (await infoFallbackRes.json()).data
    expect(infoFallbackData.conversation.guildId).toBe('qqguild:G_RESOLVED_2')
    expect(infoFallbackData.botState?.memberRole).toBe('admin')

    // 6) Validation errors: C2C scope -> 400, negative duration -> 400, >30 days -> 400, muting self -> 400
    const c2cRes = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'private:U1', userId: 'U1', durationSeconds: 60 }),
    })
    expect(c2cRes.status).toBe(400)

    const negRes = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_MUTE', userId: 'MEM_1', durationSeconds: -1 }),
    })
    expect(negRes.status).toBe(400)

    const tooLongRes = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_MUTE', userId: 'MEM_1', durationSeconds: 30 * 86400 + 1 }),
    })
    expect(tooLongRes.status).toBe(400)

    const selfRes = await http.request(`${API_PREFIX}/chats/mute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_MUTE', userId: '1905402647', durationSeconds: 60 }),
    })
    expect(selfRes.status).toBe(400)
  })

  it('enforces admin role checks and executes POST /chats/kick for groups and guilds', async () => {
    const getBotGroupState = vi.fn()
    const getGroupMember = vi.fn()
    const getMe = vi.fn().mockResolvedValue({ id: 'BOT_G_ID', username: 'Bot' })
    const getGuildMember = vi.fn()
    const getGuildChannelRaw = vi.fn()
    const kickGuildMember = vi.fn().mockResolvedValue(undefined)
    const sseBroadcastSpy = vi.spyOn(runtime.sse, 'broadcast')

    const bot = app.bot({
      platform: 'qq',
      selfId: '1905402647',
      internal: {
        group: { getBotGroupState, getGroupMember },
        guild: { getMe, getGuildMember, getChannel: getGuildChannelRaw },
      } as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>,
    })
    ;(bot as unknown as Record<string, unknown>).kickGuildMember = kickGuildMember
    ;(bot as unknown as Record<string, unknown>).getChannel = vi.fn().mockResolvedValue({
      id: 'qqguild:CH_KICK_NO_GID',
      name: '恢复的踢人子频道',
      type: 0,
    })

    // 1) Group admin kicks regular member without permanent -> 200 + system msg + SSE broadcast
    getBotGroupState.mockResolvedValueOnce({ member_openid: 'BOT_OPENID', member_role: 'admin', allow_proactive_msg: true })
    getGroupMember.mockResolvedValueOnce({ member_openid: 'MEM_1', username: '张三', member_role: 'member' })

    const kickOk = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_KICK', userId: 'MEM_1' }),
    })
    expect(kickOk.status).toBe(200)
    expect(await kickOk.json()).toEqual({
      success: true,
      data: { ok: true, userId: 'MEM_1', permanent: false },
    })
    expect(kickGuildMember).toHaveBeenCalledWith('GRP_KICK', 'MEM_1', false)
    const { messages: afterKick1 } = await runtime.store.listMessages('qq:1905402647', 'GRP_KICK')
    expect(afterKick1).toHaveLength(1)
    expect(afterKick1[0].elements).toEqual([{ type: 'system', text: '已将 张三 移出群聊' }])
    expect(sseBroadcastSpy).toHaveBeenCalledWith(expect.objectContaining({ type: 'message' }))

    // 2) Group owner kicks member with permanent: true -> 200 + blacklist system msg
    getBotGroupState.mockResolvedValueOnce({ member_openid: 'BOT_OPENID', member_role: 'owner' })
    getGroupMember.mockResolvedValueOnce({ member_openid: 'MEM_2', username: '李四', member_role: 'member' })

    const kickPerm = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_KICK', userId: 'MEM_2', permanent: true }),
    })
    expect(kickPerm.status).toBe(200)
    expect(await kickPerm.json()).toEqual({
      success: true,
      data: { ok: true, userId: 'MEM_2', permanent: true },
    })
    expect(kickGuildMember).toHaveBeenLastCalledWith('GRP_KICK', 'MEM_2', true)
    const { messages: afterKick2 } = await runtime.store.listMessages('qq:1905402647', 'GRP_KICK')
    expect(afterKick2).toHaveLength(2)
    expect(afterKick2.some(m => m.elements[0]?.type === 'system' && m.elements[0].text === '已将 李四 移出群聊（并拒绝再次加群）')).toBe(true)
    expect((await runtime.store.getConversation('qq:1905402647', 'GRP_KICK'))?.lastMsgPreview).toBe('已将 李四 移出群聊（并拒绝再次加群）')

    // 3) Group non-admin -> 403
    getBotGroupState.mockResolvedValueOnce({ member_openid: 'BOT_OPENID', member_role: 'member' })
    const nonAdmin = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_KICK', userId: 'MEM_1' }),
    })
    expect(nonAdmin.status).toBe(403)

    // 4) Group admin trying to kick owner or another admin -> 403
    getBotGroupState.mockResolvedValueOnce({ member_openid: 'BOT_OPENID', member_role: 'admin' })
    getGroupMember.mockResolvedValueOnce({ member_openid: 'OWNER_1', username: '群主', member_role: 'owner' })
    const adminVsOwner = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_KICK', userId: 'OWNER_1' }),
    })
    expect(adminVsOwner.status).toBe(403)

    getBotGroupState.mockResolvedValueOnce({ member_openid: 'BOT_OPENID', member_role: 'admin' })
    getGroupMember.mockResolvedValueOnce({ member_openid: 'ADMIN_2', username: '其他管理', member_role: 'admin' })
    const adminVsAdmin = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_KICK', userId: 'ADMIN_2' }),
    })
    expect(adminVsAdmin.status).toBe(403)

    // 5) Guild admin kick -> 200 (forces permanent: false)
    await runtime.store.upsertConversation({
      key: 'qq:1905402647::qqguild:CH_KICK',
      botSid: 'qq:1905402647',
      channelId: 'qqguild:CH_KICK',
      scope: 'guild_channel',
      peerId: 'CH_KICK',
      guildId: 'qqguild:G_KICK',
      name: '踢人频道',
      remark: '',
      avatar: '',
      pinned: false,
      unreadCount: 0,
      lastMsgTime: 1000,
      lastMsgPreview: '',
      source: 'guild_sync',
    })

    getGuildMember.mockImplementation(async (_gid: string, uid: string) => {
      if (uid === 'BOT_G_ID') return { roles: ['1', '2'], user: { id: 'BOT_G_ID' } }
      if (uid === 'U_G_OWNER') return { roles: ['4'], nick: '频道主', user: { id: uid } }
      return { roles: ['1'], nick: '频道成员', user: { id: uid, username: 'member' } }
    })

    const guildKickOk = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'qqguild:CH_KICK', userId: 'qqguild:U_TARGET', permanent: true }),
    })
    expect(guildKickOk.status).toBe(200)
    expect(await guildKickOk.json()).toEqual({
      success: true,
      data: { ok: true, userId: 'qqguild:U_TARGET', permanent: false },
    })
    expect(kickGuildMember).toHaveBeenLastCalledWith('qqguild:G_KICK', 'qqguild:U_TARGET', false)
    const { messages: guildKickMsgs } = await runtime.store.listMessages('qq:1905402647', 'qqguild:CH_KICK')
    expect(guildKickMsgs[0].elements).toEqual([{ type: 'system', text: '已将 频道成员 移出频道' }])

    // 5b) Guild admin vs guild owner -> 403
    const guildAdminVsOwner = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'qqguild:CH_KICK', userId: 'qqguild:U_G_OWNER' }),
    })
    expect(guildAdminVsOwner.status).toBe(403)

    // 5c) Guild non-admin -> 403
    getGuildMember.mockImplementationOnce(async () => ({ roles: ['1'], user: { id: 'BOT_G_ID' } }))
    const guildNonAdmin = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'qqguild:CH_KICK', userId: 'qqguild:U_TARGET' }),
    })
    expect(guildNonAdmin.status).toBe(403)

    // 5d) Guild channel missing conv.guildId falls back to qq.guild.getChannel(peerId) and persists guildId
    await runtime.store.upsertConversation({
      key: 'qq:1905402647::qqguild:CH_KICK_NO_GID',
      botSid: 'qq:1905402647',
      channelId: 'qqguild:CH_KICK_NO_GID',
      scope: 'guild_channel',
      peerId: 'CH_KICK_NO_GID',
      name: '未同步踢人子频道',
      remark: '',
      avatar: '',
      pinned: false,
      unreadCount: 0,
      lastMsgTime: 1000,
      lastMsgPreview: '',
      source: 'manual',
    })
    getGuildChannelRaw.mockResolvedValueOnce({ id: 'CH_KICK_NO_GID', guild_id: 'G_KICK_RESOLVED', name: '恢复的踢人子频道' })

    const fallbackKick = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'qqguild:CH_KICK_NO_GID', userId: 'qqguild:U_TARGET' }),
    })
    expect(fallbackKick.status).toBe(200)
    expect(getGuildChannelRaw).toHaveBeenCalledWith('CH_KICK_NO_GID')
    expect(kickGuildMember).toHaveBeenLastCalledWith('qqguild:G_KICK_RESOLVED', 'qqguild:U_TARGET', false)
    expect((await runtime.store.getConversation('qq:1905402647', 'qqguild:CH_KICK_NO_GID'))?.guildId).toBe('qqguild:G_KICK_RESOLVED')

    // 6) Validation errors: C2C -> 400, self-kick (bot.selfId, group member_openid, guild bot id) -> 400
    const c2cRes = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'private:U1', userId: 'U1' }),
    })
    expect(c2cRes.status).toBe(400)

    const selfAppIdRes = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_KICK', userId: '1905402647' }),
    })
    expect(selfAppIdRes.status).toBe(400)

    getBotGroupState.mockResolvedValueOnce({ member_openid: 'BOT_OPENID', member_role: 'admin' })
    const selfOpenidRes = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'GRP_KICK', userId: 'BOT_OPENID' }),
    })
    expect(selfOpenidRes.status).toBe(400)

    const selfGuildRes = await http.request(`${API_PREFIX}/chats/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botSid: 'qq:1905402647', channelId: 'qqguild:CH_KICK', userId: 'qqguild:BOT_G_ID' }),
    })
    expect(selfGuildRes.status).toBe(400)
  })
})
