import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArrowDown,
  ArrowLeft,
  Clock,
  Copy,
  Hash,
  Loader2,
  Maximize2,
  MessageSquareDashed,
  PanelRight,
  Radio,
  RefreshCw,
  Users,
} from 'lucide-react'
import type {
  OfficialBotInfo,
  OfficialConversation,
  OfficialMember,
  OfficialMessage,
  OfficialScope,
  PassiveTargetItem,
  PassiveWindowState,
  SendMessageRequest,
  UploadedMedia,
} from '../../../shared/types'
import { showToast } from '../../context'
import { markScrolling } from '../../utils/scrollbar'
import {
  formatMsgTime,
  recvSettingLabel,
  scopeLabel,
  shortId,
} from '../../utils/format'
import {
  commandUnavailable,
  executeQQCommand,
  messageInSession,
} from '../../utils/qqMarkdownActions'
import {
  MarkdownActionsContext,
  type OfficialMarkdownActions,
} from '../message/MarkdownElement'
import { MessageBubble } from '../message/MessageBubble'
import {
  MessageRenderContext,
  type MessageRenderContextValue,
} from '../message/MessageElements'
import { formatMuteDuration, KickDialog, MuteDialog, RawMessageJsonDialog } from './ChatDialogs'
import { ChatInput, type ChatInputRef } from './ChatInput'
import {
  AvatarContextMenu,
  GuildReactionPickerModal,
  MessageContextMenu,
} from './ContextMenus'

export interface ChatWindowProps {
  bot: OfficialBotInfo
  conversation: OfficialConversation
  messages: OfficialMessage[]
  hasMore: boolean
  loading: boolean
  sending: boolean
  passiveWindow?: PassiveWindowState
  members: OfficialMember[]
  showInfoPanel: boolean
  isMobile?: boolean
  isFullscreen?: boolean
  fullscreenButton?: boolean
  onBack?: () => void
  onToggleInfoPanel: () => void
  onToggleFullscreen?: () => void
  onLoadMore: () => Promise<void>
  onSend: (req: Omit<SendMessageRequest, 'botSid' | 'channelId'>) => Promise<void>
  onUpload: (file: File, kind?: UploadedMedia['kind']) => Promise<UploadedMedia>
  onRecall: (msg: OfficialMessage) => Promise<void>
  onReaction: (msg: OfficialMessage, emojiType: number, emojiId: string, add: boolean) => Promise<void>
  onMuteMember?: (userId: string, userName: string, durationSeconds: number) => Promise<void>
  onKickMember?: (userId: string, userName: string, permanent: boolean) => Promise<void>
  onRefreshInfo: () => Promise<void>
  onPreviewImage: (url: string, allUrls?: string[]) => void
  onPreviewVideo: (url: string) => void
  onCopyText: (text: string, label?: string) => void
  mediaProxyUrl: (url: string, opts?: { local?: string; transcode?: 'wav' }) => string
}

type TimelineItem =
  | { kind: 'divider'; id: string; label: string }
  | { kind: 'message'; id: string; message: OfficialMessage }

const EXPIRY_MARGIN_MS = 5_000
const DIVIDER_GAP_MS = 5 * 60_000

function normalizeTsMs(ts: number): number {
  if (!Number.isFinite(ts) || ts <= 0) return 0
  return ts < 1e12 ? ts * 1000 : ts
}

function formatTimerMMSS(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00'
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(totalSec / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function compactRecvSetting(setting?: string): string {
  switch (setting) {
    case 'only_mention':
      return '仅@'
    case 'all':
      return '全部'
    case 'mention_and_context':
      return '@+上下文'
    default:
      return recvSettingLabel(setting)
  }
}

function peerIdCopyLabel(scope: OfficialScope): string {
  switch (scope) {
    case 'group':
      return 'group_openid'
    case 'c2c':
      return 'openid'
    case 'guild_channel':
      return 'channel_id'
    case 'guild_dm':
      return '私信频道 ID'
  }
}

const HeaderAvatar: React.FC<{ conversation: OfficialConversation }> = ({ conversation }) => {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [conversation.avatar, conversation.key])

  const displayName = conversation.remark || conversation.name || conversation.peerId
  const initial = Array.from(displayName.trim())[0]?.toUpperCase() || '?'

  if (!conversation.avatar || failed) {
    return (
      <div className="w-9 h-9 md:w-10 md:h-10 r-capsule shrink-0 bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-ring)] flex items-center justify-center font-semibold text-sm select-none">
        {conversation.scope === 'guild_channel' ? (
          <Hash size={17} />
        ) : conversation.scope === 'group' ? (
          <Users size={17} />
        ) : (
          initial
        )}
      </div>
    )
  }

  return (
    <img
      src={conversation.avatar}
      alt={displayName}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-9 h-9 md:w-10 md:h-10 r-capsule object-cover shrink-0 bg-theme-item"
    />
  )
}

export const ChatWindow: React.FC<ChatWindowProps> = ({
  bot,
  conversation,
  messages,
  hasMore,
  loading,
  sending,
  passiveWindow,
  members,
  showInfoPanel,
  isMobile = false,
  isFullscreen = false,
  fullscreenButton = false,
  onBack,
  onToggleInfoPanel,
  onToggleFullscreen,
  onLoadMore,
  onSend,
  onUpload,
  onRecall,
  onReaction,
  onMuteMember,
  onKickMember,
  onRefreshInfo,
  onPreviewImage,
  onPreviewVideo,
  onCopyText,
  mediaProxyUrl,
}) => {
  const chatWindowRef = useRef<HTMLDivElement>(null)
  const parentRef = useRef<HTMLDivElement>(null)
  const topSentinelRef = useRef<HTMLDivElement>(null)
  const chatInputRef = useRef<ChatInputRef>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const footRef = useRef<HTMLDivElement>(null)

  const [chrome, setChrome] = useState({ head: 60, foot: 120 })
  const [now, setNow] = useState(() => Date.now())
  const [refreshingInfo, setRefreshingInfo] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [showScrollToBottom, setShowScrollToBottom] = useState(false)
  const [unreadWhileScrolled, setUnreadWhileScrolled] = useState(0)
  const [highlightMsgId, setHighlightMsgId] = useState<string | null>(null)

  const [quoteMsg, setQuoteMsg] = useState<OfficialMessage | null>(null)
  const [pinnedPassiveMsgId, setPinnedPassiveMsgId] = useState<string | null>(null)

  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    message: OfficialMessage
  } | null>(null)
  const [avatarMenu, setAvatarMenu] = useState<{
    x: number
    y: number
    message: OfficialMessage
    displayName: string
  } | null>(null)
  const [reactionPickerMsg, setReactionPickerMsg] = useState<OfficialMessage | null>(null)
  const [inspectJsonMsg, setInspectJsonMsg] = useState<OfficialMessage | null>(null)
  const [muteTarget, setMuteTarget] = useState<{ userId: string; userName: string } | null>(null)
  const [muting, setMuting] = useState(false)
  const [kickTarget, setKickTarget] = useState<{ userId: string; userName: string } | null>(null)
  const [kicking, setKicking] = useState(false)

  const shouldStickBottomRef = useRef(true)
  const isScrollReadyRef = useRef(false)
  const isLoadingMoreRef = useRef(false)
  const prevConvKeyRef = useRef<string>(conversation.key)
  const prevMessageCountRef = useRef<number>(messages.length)
  const prevLastMsgIdRef = useRef<string | undefined>(messages[messages.length - 1]?.id)
  const prependAnchorMsgIdRef = useRef<string | null>(null)
  const highlightTimerRef = useRef<number | null>(null)

  const hasTickingTargets = Boolean(
    passiveWindow?.available ||
      (passiveWindow?.expiresAt && passiveWindow.expiresAt > Date.now()) ||
      (passiveWindow?.recentTargets && passiveWindow.recentTargets.length > 0),
  )

  useEffect(() => {
    setNow(Date.now())
    if (!hasTickingTargets) return
    const timer = window.setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [hasTickingTargets, conversation.key, passiveWindow?.expiresAt, passiveWindow?.lastMsgId])

  const livePassive = useMemo(() => {
    const targets = passiveWindow?.recentTargets ?? []
    const activeTarget = targets.find(
      (item) =>
        item.expiresAt - now > EXPIRY_MARGIN_MS &&
        (item.maxCount === null || item.usedCount < item.maxCount),
    )

    if (activeTarget) {
      const remainingMs = Math.max(0, activeTarget.expiresAt - now)
      const remainingCount =
        activeTarget.maxCount === null
          ? null
          : Math.max(0, activeTarget.maxCount - activeTarget.usedCount)
      return {
        available: true,
        remainingMs,
        remainingCount,
        target: activeTarget,
      }
    }

    if (
      passiveWindow?.available &&
      passiveWindow.expiresAt &&
      passiveWindow.expiresAt - now > EXPIRY_MARGIN_MS &&
      (passiveWindow.remainingCount === null || passiveWindow.remainingCount > 0)
    ) {
      return {
        available: true,
        remainingMs: Math.max(0, passiveWindow.expiresAt - now),
        remainingCount: passiveWindow.remainingCount,
        target: undefined,
      }
    }

    return {
      available: false,
      remainingMs: 0,
      remainingCount: passiveWindow?.maxCount === null ? null : 0,
      target: undefined,
    }
  }, [passiveWindow, now])

  const activePassiveByMsgId = useMemo(() => {
    const map = new Map<string, PassiveTargetItem>()
    for (const item of passiveWindow?.recentTargets ?? []) {
      if (
        item.expiresAt - now > EXPIRY_MARGIN_MS &&
        (item.maxCount === null || item.usedCount < item.maxCount)
      ) {
        map.set(item.msgId, item)
      }
    }
    return map
  }, [passiveWindow?.recentTargets, now])

  const memberMap = useMemo(() => {
    const map = new Map<string, OfficialMember>()
    for (const m of members) {
      map.set(m.userId, m)
    }
    return map
  }, [members])

  const resolveMemberName = useCallback(
    (userId: string, fallback?: string): string => {
      const m = memberMap.get(userId)
      if (m) return m.remark || m.name || fallback || shortId(userId)
      return fallback || shortId(userId)
    },
    [memberMap],
  )

  const sortedMessages = useMemo(() => {
    const seen = new Set<string>()
    const deduped: OfficialMessage[] = []
    for (const msg of messages) {
      const key = msg.id || msg.msgId
      if (!key || seen.has(key)) continue
      seen.add(key)
      deduped.push(msg)
    }
    deduped.sort((a, b) => normalizeTsMs(a.timestamp) - normalizeTsMs(b.timestamp))
    return deduped
  }, [messages])

  const timelineItems = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = []
    let prevTs = 0
    let prevDay = ''
    for (const msg of sortedMessages) {
      const ts = normalizeTsMs(msg.timestamp)
      const dayKey = ts ? new Date(ts).toDateString() : ''
      if (ts && (items.length === 0 || dayKey !== prevDay || ts - prevTs >= DIVIDER_GAP_MS)) {
        const label = formatMsgTime(ts)
        if (label) {
          items.push({ kind: 'divider', id: `div_${msg.id}_${ts}`, label })
        }
        prevDay = dayKey
      }
      prevTs = ts || prevTs
      items.push({ kind: 'message', id: msg.id || msg.msgId, message: msg })
    }
    return items
  }, [sortedMessages])

  const allImageUrls = useMemo(() => {
    const urls: string[] = []
    for (const msg of sortedMessages) {
      for (const el of msg.elements || []) {
        if (el.type === 'image') {
          const resolved = mediaProxyUrl(el.url, el.localFile ? { local: el.localFile } : undefined)
          if (resolved) urls.push(resolved)
        }
      }
    }
    return urls
  }, [sortedMessages, mediaProxyUrl])

  const virtualizer = useVirtualizer({
    count: timelineItems.length,
    getScrollElement: () => parentRef.current,
    getItemKey: (index) => timelineItems[index]?.id ?? index,
    estimateSize: (index) => (timelineItems[index]?.kind === 'divider' ? 32 : 84),
    overscan: 6,
  })

  useLayoutEffect(() => {
    const measure = () => {
      setChrome({
        head: headRef.current?.offsetHeight ?? 60,
        foot: footRef.current?.offsetHeight ?? 120,
      })
    }
    const ro = new ResizeObserver(measure)
    if (headRef.current) ro.observe(headRef.current)
    if (footRef.current) ro.observe(footRef.current)
    measure()
    return () => ro.disconnect()
  }, [conversation.key])

  const scrollToBottom = useCallback(() => {
    const total = timelineItems.length
    if (total > 0) {
      virtualizer.scrollToIndex(total - 1, { align: 'end' })
    }
    const el = parentRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
    shouldStickBottomRef.current = true
    setShowScrollToBottom(false)
    setUnreadWhileScrolled(0)
  }, [timelineItems.length, virtualizer])

  useEffect(() => {
    if (prevConvKeyRef.current !== conversation.key) {
      prevConvKeyRef.current = conversation.key
      setQuoteMsg(null)
      setPinnedPassiveMsgId(null)
      setContextMenu(null)
      setAvatarMenu(null)
      setReactionPickerMsg(null)
      setInspectJsonMsg(null)
      setMuteTarget(null)
      setMuting(false)
      setKickTarget(null)
      setKicking(false)
      setHighlightMsgId(null)
      setUnreadWhileScrolled(0)
      setShowScrollToBottom(false)
      shouldStickBottomRef.current = true
      isScrollReadyRef.current = false
      prependAnchorMsgIdRef.current = null
      prevMessageCountRef.current = 0
      prevLastMsgIdRef.current = undefined
    }
  }, [conversation.key])

  useEffect(() => {
    if (loading) return
    if (!isScrollReadyRef.current) {
      if (timelineItems.length === 0) {
        isScrollReadyRef.current = true
        return
      }
      let frames = 0
      let raf = 0
      const settle = () => {
        scrollToBottom()
        frames++
        if (frames >= 4) {
          isScrollReadyRef.current = true
          return
        }
        raf = requestAnimationFrame(settle)
      }
      raf = requestAnimationFrame(settle)
      return () => cancelAnimationFrame(raf)
    }
  }, [loading, conversation.key, timelineItems.length, scrollToBottom])

  useEffect(() => {
    const currentCount = sortedMessages.length
    const lastMsg = sortedMessages[currentCount - 1]
    const lastId = lastMsg?.id

    if (prependAnchorMsgIdRef.current && currentCount > prevMessageCountRef.current) {
      const anchorId = prependAnchorMsgIdRef.current
      prependAnchorMsgIdRef.current = null
      const idx = timelineItems.findIndex(
        (item) => item.kind === 'message' && (item.message.id === anchorId || item.message.msgId === anchorId),
      )
      if (idx !== -1) {
        virtualizer.scrollToIndex(idx, { align: 'start' })
      }
    } else if (
      isScrollReadyRef.current &&
      lastId &&
      lastId !== prevLastMsgIdRef.current &&
      currentCount >= prevMessageCountRef.current
    ) {
      if (shouldStickBottomRef.current || lastMsg?.isSelf) {
        requestAnimationFrame(() => scrollToBottom())
      } else {
        setUnreadWhileScrolled((c) => c + Math.max(1, currentCount - prevMessageCountRef.current))
      }
    }

    prevMessageCountRef.current = currentCount
    prevLastMsgIdRef.current = lastId
  }, [sortedMessages, timelineItems, virtualizer, scrollToBottom])

  const triggerLoadMore = useCallback(async () => {
    if (!hasMore || isLoadingMoreRef.current || loading || sortedMessages.length === 0) return
    isLoadingMoreRef.current = true
    setLoadingMore(true)
    prependAnchorMsgIdRef.current = sortedMessages[0]?.id ?? null
    try {
      await onLoadMore()
    } finally {
      isLoadingMoreRef.current = false
      setLoadingMore(false)
    }
  }, [hasMore, loading, sortedMessages, onLoadMore])

  useEffect(() => {
    const sentinel = topSentinelRef.current
    const container = parentRef.current
    if (!sentinel || !container || !hasMore) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries[0]?.isIntersecting &&
          isScrollReadyRef.current &&
          hasMore &&
          !isLoadingMoreRef.current &&
          !loading &&
          sortedMessages.length > 0
        ) {
          void triggerLoadMore()
        }
      },
      { root: container, rootMargin: '80px 0px 0px 0px', threshold: 0 },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, loading, sortedMessages.length, triggerLoadMore])

  const handleScroll = useCallback(() => {
    const container = parentRef.current
    if (!container) return
    markScrolling(container)
    if (sortedMessages.length === 0) return
    const distanceToBottom = container.scrollHeight - container.scrollTop - container.clientHeight
    const nearBottom = distanceToBottom < 100
    shouldStickBottomRef.current = nearBottom
    setShowScrollToBottom(!nearBottom)
    if (nearBottom && unreadWhileScrolled > 0) {
      setUnreadWhileScrolled(0)
    }
  }, [sortedMessages.length, unreadWhileScrolled])

  const scrollToMessage = useCallback(
    (msgId: string) => {
      const idx = timelineItems.findIndex(
        (item) =>
          item.kind === 'message' && (item.message.msgId === msgId || item.message.id === msgId),
      )
      if (idx === -1) return
      virtualizer.scrollToIndex(idx, { align: 'center' })
      const target = timelineItems[idx]
      if (target && target.kind === 'message') {
        setHighlightMsgId(target.message.id)
        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current)
        }
        highlightTimerRef.current = window.setTimeout(() => {
          setHighlightMsgId(null)
          highlightTimerRef.current = null
        }, 2000)
      }
    },
    [timelineItems, virtualizer],
  )

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
      }
    }
  }, [])

  const handleReplyQuote = useCallback(
    (msg: OfficialMessage) => {
      setQuoteMsg(msg)
      if (!msg.isSelf && msg.msgId && activePassiveByMsgId.has(msg.msgId)) {
        setPinnedPassiveMsgId(msg.msgId)
      }
      setTimeout(() => chatInputRef.current?.focus(), 30)
    },
    [activePassiveByMsgId],
  )

  const handleSelectPassiveOnly = useCallback((msg: OfficialMessage) => {
    if (!msg.msgId) return
    setPinnedPassiveMsgId(msg.msgId)
    setTimeout(() => chatInputRef.current?.focus(), 30)
  }, [])

  const handleMentionUser = useCallback((userId: string, name: string) => {
    chatInputRef.current?.insertAt({ userId, name })
    chatInputRef.current?.focus()
  }, [])

  const handleKeyboardInput = useCallback(
    (text: string, replyMessage?: OfficialMessage) => {
      if (replyMessage) handleReplyQuote(replyMessage)
      chatInputRef.current?.insertText(text)
      chatInputRef.current?.focus()
    },
    [handleReplyQuote],
  )

  const handleKeyboardSend = useCallback(
    async (text: string, replyMessage?: OfficialMessage) => {
      await chatInputRef.current?.sendCommand(text, replyMessage)
    },
    [],
  )

  const handleRefreshHeaderInfo = useCallback(async () => {
    if (refreshingInfo) return
    setRefreshingInfo(true)
    try {
      await onRefreshInfo()
    } finally {
      setRefreshingInfo(false)
    }
  }, [refreshingInfo, onRefreshInfo])

  const canModerateTarget = useCallback(
    (msg: OfficialMessage): boolean => {
      if (conversation.scope !== 'group' && conversation.scope !== 'guild_channel') return false
      if (msg.isSelf || !msg.senderId) return false
      if (msg.senderId === bot.appId || msg.senderId === bot.sid) return false
      const botRole = conversation.botState?.memberRole
      if (botRole !== 'owner' && botRole !== 'admin') return false
      const targetRole = memberMap.get(msg.senderId)?.role ?? msg.senderRole
      if (targetRole === 'owner') return false
      if (botRole === 'admin' && targetRole === 'admin') return false
      return true
    },
    [
      conversation.scope,
      conversation.botState?.memberRole,
      bot.appId,
      bot.sid,
      memberMap,
    ],
  )

  const handleConfirmMute = useCallback(
    async (durationSeconds: number) => {
      if (!muteTarget || !onMuteMember || muting) return
      setMuting(true)
      try {
        await onMuteMember(muteTarget.userId, muteTarget.userName, durationSeconds)
        showToast(
          durationSeconds === 0
            ? `已解除 ${muteTarget.userName} 的禁言`
            : `已禁言 ${muteTarget.userName}（${formatMuteDuration(durationSeconds)}）`,
          'success',
        )
        setMuteTarget(null)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '禁言操作失败', 'error')
      } finally {
        setMuting(false)
      }
    },
    [muteTarget, onMuteMember, muting],
  )

  const handleConfirmKick = useCallback(
    async (permanent: boolean) => {
      if (!kickTarget || !onKickMember || kicking) return
      setKicking(true)
      try {
        await onKickMember(kickTarget.userId, kickTarget.userName, permanent)
        const placeLabel = conversation.scope === 'group' ? '群聊' : '频道'
        showToast(
          `已将 ${kickTarget.userName} 移出${placeLabel}${
            conversation.scope === 'group' && permanent ? '（并加入黑名单）' : ''
          }`,
          'success',
        )
        setKickTarget(null)
      } catch (err) {
        showToast(err instanceof Error ? err.message : '移出操作失败', 'error')
      } finally {
        setKicking(false)
      }
    },
    [kickTarget, onKickMember, kicking, conversation.scope],
  )

  const sessionRef = useRef({ channelId: conversation.channelId, scope: conversation.scope })
  sessionRef.current = { channelId: conversation.channelId, scope: conversation.scope }

  const markdownActions = useMemo<OfficialMarkdownActions>(
    () => ({
      unavailable: (value, message) =>
        commandUnavailable(value, message, {
          channelId: conversation.channelId,
          scope: conversation.scope,
        }),
      command: async (value, message) => {
        const input = chatInputRef.current
        if (!input) throw new Error('当前无法输入消息')
        await executeQQCommand(value, message, {
          session: sessionRef.current,
          insertText: (text) => input.insertText(text),
          reply: (targetMsg) => handleReplyQuote(targetMsg),
          sendText: (text) => input.sendCommand(text, value.reference ? message : undefined),
        })
      },
      previewImage: (url) => onPreviewImage(url, allImageUrls.length > 0 ? allImageUrls : [url]),
      mentionName: (id) => {
        const member = memberMap.get(id)
        if (!member) return undefined
        return `@${member.remark || member.name || shortId(id)}`
      },
      mention: (id, message) => {
        if (!messageInSession(message, sessionRef.current)) return
        const name = resolveMemberName(id, shortId(id))
        handleMentionUser(id, name)
      },
      mediaProxyUrl: (url) => mediaProxyUrl(url),
    }),
    [
      conversation.channelId,
      conversation.scope,
      handleReplyQuote,
      onPreviewImage,
      allImageUrls,
      memberMap,
      resolveMemberName,
      handleMentionUser,
      mediaProxyUrl,
    ],
  )

  const messageRenderCtx = useMemo<MessageRenderContextValue>(
    () => ({
      mediaProxyUrl,
      onPreviewImage,
      onPreviewVideo,
      onCopyText,
      onScrollToMessage: scrollToMessage,
      onMentionUser:
        conversation.scope === 'group' || conversation.scope === 'guild_channel'
          ? handleMentionUser
          : undefined,
      resolveMemberName,
      onKeyboardInput: handleKeyboardInput,
      onKeyboardSend: handleKeyboardSend,
      allImageUrls,
    }),
    [
      mediaProxyUrl,
      onPreviewImage,
      onPreviewVideo,
      onCopyText,
      scrollToMessage,
      conversation.scope,
      handleMentionUser,
      resolveMemberName,
      handleKeyboardInput,
      handleKeyboardSend,
      allImageUrls,
    ],
  )

  const displayName = conversation.remark || conversation.name || shortId(conversation.peerId)
  const hasDistinctRemark = Boolean(
    conversation.remark && conversation.name && conversation.remark !== conversation.name,
  )

  const passiveTooltip = livePassive.available
    ? `当前处于被动回复有效窗口内：${
        livePassive.remainingCount === null
          ? '频道消息不限回复次数'
          : `剩余 ${livePassive.remainingCount} 次`
      }，剩余时间 ${formatTimerMMSS(livePassive.remainingMs)}`
    : '当前无有效被动回复窗口。官方 QQ 规则：群聊收到消息后 5 分钟内最多被动回复 5 次；私聊 60 分钟内最多 4 次；频道 5 分钟内不限次。窗口外发送将走主动发送配额。'

  return (
    <MessageRenderContext.Provider value={messageRenderCtx}>
      <MarkdownActionsContext.Provider value={markdownActions}>
        <div ref={chatWindowRef} className="flex flex-col h-full relative min-w-0">
          {/* Chat Header: in-flow on mobile so scrolled text never bleeds behind title, floating glass bar on desktop */}
          <div
            ref={headRef}
            className="relative shrink-0 md:absolute md:top-0 md:left-0 md:right-0 z-20 glass-bar hairline-b px-2 md:px-4 py-2 md:py-2.5 flex items-center justify-between gap-1.5 md:gap-2"
          >
            <div className="flex items-center gap-2 md:gap-2.5 min-w-0 flex-1">
              {isMobile && onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="p-1.5 -ml-0.5 text-theme-muted hover:text-theme hover:bg-theme-item r-inner transition-colors md:hidden cursor-pointer shrink-0"
                  title="返回会话列表"
                >
                  <ArrowLeft size={20} />
                </button>
              )}

              <HeaderAvatar conversation={conversation} />

              <div className="min-w-0 flex-1">
                {/* Top line: name + scope pill + peerId copy chip */}
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="font-semibold text-sm md:text-[15px] text-theme min-w-0 truncate max-w-full sm:max-w-[280px]"
                    title={hasDistinctRemark ? `${conversation.remark} (${conversation.name})` : displayName}
                  >
                    {displayName}
                  </span>
                  {hasDistinctRemark && (
                    <span className="hidden lg:inline text-xs text-theme-hint truncate max-w-[140px]">
                      ({conversation.name})
                    </span>
                  )}
                  <span className="text-[10px] leading-none px-1.5 py-0.5 r-capsule border border-theme-divider bg-theme-item text-theme-secondary font-medium whitespace-nowrap shrink-0">
                    {scopeLabel(conversation.scope)}
                  </span>
                  {conversation.guildName && (
                    <span
                      className="hidden sm:inline-block text-[11px] text-theme-hint truncate whitespace-nowrap max-w-[130px]"
                      title={`所属频道：${conversation.guildName}`}
                    >
                      {conversation.guildName}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(conversation.peerId, peerIdCopyLabel(conversation.scope))
                    }
                    className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 r-inner bg-theme-item hover:bg-theme-item-hover text-[11px] font-mono text-theme-hint hover:text-theme transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title={`点击复制 ${peerIdCopyLabel(conversation.scope)}: ${conversation.peerId}`}
                  >
                    <span>{shortId(conversation.peerId, 6, 4)}</span>
                    <Copy size={10} className="shrink-0" />
                  </button>
                </div>

                {/* Second line: Live passive window badge + Group botState pills */}
                <div className="flex items-center gap-1.5 mt-0.5 md:mt-1 min-w-0">
                  {livePassive.available ? (
                    <span
                      className="inline-flex items-center gap-1 md:gap-1.5 px-1.5 md:px-2 py-0.5 r-capsule text-[10px] md:text-[11px] font-medium whitespace-nowrap shrink-0 bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-ring)]"
                      title={passiveTooltip}
                    >
                      <span className="w-1.5 h-1.5 r-capsule bg-[var(--accent)] animate-pulse shrink-0" />
                      <span>
                        被动回复 ·{' '}
                        {livePassive.remainingCount === null
                          ? '不限次'
                          : `剩 ${livePassive.remainingCount} 次`}{' '}
                        ·{' '}
                        <span className="font-mono tnum">
                          {formatTimerMMSS(livePassive.remainingMs)}
                        </span>
                      </span>
                    </span>
                  ) : (
                    <span
                      className="inline-flex items-center gap-1 px-1.5 md:px-2 py-0.5 r-capsule text-[10px] md:text-[11px] font-medium whitespace-nowrap shrink-0 bg-theme-item text-theme-secondary border border-theme-divider"
                      title={passiveTooltip}
                    >
                      <Radio size={11} className="text-theme-muted shrink-0" />
                      <span>主动发送模式</span>
                    </span>
                  )}

                  {conversation.scope === 'group' && conversation.botState && (
                    <>
                      {conversation.botState.allowProactiveMsg !== undefined && (
                        <span
                          className="hidden sm:inline-flex items-center px-1.5 py-0.5 r-capsule text-[10px] font-medium whitespace-nowrap shrink-0 border border-theme-divider bg-theme-item text-theme-secondary"
                          title={
                            conversation.botState.allowProactiveMsg
                              ? '群设置允许机器人发送主动推送消息'
                              : '群设置关闭了主动推送，仅支持被动回复'
                          }
                        >
                          {conversation.botState.allowProactiveMsg ? '允许主动' : '仅被动'}
                        </span>
                      )}
                      {conversation.botState.recvMsgSetting && (
                        <span
                          className="hidden sm:inline-flex items-center px-1.5 py-0.5 r-capsule text-[10px] font-medium whitespace-nowrap shrink-0 bg-theme-item text-theme-secondary border border-theme-divider"
                          title={`群消息接收设置：${recvSettingLabel(conversation.botState.recvMsgSetting)}`}
                        >
                          {compactRecvSetting(conversation.botState.recvMsgSetting)}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Right header action buttons */}
            <div className="flex items-center gap-0.5 md:gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void handleRefreshHeaderInfo()}
                disabled={refreshingInfo}
                className="p-1.5 md:p-2 r-inner text-theme-muted hover:text-theme hover:bg-theme-item transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                title="刷新会话状态与群信息"
              >
                <RefreshCw
                  size={17}
                  className={refreshingInfo ? 'animate-spin text-[var(--accent)]' : ''}
                />
              </button>

              <button
                type="button"
                onClick={onToggleInfoPanel}
                className={`p-1.5 md:p-2 r-inner transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  showInfoPanel
                    ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'text-theme-muted hover:text-theme hover:bg-theme-item'
                }`}
                title={showInfoPanel ? '隐藏会话详情面板' : '查看会话详情与成员'}
              >
                <PanelRight size={18} />
              </button>

              {!isFullscreen && fullscreenButton && onToggleFullscreen && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="p-1.5 md:p-2 r-inner text-theme-muted hover:text-theme hover:bg-theme-item transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title="在新窗口全屏打开"
                >
                  <Maximize2 size={17} />
                </button>
              )}
            </div>
          </div>

          {/* Virtualized Message Scroll Area */}
          <div
            ref={parentRef}
            onScroll={handleScroll}
            className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-2.5 md:px-5 pt-3 pb-3 md:pt-[var(--chat-head-pad)] md:pb-[var(--chat-foot-pad)] webqq-official-scroll"
            style={{
              '--chat-head-pad': `${chrome.head + 14}px`,
              '--chat-foot-pad': `${chrome.foot + 14}px`,
            } as React.CSSProperties}
          >
            <div ref={topSentinelRef} className="h-1" />

            {hasMore && !loading && (
              <div className="flex justify-center py-2">
                {loadingMore ? (
                  <div className="inline-flex items-center gap-1.5 text-xs text-theme-hint">
                    <Loader2 size={14} className="animate-spin text-[var(--accent)]" />
                    <span>正在加载更早的消息…</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void triggerLoadMore()}
                    className="px-3 py-1 r-capsule text-xs text-theme-secondary hover:text-theme bg-theme-item hover:bg-theme-item-hover border border-theme-divider transition-colors cursor-pointer whitespace-nowrap"
                  >
                    加载更早的历史消息
                  </button>
                )}
              </div>
            )}

            {loading && timelineItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full gap-2 text-theme-hint">
                <Loader2 size={28} className="animate-spin text-[var(--accent)]" />
                <span className="text-xs">正在加载消息…</span>
              </div>
            ) : timelineItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full px-4 text-center">
                <div className="w-12 h-12 r-card bg-theme-item border border-theme-divider flex items-center justify-center text-theme-hint mb-3">
                  <MessageSquareDashed size={22} />
                </div>
                <div className="text-sm font-medium text-theme-secondary">暂无消息记录</div>
                <p className="text-xs text-theme-hint max-w-sm mt-1.5 leading-relaxed">
                  {conversation.scope === 'group' || conversation.scope === 'c2c'
                    ? 'QQ 开放平台暂不提供群聊与私聊的云端历史拉取接口，WebQQ官机版仅从启用后开始在本地记录新收发的消息。'
                    : '收到该频道消息或通过下方输入框发送第一条消息后，将在此实时显示。'}
                </p>
                {livePassive.available && (
                  <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 r-capsule text-xs bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-ring)] whitespace-nowrap">
                    <Clock size={12} className="shrink-0" />
                    <span>被动回复窗口已就绪，可直接回复</span>
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{
                  height: `${virtualizer.getTotalSize()}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {virtualizer.getVirtualItems().map((virtualRow) => {
                  const item = timelineItems[virtualRow.index]
                  if (!item) return null
                  return (
                    <div
                      key={virtualRow.key}
                      data-index={virtualRow.index}
                      ref={virtualizer.measureElement}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      className="py-1.5 box-border"
                    >
                      {item.kind === 'divider' ? (
                        <div className="flex justify-center py-1">
                          <span className="text-[11px] text-theme-hint fill-quiet px-2.5 py-0.5 r-capsule">
                            {item.label}
                          </span>
                        </div>
                      ) : (
                        <MessageBubble
                          message={item.message}
                          scope={conversation.scope}
                          allMessages={sortedMessages}
                          isHighlighted={highlightMsgId === item.message.id}
                          passiveTarget={activePassiveByMsgId.get(item.message.msgId)}
                          onContextMenu={(e, msg) =>
                            setContextMenu({ x: e.clientX, y: e.clientY, message: msg })
                          }
                          onAvatarContextMenu={(e, msg) =>
                            setAvatarMenu({
                              x: e.clientX,
                              y: e.clientY,
                              message: msg,
                              displayName: resolveMemberName(
                                msg.senderId,
                                msg.senderName || shortId(msg.senderId),
                              ),
                            })
                          }
                          onQuickReply={handleReplyQuote}
                          onQuickReactionPicker={
                            conversation.scope === 'guild_channel'
                              ? (_e, msg) => setReactionPickerMsg(msg)
                              : undefined
                          }
                          onToggleReaction={onReaction}
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Floating Scroll-to-Bottom Button */}
          {showScrollToBottom && (
            <button
              type="button"
              onClick={scrollToBottom}
              className="absolute right-3 md:right-4 h-8 px-2.5 glass glass-chrome glass-interactive r-capsule flex items-center gap-1 text-xs text-theme-secondary hover:text-theme transition-all z-20 cursor-pointer whitespace-nowrap shrink-0"
              style={{ bottom: chrome.foot + 14 }}
              title="滚动到底部"
            >
              {unreadWhileScrolled > 0 && (
                <span className="px-1.5 py-0.5 r-capsule gradient-primary text-white text-[10px] font-medium">
                  {unreadWhileScrolled} 条新消息
                </span>
              )}
              <ArrowDown size={14} className="shrink-0" />
            </button>
          )}

          {/* Composer: in-flow on mobile, floating glass bar on desktop */}
          <div ref={footRef} className="relative shrink-0 md:absolute md:bottom-0 md:left-0 md:right-0 z-30">
            <ChatInput
              ref={chatInputRef}
              botSid={bot.sid}
              conversation={conversation}
              members={members}
              passiveWindow={passiveWindow}
              now={now}
              sending={sending}
              isMobile={isMobile}
              quoteMsg={quoteMsg}
              pinnedPassiveMsgId={pinnedPassiveMsgId}
              onClearQuote={() => setQuoteMsg(null)}
              onPinPassiveMsgId={setPinnedPassiveMsgId}
              onSend={onSend}
              onUpload={onUpload}
              onPreviewImage={onPreviewImage}
              mediaProxyUrl={mediaProxyUrl}
            />
          </div>
        </div>

        {/* Message Right-Click Context Menu */}
        {contextMenu && (
          <MessageContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            message={contextMenu.message}
            scope={conversation.scope}
            passiveTarget={activePassiveByMsgId.get(contextMenu.message.msgId)}
            now={now}
            onClose={() => setContextMenu(null)}
            onReplyQuote={handleReplyQuote}
            onSelectPassiveOnly={handleSelectPassiveOnly}
            onCopyText={onCopyText}
            onRecall={onRecall}
            onQuickReaction={(msg, emojiType, emojiId) =>
              onReaction(msg, emojiType, emojiId, true)
            }
            onOpenReactionPicker={(msg) => setReactionPickerMsg(msg)}
            onInspectJson={(msg) => setInspectJsonMsg(msg)}
          />
        )}

        {/* Avatar Right-Click Context Menu */}
        {avatarMenu && (
          <AvatarContextMenu
            x={avatarMenu.x}
            y={avatarMenu.y}
            message={avatarMenu.message}
            displayName={avatarMenu.displayName}
            scope={conversation.scope}
            canSelectPassive={
              !avatarMenu.message.isSelf &&
              Boolean(activePassiveByMsgId.get(avatarMenu.message.msgId))
            }
            canMute={Boolean(onMuteMember) && canModerateTarget(avatarMenu.message)}
            canKick={Boolean(onKickMember) && canModerateTarget(avatarMenu.message)}
            kickLabel={conversation.scope === 'group' ? '踢出群聊' : '踢出频道'}
            onClose={() => setAvatarMenu(null)}
            onMention={handleMentionUser}
            onCopyUserId={(userId) => onCopyText(userId, '用户 ID')}
            onSelectPassiveOnly={handleSelectPassiveOnly}
            onMute={() =>
              setMuteTarget({
                userId: avatarMenu.message.senderId,
                userName: avatarMenu.displayName,
              })
            }
            onKick={() =>
              setKickTarget({
                userId: avatarMenu.message.senderId,
                userName: avatarMenu.displayName,
              })
            }
          />
        )}

        {/* Member Mute Dialog */}
        <MuteDialog
          open={Boolean(muteTarget)}
          targetName={muteTarget?.userName ?? ''}
          targetId={muteTarget?.userId}
          submitting={muting}
          onConfirm={handleConfirmMute}
          onClose={() => {
            if (!muting) setMuteTarget(null)
          }}
        />

        {/* Member Kick Confirm Dialog */}
        <KickDialog
          open={Boolean(kickTarget)}
          targetName={kickTarget?.userName ?? ''}
          targetId={kickTarget?.userId ?? ''}
          scope={conversation.scope}
          submitting={kicking}
          onConfirm={handleConfirmKick}
          onClose={() => {
            if (!kicking) setKickTarget(null)
          }}
        />

        {/* Guild Emoji Reaction Full Picker Modal */}
        {reactionPickerMsg && (
          <GuildReactionPickerModal
            message={reactionPickerMsg}
            accountKey={bot.sid}
            containerRef={chatWindowRef}
            onClose={() => setReactionPickerMsg(null)}
            onSelectReaction={(msg, emojiType, emojiId) =>
              onReaction(msg, emojiType, emojiId, true)
            }
          />
        )}

        {/* Raw JSON Inspector Modal */}
        <RawMessageJsonDialog
          message={inspectJsonMsg}
          onClose={() => setInspectJsonMsg(null)}
          onCopyText={onCopyText}
        />
      </MarkdownActionsContext.Provider>
    </MessageRenderContext.Provider>
  )
}

export default ChatWindow
