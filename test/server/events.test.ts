import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from '@luckylillia-dev/plugin-sdk'
import { createTestApp, type TestApp } from '@luckylillia-dev/plugin-sdk/testing'
import { createOwnSendTracker, type OfficialRuntime } from '../../src/server/bots.js'
import { OfficialStore } from '../../src/server/db.js'
import { registerOfficialEvents } from '../../src/server/events.js'
import { RawPayloadCache } from '../../src/server/normalize.js'
import { PassiveTracker } from '../../src/server/passive.js'
import { SSEHub } from '../../src/server/sse.js'
import type { OfficialSSEEvent } from '../../src/shared/types.js'
import type { WebQQOfficialSettings } from '../../src/settings.js'
import { MemoryDatabase } from './mockDb.js'

describe('registerOfficialEvents', () => {
  let app: TestApp
  let runtime: OfficialRuntime
  let uploadDir: string
  let settings: WebQQOfficialSettings
  let broadcasts: OfficialSSEEvent[]

  beforeEach(async () => {
    app = await createTestApp()
    uploadDir = mkdtempSync(path.join(tmpdir(), 'webqq-official-events-'))
    settings = {
      autoHideSidebar: false,
      fullscreenButton: true,
      captureOtherPluginMessages: true,
      maxHistoryPerChat: 100,
    }
    broadcasts = []
    const sse = new SSEHub(0)
    vi.spyOn(sse, 'broadcast').mockImplementation((ev) => {
      broadcasts.push(ev)
    })
    const ownSend = createOwnSendTracker()
    runtime = {
      ctx: app.ctx,
      store: new OfficialStore(new MemoryDatabase()),
      passive: new PassiveTracker(),
      sse,
      rawCache: new RawPayloadCache(),
      uploadDir,
      getSettings: () => settings,
      beginOwnSend: ownSend.beginOwnSend,
      isOwnSend: ownSend.isOwnSend,
      guildsByBot: new Map(),
    }
    registerOfficialEvents(runtime)
  })

  afterEach(async () => {
    runtime.sse.dispose()
    await app.dispose()
    rmSync(uploadDir, { recursive: true, force: true })
  })

  it('correlates internal qq/* payload with message-created, enriches group metadata, and updates passive window', async () => {
    const getGroupInfo = vi.fn().mockResolvedValue({ group_openid: 'GRP_1', group_name: '测试官机群', group_member_num: 42 })
    const getBotGroupState = vi.fn().mockResolvedValue({
      member_openid: 'BOT_OPENID',
      joined_at: '2026-01-01T00:00:00Z',
      allow_proactive_msg: true,
      recv_msg_setting: 'all',
      member_role: 'admin',
    })
    const bot = app.bot({
      platform: 'qq',
      selfId: '1905402647',
      features: ['message.markdown', 'message.button'],
      internal: {
        group: { getGroupInfo, getBotGroupState },
      } as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>,
    })

    // Stage 1: raw internal event
    await bot.emit('internal', {
      _type: 'qq/group-at-message-create',
      _data: {
        id: 'MSG_101',
        group_openid: 'GRP_1',
        content: ' 语音测试',
        attachments: [
          {
            url: 'https://multimedia.nt.qq.com.cn/v.silk',
            voice_wav_url: 'https://multimedia.nt.qq.com.cn/v.wav',
            asr_refer_text: '打开空调',
            content_type: 'voice',
            filename: 'voice.silk',
            size: 2048,
          },
        ],
      },
    })

    // Stage 2: decoded message-created
    const msgContent = '<at id="1905402647"/> 语音测试<audio src="https://multimedia.nt.qq.com.cn/v.wav"/>'
    await bot.receive(msgContent, {
      guildId: 'GRP_1',
      channelId: 'GRP_1',
      userId: 'USER_OPENID_1',
      name: '小李',
      event: {
        message: { id: 'MSG_101', content: msgContent, created_at: Date.now() },
        referrer: { msg_id: 'MSG_101' },
      },
    })

    await vi.waitFor(async () => {
      const conv = await runtime.store.getConversation('qq:1905402647', 'GRP_1')
      expect(conv?.name).toBe('测试官机群')
      expect(conv?.memberCount).toBe(42)
      expect(conv?.botState?.allowProactiveMsg).toBe(true)
      expect(conv?.botState?.recvMsgSetting).toBe('all')
    })

    const { messages } = await runtime.store.listMessages('qq:1905402647', 'GRP_1')
    expect(messages).toHaveLength(1)
    expect(messages[0].msgId).toBe('MSG_101')
    expect(messages[0].elements.find(e => e.type === 'audio')).toMatchObject({
      type: 'audio',
      wavUrl: 'https://multimedia.nt.qq.com.cn/v.wav',
      asrText: '打开空调',
      size: 2048,
    })

    const passive = runtime.passive.getState('qq:1905402647', 'GRP_1', 'group')
    expect(passive.available).toBe(true)
    expect(passive.lastMsgId).toBe('MSG_101')
    expect(broadcasts.some(b => b.type === 'message')).toBe(true)
  })

  it('captures other plugins outgoing messages via bot/before-send without duplicating own sends', async () => {
    const bot = app.bot({ platform: 'qq', selfId: '1905402647' })

    // Other plugin sends a message
    await bot.sendMessage('GRP_2', [h.text('来自 AI 插件的回复')])
    await vi.waitFor(async () => {
      const { messages } = await runtime.store.listMessages('qq:1905402647', 'GRP_2')
      expect(messages).toHaveLength(1)
      expect(messages[0].sendMode).toBe('other_plugin')
      expect(messages[0].content).toBe('来自 AI 插件的回复')
    })

    // WebQQ官机版's own send should NOT be duplicated by bot/before-send
    const release = runtime.beginOwnSend('qq:1905402647', 'GRP_2')
    try {
      await bot.sendMessage('GRP_2', [h.text('来自 WebQQ 自身发送')])
    } finally {
      release()
    }
    const { messages } = await runtime.store.listMessages('qq:1905402647', 'GRP_2')
    expect(messages).toHaveLength(1)

    // Disabling captureOtherPluginMessages stops capturing
    settings.captureOtherPluginMessages = false
    await bot.sendMessage('GRP_2', [h.text('不该被记录')])
    expect((await runtime.store.listMessages('qq:1905402647', 'GRP_2')).messages).toHaveLength(1)

    // Even if getSettings() throws synchronously inside bot/before-send, sending still succeeds
    runtime.getSettings = () => {
      throw new Error('boom')
    }
    await expect(bot.sendMessage('GRP_2', [h.text('异常不阻断发送')])).resolves.toBeDefined()
    expect(bot.sent.some(m => m.content.includes('异常不阻断发送'))).toBe(true)
  })

  it('handles c2c-msg-receive/reject, friend-added, interaction/button, message-deleted, and reactions', async () => {
    const bot = app.bot({ platform: 'qq', selfId: '1905402647' })

    await bot.emit('internal', {
      _type: 'qq/c2c-msg-receive',
      _data: { openid: 'C2C_USER_1', timestamp: Math.floor(Date.now() / 1000) },
    })
    await vi.waitFor(async () => {
      const conv = await runtime.store.getConversation('qq:1905402647', 'private:C2C_USER_1')
      expect(conv?.botState?.allowProactiveMsg).toBe(true)
    })

    await bot.emit('interaction/button', {
      channel: { id: 'GRP_3', type: 0 },
      guild: { id: 'GRP_3' },
      user: { id: 'U_BTN', name: '点按钮的人' },
      button: { id: 'confirm', data: 'yes' },
      referrer: { event_id: 'EV_BTN_1' },
    })
    await vi.waitFor(() => {
      expect(runtime.passive.getState('qq:1905402647', 'GRP_3', 'group').lastEventId).toBe('EV_BTN_1')
    })

    // Guild message + reaction + deletion
    await bot.receive('guild hi', {
      guildId: 'qqguild:G1',
      channelId: 'qqguild:CH1',
      userId: 'qqguild:U1',
      event: { message: { id: 'qqguild:GM1', created_at: Date.now() } },
    })
    await vi.waitFor(async () => {
      expect(await runtime.store.getMessageByMsgId('qq:1905402647', 'qqguild:CH1', 'qqguild:GM1')).toBeDefined()
    })

    await bot.emit('reaction-added', {
      channel: { id: 'qqguild:CH1', type: 0 },
      guild: { id: 'qqguild:G1' },
      user: { id: 'qqguild:U2' },
      message: { id: 'qqguild:GM1', content: '1:4' },
    })
    await vi.waitFor(async () => {
      const m = await runtime.store.getMessageByMsgId('qq:1905402647', 'qqguild:CH1', 'qqguild:GM1')
      expect(m?.reactions).toEqual([{ emojiType: 1, emojiId: '4', count: 1 }])
    })

    await bot.emit('message-deleted', {
      channel: { id: 'qqguild:CH1', type: 0 },
      message: { id: 'qqguild:GM1' },
    })
    await vi.waitFor(async () => {
      const m = await runtime.store.getMessageByMsgId('qq:1905402647', 'qqguild:CH1', 'qqguild:GM1')
      expect(m?.recalled).toBe(true)
    })

    const { notifications } = await runtime.store.listNotifications('qq:1905402647')
    expect(notifications.length).toBeGreaterThanOrEqual(2)
  })
})
