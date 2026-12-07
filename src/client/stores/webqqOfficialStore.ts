import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import {
  conversationKey,
  type CreateChatRequest,
  type KickMemberResponse,
  type MuteMemberResponse,
  type OfficialBotInfo,
  type OfficialConversation,
  type OfficialGuildSummary,
  type OfficialMember,
  type OfficialMessage,
  type OfficialNotification,
  type OfficialSSEEvent,
  type PatchChatRequest,
  type SendMessageRequest,
} from '../../shared/types'
import {
  clearMessages as apiClearMessages,
  clearNotifications as apiClearNotifications,
  createChat as apiCreateChat,
  deleteChat as apiDeleteChat,
  fetchBots as apiFetchBots,
  fetchChatInfo as apiFetchChatInfo,
  fetchChatMembers as apiFetchChatMembers,
  fetchChats as apiFetchChats,
  fetchMessages as apiFetchMessages,
  fetchNotifications as apiFetchNotifications,
  kickMember as apiKickMember,
  markNotificationsRead as apiMarkNotificationsRead,
  muteMember as apiMuteMember,
  patchChat as apiPatchChat,
  reactMessage as apiReactMessage,
  recallMessage as apiRecallMessage,
  sendMessage as apiSendMessage,
  syncGuilds as apiSyncGuilds,
  updateContactAlias as apiUpdateContactAlias,
} from '../utils/api'

export type SidebarTab = 'recent' | 'group' | 'c2c' | 'guild' | 'notifications'

export interface MembersMeta {
  source: 'api' | 'observed' | 'mixed'
  apiError?: string
  loading?: boolean
}

const STORAGE_KEY = 'webqq-official-ui'
const BOT_STATE_TTL_MS = 2 * 60_000

let botGeneration = 0

function shouldRefreshBotState(conv: OfficialConversation | undefined): boolean {
  if (!conv) return false
  if (conv.scope !== 'group' && conv.scope !== 'guild_channel') return false
  if (!conv.botState?.memberRole) return true
  if (!conv.botState.updatedAt) return true
  return Date.now() - conv.botState.updatedAt > BOT_STATE_TTL_MS
}

export function sortConversations(list: OfficialConversation[]): OfficialConversation[] {
  return [...list].sort((a, b) => {
    const pinDiff = Number(!!b.pinned) - Number(!!a.pinned)
    if (pinDiff !== 0) return pinDiff
    const timeDiff = (b.lastMsgTime || 0) - (a.lastMsgTime || 0)
    if (timeDiff !== 0) return timeDiff
    const nameA = a.remark || a.name || a.peerId
    const nameB = b.remark || b.name || b.peerId
    return nameA.localeCompare(nameB, 'zh-CN')
  })
}

function upsertConversationList(
  list: OfficialConversation[],
  incoming: OfficialConversation,
): OfficialConversation[] {
  if (incoming.hidden) {
    return list.filter(item => item.channelId !== incoming.channelId)
  }
  const exists = list.some(item => item.channelId === incoming.channelId)
  const next = exists
    ? list.map(item => (item.channelId === incoming.channelId ? { ...item, ...incoming } : item))
    : [incoming, ...list]
  return sortConversations(next)
}

function mergeMessages(existing: OfficialMessage[], incoming: OfficialMessage[]): OfficialMessage[] {
  const map = new Map<string, OfficialMessage>()
  const byMsgId = new Map<string, string>()

  const add = (msg: OfficialMessage) => {
    if (msg.msgId && byMsgId.has(msg.msgId)) {
      const prevKey = byMsgId.get(msg.msgId)!
      map.delete(prevKey)
    }
    const key = msg.id || msg.msgId
    map.set(key, msg)
    if (msg.msgId) byMsgId.set(msg.msgId, key)
  }

  for (const m of existing) add(m)
  for (const m of incoming) add(m)

  return Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp)
}

function pickActiveBotSid(bots: OfficialBotInfo[], preferred: string | null): string | null {
  if (preferred && bots.some(b => b.sid === preferred)) return preferred
  const online = bots.find(b => b.status === 1)
  return online?.sid ?? bots[0]?.sid ?? null
}

const safeStorage = createJSONStorage(() => {
  if (typeof localStorage === 'undefined') {
    const mem = new Map<string, string>()
    return {
      getItem: (name: string) => mem.get(name) ?? null,
      setItem: (name: string, value: string) => { mem.set(name, value) },
      removeItem: (name: string) => { mem.delete(name) },
    }
  }
  return localStorage
})

export interface WebQQOfficialState {
  bots: OfficialBotInfo[]
  botsLoading: boolean
  botsError: string | null
  activeBotSid: string | null

  conversations: OfficialConversation[]
  guilds: OfficialGuildSummary[]
  chatsLoading: boolean
  chatsError: string | null
  syncingGuilds: boolean

  activeTab: SidebarTab
  searchQuery: string
  selectedChannelId: string | null
  selectedChannelByBot: Record<string, string | null>
  showInfoPanel: boolean

  messagesByChannel: Record<string, OfficialMessage[]>
  hasMoreByChannel: Record<string, boolean>
  loadingMessages: boolean
  loadingMoreMessages: boolean
  sending: boolean

  membersByChannel: Record<string, OfficialMember[]>
  membersMetaByChannel: Record<string, MembersMeta>

  notifications: OfficialNotification[]
  unreadNotifications: number
  notificationsLoading: boolean

  sseConnected: boolean

  // UI setters
  setActiveTab: (tab: SidebarTab) => void
  setSearchQuery: (query: string) => void
  setShowInfoPanel: (show: boolean) => void
  setSSEConnected: (connected: boolean) => void

  // Bot & Chat actions
  loadBots: () => Promise<OfficialBotInfo[]>
  setActiveBot: (botSid: string | null) => Promise<void>
  loadChats: (botSid?: string) => Promise<void>
  syncGuilds: () => Promise<void>
  selectConversation: (channelId: string | null) => Promise<void>
  addConversation: (req: Omit<CreateChatRequest, 'botSid'>) => Promise<OfficialConversation>
  updateConversation: (patch: Omit<PatchChatRequest, 'botSid'>) => Promise<OfficialConversation>
  removeConversation: (channelId: string) => Promise<void>
  refreshChatInfo: (channelId?: string) => Promise<void>
  loadMembers: (channelId?: string) => Promise<void>
  updateMemberAlias: (userId: string, remark: string, channelId?: string) => Promise<void>
  muteMember: (channelId: string, userId: string, durationSeconds: number) => Promise<MuteMemberResponse>
  kickMember: (channelId: string, userId: string, permanent?: boolean) => Promise<KickMemberResponse>

  // Message actions
  loadMessages: (channelId: string, options?: { loadMore?: boolean }) => Promise<void>
  sendMessage: (req: Omit<SendMessageRequest, 'botSid' | 'channelId'>) => Promise<void>
  recallMessage: (msg: OfficialMessage) => Promise<void>
  toggleReaction: (msg: OfficialMessage, emojiType: number, emojiId: string, add: boolean) => Promise<void>
  clearChatHistory: (channelId: string) => Promise<void>

  // Notification actions
  loadNotifications: (botSid?: string) => Promise<void>
  markNotificationRead: (id?: string) => Promise<void>
  clearNotifications: () => Promise<void>

  // Real-time SSE handler
  handleSSEEvent: (event: OfficialSSEEvent) => void
}

export const useWebQQOfficialStore = create<WebQQOfficialState>()(
  persist(
    (set, get) => ({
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

      setActiveTab: (tab) => set({ activeTab: tab }),
      setSearchQuery: (query) => set({ searchQuery: query }),
      setShowInfoPanel: (show) => set({ showInfoPanel: show }),
      setSSEConnected: (connected) => set({ sseConnected: connected }),

      loadBots: async () => {
        set({ botsLoading: true, botsError: null })
        try {
          const bots = await apiFetchBots()
          const current = get().activeBotSid
          const nextBotSid = pickActiveBotSid(bots, current)
          const botChanged = nextBotSid !== current
          const nextSelected = nextBotSid
            ? (get().selectedChannelByBot[nextBotSid] ?? null)
            : null
          set({
            bots,
            botsLoading: false,
            activeBotSid: nextBotSid,
            ...(botChanged ? { selectedChannelId: nextSelected } : {}),
          })
          if (nextBotSid) {
            await Promise.all([
              get().loadChats(nextBotSid),
              get().loadNotifications(nextBotSid),
            ])
            const selected = get().selectedChannelId
            if (selected && get().activeBotSid === nextBotSid) {
              const target = get().conversations.find(c => c.channelId === selected)
              if (target) {
                void get().loadMessages(selected)
                if (shouldRefreshBotState(target)) {
                  void get().refreshChatInfo(selected).catch(() => { /* ignore */ })
                }
              } else {
                set({ selectedChannelId: null })
              }
            }
          }
          return bots
        } catch (err) {
          set({
            botsLoading: false,
            botsError: err instanceof Error ? err.message : '获取官方机器人列表失败',
          })
          return []
        }
      },

      setActiveBot: async (botSid) => {
        const prev = get().activeBotSid
        if (botSid === prev && get().conversations.length > 0) return
        botGeneration++
        const rememberedChannel = botSid ? (get().selectedChannelByBot[botSid] ?? null) : null
        set({
          activeBotSid: botSid,
          selectedChannelId: rememberedChannel,
          conversations: [],
          guilds: [],
          notifications: [],
          unreadNotifications: 0,
          chatsError: null,
        })
        if (!botSid) return
        await Promise.all([
          get().loadChats(botSid),
          get().loadNotifications(botSid),
        ])
        const selected = get().selectedChannelId
        if (selected && get().activeBotSid === botSid) {
          const target = get().conversations.find(c => c.channelId === selected)
          if (target) {
            await get().loadMessages(selected)
            if (shouldRefreshBotState(target)) {
              void get().refreshChatInfo(selected).catch(() => { /* ignore */ })
            }
          } else {
            set({ selectedChannelId: null })
          }
        }
      },

      loadChats: async (targetBotSid) => {
        const botSid = targetBotSid ?? get().activeBotSid
        if (!botSid) return
        const gen = botGeneration
        set({ chatsLoading: true, chatsError: null })
        try {
          const data = await apiFetchChats(botSid)
          if (gen !== botGeneration || get().activeBotSid !== botSid) return
          const visible = data.conversations.filter(c => !c.hidden)
          set({
            conversations: sortConversations(visible),
            guilds: data.guilds || [],
            chatsLoading: false,
          })
        } catch (err) {
          if (gen !== botGeneration || get().activeBotSid !== botSid) return
          set({
            chatsLoading: false,
            chatsError: err instanceof Error ? err.message : '加载会话列表失败',
          })
        }
      },

      syncGuilds: async () => {
        const botSid = get().activeBotSid
        if (!botSid || get().syncingGuilds) return
        const gen = botGeneration
        set({ syncingGuilds: true })
        try {
          const data = await apiSyncGuilds(botSid)
          if (gen !== botGeneration || get().activeBotSid !== botSid) return
          const visible = data.conversations.filter(c => !c.hidden)
          set({
            conversations: sortConversations(visible),
            guilds: data.guilds || [],
            syncingGuilds: false,
          })
        } catch (err) {
          if (gen === botGeneration) set({ syncingGuilds: false })
          throw err
        }
      },

      selectConversation: async (channelId) => {
        const botSid = get().activeBotSid
        if (!botSid) {
          set({ selectedChannelId: null })
          return
        }
        set((state) => ({
          selectedChannelId: channelId,
          selectedChannelByBot: { ...state.selectedChannelByBot, [botSid]: channelId },
        }))
        if (!channelId) return

        const target = get().conversations.find(c => c.channelId === channelId)
        if (target && target.unreadCount > 0) {
          set((state) => ({
            conversations: state.conversations.map(c =>
              c.channelId === channelId ? { ...c, unreadCount: 0 } : c,
            ),
          }))
          void apiPatchChat({ botSid, channelId, unreadCount: 0 }).catch(() => { /* ignore */ })
        }

        if (shouldRefreshBotState(target)) {
          void get().refreshChatInfo(channelId).catch(() => { /* ignore */ })
        }

        await get().loadMessages(channelId)
        if (get().showInfoPanel) {
          void get().loadMembers(channelId)
        }
      },

      addConversation: async (req) => {
        const botSid = get().activeBotSid
        if (!botSid) throw new Error('未选择官方机器人')
        const created = await apiCreateChat({ ...req, botSid })
        set((state) => ({
          conversations: upsertConversationList(state.conversations, created),
        }))
        return created
      },

      updateConversation: async (patch) => {
        const botSid = get().activeBotSid
        if (!botSid) throw new Error('未选择官方机器人')
        const updated = await apiPatchChat({ ...patch, botSid })
        set((state) => ({
          conversations: upsertConversationList(state.conversations, updated),
        }))
        return updated
      },

      removeConversation: async (channelId) => {
        const botSid = get().activeBotSid
        if (!botSid) return
        await apiDeleteChat(botSid, channelId)
        const key = conversationKey(botSid, channelId)
        set((state) => {
          const { [key]: _m, ...restMessages } = state.messagesByChannel
          const { [key]: _h, ...restHasMore } = state.hasMoreByChannel
          const { [key]: _mem, ...restMembers } = state.membersByChannel
          const { [key]: _meta, ...restMeta } = state.membersMetaByChannel
          const nextSelected = state.selectedChannelId === channelId ? null : state.selectedChannelId
          return {
            conversations: state.conversations.filter(c => c.channelId !== channelId),
            selectedChannelId: nextSelected,
            selectedChannelByBot: { ...state.selectedChannelByBot, [botSid]: nextSelected },
            messagesByChannel: restMessages,
            hasMoreByChannel: restHasMore,
            membersByChannel: restMembers,
            membersMetaByChannel: restMeta,
          }
        })
      },

      refreshChatInfo: async (targetChannelId) => {
        const botSid = get().activeBotSid
        const channelId = targetChannelId ?? get().selectedChannelId
        if (!botSid || !channelId) return
        const gen = botGeneration
        const info = await apiFetchChatInfo(botSid, channelId)
        if (!info?.conversation) return
        if (gen !== botGeneration || get().activeBotSid !== botSid) return
        const merged: OfficialConversation = {
          ...info.conversation,
          botState: info.botState ?? info.conversation.botState,
          passiveWindow: info.passiveWindow ?? info.conversation.passiveWindow,
        }
        set((state) => ({
          conversations: upsertConversationList(state.conversations, merged),
        }))
      },

      loadMembers: async (targetChannelId) => {
        const botSid = get().activeBotSid
        const channelId = targetChannelId ?? get().selectedChannelId
        if (!botSid || !channelId) return
        const gen = botGeneration
        const key = conversationKey(botSid, channelId)
        set((state) => ({
          membersMetaByChannel: {
            ...state.membersMetaByChannel,
            [key]: {
              source: state.membersMetaByChannel[key]?.source ?? 'observed',
              apiError: state.membersMetaByChannel[key]?.apiError,
              loading: true,
            },
          },
        }))
        try {
          const res = await apiFetchChatMembers(botSid, channelId)
          if (gen !== botGeneration || get().activeBotSid !== botSid) return
          set((state) => ({
            membersByChannel: { ...state.membersByChannel, [key]: res.members },
            membersMetaByChannel: {
              ...state.membersMetaByChannel,
              [key]: { source: res.source, apiError: res.apiError, loading: false },
            },
          }))
        } catch (err) {
          if (gen !== botGeneration || get().activeBotSid !== botSid) return
          set((state) => ({
            membersMetaByChannel: {
              ...state.membersMetaByChannel,
              [key]: {
                source: state.membersMetaByChannel[key]?.source ?? 'observed',
                apiError: err instanceof Error ? err.message : '加载成员列表失败',
                loading: false,
              },
            },
          }))
        }
      },

      updateMemberAlias: async (userId, remark, targetChannelId) => {
        const botSid = get().activeBotSid
        if (!botSid) throw new Error('未选择官方机器人')
        await apiUpdateContactAlias({ botSid, userId, remark })
        const channelId = targetChannelId ?? get().selectedChannelId
        set((state) => {
          const nextMembers = { ...state.membersByChannel }
          if (channelId) {
            const key = conversationKey(botSid, channelId)
            const list = nextMembers[key]
            if (list) {
              nextMembers[key] = list.map(m => (m.userId === userId ? { ...m, remark } : m))
            }
          }
          // Also reflect updated senderName on cached messages for that user
          const nextMessages = { ...state.messagesByChannel }
          if (channelId && remark.trim()) {
            const key = conversationKey(botSid, channelId)
            const msgs = nextMessages[key]
            if (msgs) {
              nextMessages[key] = msgs.map(m =>
                !m.isSelf && m.senderId === userId ? { ...m, senderName: remark.trim() } : m,
              )
            }
          }
          return { membersByChannel: nextMembers, messagesByChannel: nextMessages }
        })
      },

      muteMember: async (channelId, userId, durationSeconds) => {
        const botSid = get().activeBotSid
        if (!botSid) throw new Error('未选择官方机器人')
        return apiMuteMember({ botSid, channelId, userId, durationSeconds })
      },

      kickMember: async (channelId, userId, permanent) => {
        const botSid = get().activeBotSid
        if (!botSid) throw new Error('未选择官方机器人')
        const res = await apiKickMember({ botSid, channelId, userId, permanent })
        const key = conversationKey(botSid, channelId)
        set((state) => {
          const list = state.membersByChannel[key]
          if (!list) return state
          return {
            membersByChannel: {
              ...state.membersByChannel,
              [key]: list.filter(m => m.userId !== userId),
            },
          }
        })
        return res
      },

      loadMessages: async (channelId, options) => {
        const botSid = get().activeBotSid
        if (!botSid) return
        const gen = botGeneration
        const key = conversationKey(botSid, channelId)
        const loadMore = !!options?.loadMore
        const existing = get().messagesByChannel[key] || []
        const beforeTs = loadMore && existing.length > 0 ? existing[0].timestamp : undefined

        if (loadMore) set({ loadingMoreMessages: true })
        else set({ loadingMessages: true })

        try {
          const data = await apiFetchMessages(botSid, channelId, { beforeTs, limit: 50 })
          if (gen !== botGeneration || get().activeBotSid !== botSid) return

          set((state) => {
            const current = state.messagesByChannel[key] || []
            const merged = loadMore
              ? mergeMessages(data.messages, current)
              : mergeMessages(current, data.messages)
            return {
              messagesByChannel: { ...state.messagesByChannel, [key]: merged },
              hasMoreByChannel: { ...state.hasMoreByChannel, [key]: data.hasMore },
              conversations: state.conversations.map(c =>
                c.channelId === channelId && data.passiveWindow
                  ? { ...c, passiveWindow: data.passiveWindow }
                  : c,
              ),
              loadingMessages: false,
              loadingMoreMessages: false,
            }
          })
        } catch (err) {
          if (gen !== botGeneration || get().activeBotSid !== botSid) return
          set({ loadingMessages: false, loadingMoreMessages: false })
          throw err
        }
      },

      sendMessage: async (req) => {
        const botSid = get().activeBotSid
        const channelId = get().selectedChannelId
        if (!botSid || !channelId) throw new Error('请先选择一个会话')
        set({ sending: true })
        try {
          const res = await apiSendMessage({ ...req, botSid, channelId })
          const key = conversationKey(botSid, channelId)
          set((state) => {
            const existing = state.messagesByChannel[key] || []
            const merged = mergeMessages(existing, res.messages)
            const nextConv: OfficialConversation = {
              ...res.conversation,
              passiveWindow: res.passiveWindow ?? res.conversation.passiveWindow,
              unreadCount: 0,
            }
            return {
              messagesByChannel: { ...state.messagesByChannel, [key]: merged },
              conversations: upsertConversationList(state.conversations, nextConv),
              sending: false,
            }
          })
        } catch (err) {
          set({ sending: false })
          throw err
        }
      },

      recallMessage: async (msg) => {
        await apiRecallMessage({
          botSid: msg.botSid,
          channelId: msg.channelId,
          msgId: msg.msgId,
        })
        const key = conversationKey(msg.botSid, msg.channelId)
        set((state) => {
          const list = state.messagesByChannel[key]
          if (!list) return state
          return {
            messagesByChannel: {
              ...state.messagesByChannel,
              [key]: list.map(m => (m.msgId === msg.msgId ? { ...m, recalled: true } : m)),
            },
          }
        })
      },

      toggleReaction: async (msg, emojiType, emojiId, add) => {
        await apiReactMessage({
          botSid: msg.botSid,
          channelId: msg.channelId,
          msgId: msg.msgId,
          emojiType,
          emojiId,
          action: add ? 'add' : 'remove',
        })
        const key = conversationKey(msg.botSid, msg.channelId)
        set((state) => {
          const list = state.messagesByChannel[key]
          if (!list) return state
          return {
            messagesByChannel: {
              ...state.messagesByChannel,
              [key]: list.map((m) => {
                if (m.msgId !== msg.msgId) return m
                const reactions = [...(m.reactions ?? [])]
                const idx = reactions.findIndex(r => r.emojiType === emojiType && r.emojiId === emojiId)
                if (add) {
                  if (idx >= 0) {
                    reactions[idx] = { ...reactions[idx], count: reactions[idx].count + (reactions[idx].me ? 0 : 1), me: true }
                  } else {
                    reactions.push({ emojiType, emojiId, count: 1, me: true })
                  }
                } else if (idx >= 0) {
                  const nextCount = reactions[idx].count - 1
                  if (nextCount <= 0) reactions.splice(idx, 1)
                  else reactions[idx] = { ...reactions[idx], count: nextCount, me: false }
                }
                return { ...m, reactions }
              }),
            },
          }
        })
      },

      clearChatHistory: async (channelId) => {
        const botSid = get().activeBotSid
        if (!botSid) return
        await apiClearMessages({ botSid, channelId })
        const key = conversationKey(botSid, channelId)
        set((state) => ({
          messagesByChannel: { ...state.messagesByChannel, [key]: [] },
          hasMoreByChannel: { ...state.hasMoreByChannel, [key]: false },
          conversations: state.conversations.map(c =>
            c.channelId === channelId ? { ...c, lastMsgPreview: '', unreadCount: 0 } : c,
          ),
        }))
      },

      loadNotifications: async (targetBotSid) => {
        const botSid = targetBotSid ?? get().activeBotSid
        if (!botSid) return
        const gen = botGeneration
        set({ notificationsLoading: true })
        try {
          const data = await apiFetchNotifications(botSid, 100)
          if (gen !== botGeneration || get().activeBotSid !== botSid) return
          set({
            notifications: data.notifications,
            unreadNotifications: data.unreadCount,
            notificationsLoading: false,
          })
        } catch {
          if (gen === botGeneration) set({ notificationsLoading: false })
        }
      },

      markNotificationRead: async (id) => {
        const botSid = get().activeBotSid
        if (!botSid) return
        await apiMarkNotificationsRead({ botSid, id })
        set((state) => {
          const next = state.notifications.map(n => (!id || n.id === id ? { ...n, read: true } : n))
          const unread = next.filter(n => !n.read).length
          return { notifications: next, unreadNotifications: unread }
        })
      },

      clearNotifications: async () => {
        const botSid = get().activeBotSid
        if (!botSid) return
        await apiClearNotifications({ botSid })
        set({ notifications: [], unreadNotifications: 0 })
      },

      handleSSEEvent: (event) => {
        const state = get()
        switch (event.type) {
          case 'connected':
            set({ sseConnected: true })
            return

          case 'bots-changed': {
            const bots = event.data.bots || []
            const nextBotSid = pickActiveBotSid(bots, state.activeBotSid)
            const changed = nextBotSid !== state.activeBotSid
            set({ bots, activeBotSid: nextBotSid })
            if (changed && nextBotSid) {
              void get().setActiveBot(nextBotSid)
            }
            return
          }

          case 'message': {
            const { message, conversation, passiveWindow } = event.data
            const key = conversationKey(message.botSid, message.channelId)
            const isCurrentBot = message.botSid === state.activeBotSid
            const isCurrentChat = isCurrentBot && state.selectedChannelId === message.channelId

            const nextConv: OfficialConversation = {
              ...conversation,
              passiveWindow: passiveWindow ?? conversation.passiveWindow,
              unreadCount: isCurrentChat ? 0 : conversation.unreadCount,
            }

            if (isCurrentChat && !message.isSelf && conversation.unreadCount > 0) {
              void apiPatchChat({
                botSid: message.botSid,
                channelId: message.channelId,
                unreadCount: 0,
              }).catch(() => { /* ignore */ })
            }

            set((prev) => {
              const prevMsgs = prev.messagesByChannel[key]
              const shouldUpdateMsgs = prevMsgs !== undefined || isCurrentChat
              return {
                ...(shouldUpdateMsgs
                  ? {
                      messagesByChannel: {
                        ...prev.messagesByChannel,
                        [key]: mergeMessages(prevMsgs || [], [message]),
                      },
                    }
                  : {}),
                ...(isCurrentBot
                  ? { conversations: upsertConversationList(prev.conversations, nextConv) }
                  : {}),
              }
            })
            return
          }

          case 'message-recalled': {
            const { botSid, channelId, msgId } = event.data
            const key = conversationKey(botSid, channelId)
            set((prev) => {
              const list = prev.messagesByChannel[key]
              if (!list) return prev
              return {
                messagesByChannel: {
                  ...prev.messagesByChannel,
                  [key]: list.map(m => (m.msgId === msgId ? { ...m, recalled: true } : m)),
                },
              }
            })
            return
          }

          case 'message-reaction': {
            const { botSid, channelId, msgId, reactions } = event.data
            const key = conversationKey(botSid, channelId)
            set((prev) => {
              const list = prev.messagesByChannel[key]
              if (!list) return prev
              return {
                messagesByChannel: {
                  ...prev.messagesByChannel,
                  [key]: list.map(m => (m.msgId === msgId ? { ...m, reactions } : m)),
                },
              }
            })
            return
          }

          case 'conversation-updated': {
            const { conversation } = event.data
            if (conversation.botSid !== state.activeBotSid) return
            set((prev) => ({
              conversations: upsertConversationList(prev.conversations, conversation),
            }))
            return
          }

          case 'conversation-removed': {
            const { botSid, channelId } = event.data
            const key = conversationKey(botSid, channelId)
            set((prev) => {
              const { [key]: _m, ...restMessages } = prev.messagesByChannel
              const { [key]: _h, ...restHasMore } = prev.hasMoreByChannel
              const isCurrentBot = botSid === prev.activeBotSid
              const nextSelected = isCurrentBot && prev.selectedChannelId === channelId
                ? null
                : prev.selectedChannelId
              return {
                ...(isCurrentBot
                  ? {
                      conversations: prev.conversations.filter(c => c.channelId !== channelId),
                      selectedChannelId: nextSelected,
                    }
                  : {}),
                messagesByChannel: restMessages,
                hasMoreByChannel: restHasMore,
              }
            })
            return
          }

          case 'notification': {
            const { notification, unreadCount } = event.data
            if (notification.botSid !== state.activeBotSid) return
            set((prev) => {
              const deduped = prev.notifications.filter(n => n.id !== notification.id)
              return {
                notifications: [notification, ...deduped].slice(0, 200),
                unreadNotifications: unreadCount,
              }
            })
            return
          }

          case 'passive-updated': {
            const { botSid, channelId, passiveWindow } = event.data
            if (botSid !== state.activeBotSid) return
            set((prev) => ({
              conversations: prev.conversations.map(c =>
                c.channelId === channelId ? { ...c, passiveWindow } : c,
              ),
            }))
            return
          }
        }
      },
    }),
    {
      name: STORAGE_KEY,
      storage: safeStorage,
      partialize: (state) => ({
        activeBotSid: state.activeBotSid,
        activeTab: state.activeTab,
        showInfoPanel: state.showInfoPanel,
        selectedChannelByBot: state.selectedChannelByBot,
      }),
    },
  ),
)
