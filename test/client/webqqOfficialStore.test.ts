import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  conversationKey,
  type OfficialBotInfo,
  type OfficialConversation,
  type OfficialMessage,
  type OfficialNotification,
  type PassiveWindowState,
} from '../../src/shared/types'

const apiMock = vi.hoisted(() => ({
  fetchBots: vi.fn(),
  fetchChats: vi.fn(),
  createChat: vi.fn(),
  syncGuilds: vi.fn(),
  patchChat: vi.fn(),
  deleteChat: vi.fn(),
  fetchChatInfo: vi.fn(),
  fetchChatMembers: vi.fn(),
  updateContactAlias: vi.fn(),
  muteMember: vi.fn(),
  kickMember: vi.fn(),
  fetchMessages: vi.fn(),
  sendMessage: vi.fn(),
  recallMessage: vi.fn(),
  reactMessage: vi.fn(),
  clearMessages: vi.fn(),
  fetchNotifications: vi.fn(),
  markNotificationsRead: vi.fn(),
  clearNotifications: vi.fn(),
}))

vi.mock('../../src/client/utils/api', () => apiMock)

import { useWebQQOfficialStore } from '../../src/client/stores/webqqOfficialStore'

const BOT_A: OfficialBotInfo = {
  sid: 'qq:10001',
  appId: '10001',
  name: 'Bot Alpha',
  avatar: '',
  status: 1,
  features: ['message.markdown'],
}

const BOT_B: OfficialBotInfo = {
  sid: 'qq:20002',
  appId: '20002',
  name: 'Bot Beta',
  avatar: '',
  status: 1,
  features: ['message.markdown'],
}

function makeConv(overrides: Partial<OfficialConversation> = {}): OfficialConversation {
  const botSid = overrides.botSid ?? BOT_A.sid
  const channelId = overrides.channelId ?? 'group_open_1'
  return {
    key: conversationKey(botSid, channelId),
    botSid,
    channelId,
    scope: 'group',
    peerId: channelId,
    name: '测试群',
    remark: '',
    avatar: '',
    pinned: false,
    unreadCount: 0,
    lastMsgTime: 1000,
    lastMsgPreview: 'hello',
    source: 'event',
    ...overrides,
  }
}

function makeMsg(overrides: Partial<OfficialMessage> = {}): OfficialMessage {
  return {
    id: overrides.id ?? 'row_1',
    msgId: overrides.msgId ?? 'msg_1',
    botSid: overrides.botSid ?? BOT_A.sid,
    channelId: overrides.channelId ?? 'group_open_1',
    scope: 'group',
    senderId: 'user_1',
    senderName: 'Alice',
    senderAvatar: '',
    isSelf: false,
    timestamp: 2000,
    content: 'hi',
    elements: [{ type: 'text', text: 'hi' }],
    recalled: false,
    ...overrides,
  }
}

function makePassive(available = true): PassiveWindowState {
  return {
    available,
    mode: available ? 'passive' : 'proactive',
    lastMsgId: available ? 'msg_1' : undefined,
    expiresAt: available ? Date.now() + 240_000 : undefined,
    usedCount: 0,
    maxCount: 5,
    remainingCount: available ? 5 : 0,
    recentTargets: [],
  }
}

describe('client/stores/webqqOfficialStore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useWebQQOfficialStore.setState({
      bots: [],
      botsLoading: false,
      botsError: null,
      activeBotSid: null,
      conversations: [],
      guilds: [],
      chatsLoading: false,
      chatsError: null,
      syncingGuilds: false,
      activeTab: 'recent',
      searchQuery: '',
      selectedChannelId: null,
      selectedChannelByBot: {},
      showInfoPanel: false,
      messagesByChannel: {},
      hasMoreByChannel: {},
      loadingMessages: false,
      loadingMoreMessages: false,
      sending: false,
      membersByChannel: {},
      membersMetaByChannel: {},
      notifications: [],
      unreadNotifications: 0,
      notificationsLoading: false,
      sseConnected: false,
    })

    apiMock.fetchBots.mockResolvedValue([BOT_A, BOT_B])
    apiMock.fetchChats.mockResolvedValue({ conversations: [makeConv()], guilds: [] })
    apiMock.fetchNotifications.mockResolvedValue({ notifications: [], unreadCount: 0 })
    apiMock.fetchMessages.mockResolvedValue({ messages: [makeMsg()], hasMore: false, passiveWindow: makePassive() })
    apiMock.fetchChatInfo.mockResolvedValue({
      conversation: makeConv({ botState: { memberRole: 'admin', updatedAt: Date.now() } }),
      botState: { memberRole: 'admin', updatedAt: Date.now() },
      passiveWindow: makePassive(),
    })
    apiMock.muteMember.mockResolvedValue({ ok: true, muted: true, durationSeconds: 600, userId: 'user_1' })
    apiMock.kickMember.mockResolvedValue({ ok: true, userId: 'user_1', permanent: false })
    apiMock.patchChat.mockImplementation(async (req) => makeConv({ ...req }))
  })

  it('loads bots, auto-selects active bot, and loads chats/notifications', async () => {
    await useWebQQOfficialStore.getState().loadBots()
    const state = useWebQQOfficialStore.getState()
    expect(state.bots).toHaveLength(2)
    expect(state.activeBotSid).toBe(BOT_A.sid)
    expect(state.conversations).toHaveLength(1)
    expect(apiMock.fetchChats).toHaveBeenCalledWith(BOT_A.sid)
    expect(apiMock.fetchNotifications).toHaveBeenCalledWith(BOT_A.sid, 100)
  })

  it('isolates SSE messages and notifications across multiple bots', async () => {
    await useWebQQOfficialStore.getState().loadBots()
    await useWebQQOfficialStore.getState().selectConversation('group_open_1')

    // Message for active Bot A -> updates conversation and appends message
    const incomingA = makeMsg({ id: 'row_2', msgId: 'msg_2', timestamp: 3000, content: 'new A' })
    const convA = makeConv({ lastMsgTime: 3000, lastMsgPreview: 'new A', unreadCount: 1 })
    useWebQQOfficialStore.getState().handleSSEEvent({
      type: 'message',
      data: { message: incomingA, conversation: convA, passiveWindow: makePassive(true) },
    })

    // Message for non-active Bot B -> must NOT pollute Bot A's conversation list
    const incomingB = makeMsg({
      id: 'row_b1',
      msgId: 'msg_b1',
      botSid: BOT_B.sid,
      channelId: 'group_open_b',
      timestamp: 4000,
      content: 'hello B',
    })
    const convB = makeConv({
      botSid: BOT_B.sid,
      channelId: 'group_open_b',
      name: 'Beta 群',
      lastMsgTime: 4000,
    })
    useWebQQOfficialStore.getState().handleSSEEvent({
      type: 'message',
      data: { message: incomingB, conversation: convB },
    })

    // Notification for Bot B -> ignored while Bot A is active
    const notifB: OfficialNotification = {
      id: 'n_b',
      botSid: BOT_B.sid,
      eventType: 'GROUP_ADD_ROBOT',
      title: 'Beta 进群',
      description: '',
      timestamp: 4000,
      read: false,
    }
    useWebQQOfficialStore.getState().handleSSEEvent({
      type: 'notification',
      data: { notification: notifB, unreadCount: 1 },
    })

    const state = useWebQQOfficialStore.getState()
    expect(state.conversations.map(c => c.channelId)).toEqual(['group_open_1'])
    // Currently selected chat clears unread count to 0
    expect(state.conversations[0].unreadCount).toBe(0)
    expect(apiMock.patchChat).toHaveBeenCalledWith({
      botSid: BOT_A.sid,
      channelId: 'group_open_1',
      unreadCount: 0,
    })
    const keyA = conversationKey(BOT_A.sid, 'group_open_1')
    expect(state.messagesByChannel[keyA].map(m => m.msgId)).toEqual(['msg_1', 'msg_2'])
    expect(state.notifications).toHaveLength(0)
  })

  it('handles recall, reaction, passive-updated, and conversation-removed SSE events', async () => {
    await useWebQQOfficialStore.getState().loadBots()
    await useWebQQOfficialStore.getState().selectConversation('group_open_1')
    const key = conversationKey(BOT_A.sid, 'group_open_1')

    useWebQQOfficialStore.getState().handleSSEEvent({
      type: 'message-reaction',
      data: {
        botSid: BOT_A.sid,
        channelId: 'group_open_1',
        msgId: 'msg_1',
        reactions: [{ emojiType: 1, emojiId: '76', count: 2, me: true }],
      },
    })
    expect(useWebQQOfficialStore.getState().messagesByChannel[key][0].reactions).toEqual([
      { emojiType: 1, emojiId: '76', count: 2, me: true },
    ])

    useWebQQOfficialStore.getState().handleSSEEvent({
      type: 'message-recalled',
      data: { botSid: BOT_A.sid, channelId: 'group_open_1', msgId: 'msg_1' },
    })
    expect(useWebQQOfficialStore.getState().messagesByChannel[key][0].recalled).toBe(true)

    useWebQQOfficialStore.getState().handleSSEEvent({
      type: 'passive-updated',
      data: { botSid: BOT_A.sid, channelId: 'group_open_1', passiveWindow: makePassive(false) },
    })
    expect(useWebQQOfficialStore.getState().conversations[0].passiveWindow?.available).toBe(false)

    useWebQQOfficialStore.getState().handleSSEEvent({
      type: 'conversation-removed',
      data: { botSid: BOT_A.sid, channelId: 'group_open_1' },
    })
    expect(useWebQQOfficialStore.getState().conversations).toHaveLength(0)
    expect(useWebQQOfficialStore.getState().selectedChannelId).toBeNull()
  })

  it('switches bots cleanly and keeps pinned conversations sorted first', async () => {
    const convNormal = makeConv({ botSid: BOT_B.sid, channelId: 'g_new', lastMsgTime: 5000, pinned: false })
    const convPinned = makeConv({ botSid: BOT_B.sid, channelId: 'g_pin', lastMsgTime: 1000, pinned: true })
    apiMock.fetchChats.mockResolvedValueOnce({ conversations: [makeConv()], guilds: [] })
    apiMock.fetchChats.mockResolvedValueOnce({ conversations: [convNormal, convPinned], guilds: [] })

    await useWebQQOfficialStore.getState().loadBots()
    await useWebQQOfficialStore.getState().setActiveBot(BOT_B.sid)

    const state = useWebQQOfficialStore.getState()
    expect(state.activeBotSid).toBe(BOT_B.sid)
    expect(state.conversations.map(c => c.channelId)).toEqual(['g_pin', 'g_new'])
  })

  it('auto-refreshes botState on selectConversation when missing or stale and exposes muteMember', async () => {
    const freshTs = Date.now()
    const staleTs = freshTs - 5 * 60_000
    const convMissing = makeConv({ channelId: 'group_missing', scope: 'group' })
    const convFresh = makeConv({
      channelId: 'group_fresh',
      scope: 'group',
      botState: { memberRole: 'owner', updatedAt: freshTs },
    })
    const convStaleGuild = makeConv({
      channelId: 'qqguild:ch_1',
      scope: 'guild_channel',
      peerId: 'ch_1',
      botState: { memberRole: 'member', updatedAt: staleTs },
    })
    const convC2C = makeConv({ channelId: 'private:u_1', scope: 'c2c', peerId: 'u_1' })

    apiMock.fetchChats.mockResolvedValueOnce({
      conversations: [convMissing, convFresh, convStaleGuild, convC2C],
      guilds: [],
    })
    apiMock.fetchChatInfo.mockImplementation(async (_botSid, channelId) => ({
      conversation: makeConv({
        channelId,
        scope: channelId.startsWith('qqguild:') ? 'guild_channel' : 'group',
        botState: { memberRole: 'admin', updatedAt: Date.now() },
      }),
      botState: { memberRole: 'admin', updatedAt: Date.now() },
      passiveWindow: makePassive(),
    }))

    await useWebQQOfficialStore.getState().loadBots()

    await useWebQQOfficialStore.getState().selectConversation('group_missing')
    expect(apiMock.fetchChatInfo).toHaveBeenCalledWith(BOT_A.sid, 'group_missing')

    apiMock.fetchChatInfo.mockClear()
    await useWebQQOfficialStore.getState().selectConversation('group_fresh')
    expect(apiMock.fetchChatInfo).not.toHaveBeenCalled()

    await useWebQQOfficialStore.getState().selectConversation('qqguild:ch_1')
    expect(apiMock.fetchChatInfo).toHaveBeenCalledWith(BOT_A.sid, 'qqguild:ch_1')

    apiMock.fetchChatInfo.mockClear()
    await useWebQQOfficialStore.getState().selectConversation('private:u_1')
    expect(apiMock.fetchChatInfo).not.toHaveBeenCalled()

    const res = await useWebQQOfficialStore.getState().muteMember('group_missing', 'user_1', 600)
    expect(apiMock.muteMember).toHaveBeenCalledWith({
      botSid: BOT_A.sid,
      channelId: 'group_missing',
      userId: 'user_1',
      durationSeconds: 600,
    })
    expect(res).toEqual({ ok: true, muted: true, durationSeconds: 600, userId: 'user_1' })
  })

  it('dispatches kickMember and evicts the kicked user from cached members', async () => {
    await useWebQQOfficialStore.getState().loadBots()
    const key = conversationKey(BOT_A.sid, 'group_open_1')
    useWebQQOfficialStore.setState({
      membersByChannel: {
        [key]: [
          { userId: 'user_1', name: 'Alice', avatar: '', role: 'member', source: 'api' },
          { userId: 'user_2', name: 'Bob', avatar: '', role: 'member', source: 'api' },
        ],
      },
    })
    apiMock.kickMember.mockResolvedValueOnce({ ok: true, userId: 'user_1', permanent: true })

    const res = await useWebQQOfficialStore.getState().kickMember('group_open_1', 'user_1', true)
    expect(apiMock.kickMember).toHaveBeenCalledWith({
      botSid: BOT_A.sid,
      channelId: 'group_open_1',
      userId: 'user_1',
      permanent: true,
    })
    expect(res).toEqual({ ok: true, userId: 'user_1', permanent: true })
    expect(useWebQQOfficialStore.getState().membersByChannel[key].map(m => m.userId)).toEqual(['user_2'])
  })
})
