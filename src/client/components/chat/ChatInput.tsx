import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  AtSign,
  ChevronDown,
  Clock,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  Paperclip,
  Radio,
  Reply,
  Send,
  Smile,
  X,
} from 'lucide-react'
import type {
  OfficialConversation,
  OfficialKeyboardRow,
  OfficialMember,
  OfficialMessage,
  PassiveTargetItem,
  PassiveWindowState,
  SendMessageRequest,
  SendMessageSegment,
  UploadedMedia,
} from '../../../shared/types'
import { showToast } from '../../context'
import { markScrolling } from '../../utils/scrollbar'
import { getFaceName } from '../../utils/faceData'
import { formatFileSize, shortId } from '../../utils/format'
import { EmojiPicker } from '../message/EmojiPicker'
import { getQuotePreviewText } from '../message/MessageElements'
import { ArkComposer, MarkdownComposer, validateArkJson } from './MarkdownComposer'
import { MentionPicker, type MentionSelection } from './MentionPicker'
import { RichInput, type MentionState, type RichInputItem, type RichInputRef } from './RichInput'

export type ComposerMode = 'normal' | 'markdown' | 'ark'

export interface ChatInputRef {
  insertAt: (target: { userId?: string; name: string; all?: boolean }) => void
  insertText: (text: string) => void
  focus: () => void
  sendCommand: (text: string, replyMessage?: OfficialMessage) => Promise<boolean>
}

export interface ChatInputProps {
  botSid: string
  conversation: OfficialConversation
  members: OfficialMember[]
  passiveWindow?: PassiveWindowState
  now: number
  sending: boolean
  isMobile?: boolean
  quoteMsg: OfficialMessage | null
  pinnedPassiveMsgId: string | null
  onClearQuote: () => void
  onPinPassiveMsgId: (msgId: string | null) => void
  onSend: (req: Omit<SendMessageRequest, 'botSid' | 'channelId'>) => Promise<void>
  onUpload: (file: File, kind?: UploadedMedia['kind']) => Promise<UploadedMedia>
  onPreviewImage: (url: string, allUrls?: string[]) => void
  mediaProxyUrl: (url: string, opts?: { local?: string; transcode?: 'wav' }) => string
}

const EXPIRY_MARGIN_MS = 5_000
const SHOW_ARK_COMPOSER = false

function formatTimerClock(ms: number): string {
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

function inferMediaKind(file: File): UploadedMedia['kind'] {
  const mime = (file.type || '').toLowerCase()
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) {
    return 'image'
  }
  if (mime.startsWith('video/') || ['mp4', 'mov', 'webm', 'mkv', 'avi'].includes(ext)) {
    return 'video'
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'silk', 'amr', 'ogg', 'flac', 'm4a', 'aac'].includes(ext)) {
    return 'audio'
  }
  return 'file'
}

function isTargetUsable(item: PassiveTargetItem, now: number): boolean {
  if (item.expiresAt - now <= EXPIRY_MARGIN_MS) return false
  if (item.maxCount !== null && item.usedCount >= item.maxCount) return false
  return true
}

export const ChatInput = forwardRef<ChatInputRef, ChatInputProps>(
  (
    {
      botSid,
      conversation,
      members,
      passiveWindow,
      now,
      sending,
      isMobile = false,
      quoteMsg,
      pinnedPassiveMsgId,
      onClearQuote,
      onPinPassiveMsgId,
      onSend,
      onUpload,
      onPreviewImage,
      mediaProxyUrl,
    },
    ref,
  ) => {
    const richInputRef = useRef<RichInputRef>(null)
    const imageInputRef = useRef<HTMLInputElement>(null)
    const videoInputRef = useRef<HTMLInputElement>(null)
    const audioInputRef = useRef<HTMLInputElement>(null)
    const fileInputRef = useRef<HTMLInputElement>(null)
    const emojiButtonRef = useRef<HTMLButtonElement>(null)
    const targetPickerRef = useRef<HTMLDivElement>(null)

    const [mode, setMode] = useState<ComposerMode>('normal')
    const effectiveMode: ComposerMode =
      mode === 'markdown'
        ? 'markdown'
        : SHOW_ARK_COMPOSER && mode === 'ark'
          ? 'ark'
          : 'normal'
    const [showEmojiPicker, setShowEmojiPicker] = useState(false)
    const [showTargetPicker, setShowTargetPicker] = useState(false)
    const [mentionState, setMentionState] = useState<MentionState>({ active: false, query: '' })
    const [hasNormalText, setHasNormalText] = useState(false)

    const [pendingMedia, setPendingMedia] = useState<UploadedMedia | null>(null)
    const [uploading, setUploading] = useState(false)

    const [markdownText, setMarkdownText] = useState('')
    const [keyboardRows, setKeyboardRows] = useState<OfficialKeyboardRow[]>([])
    const [arkJson, setArkJson] = useState('')

    const [forceProactive, setForceProactive] = useState(false)

    const isGuild = conversation.scope === 'guild_channel' || conversation.scope === 'guild_dm'
    const allowMention = conversation.scope === 'group' || conversation.scope === 'guild_channel'

    useEffect(() => {
      setPendingMedia(null)
      setShowEmojiPicker(false)
      setShowTargetPicker(false)
      setMentionState({ active: false, query: '' })
      setForceProactive(false)
    }, [conversation.key])

    useEffect(() => {
      if (!showTargetPicker) return
      const handleClickOutside = (e: MouseEvent) => {
        if (targetPickerRef.current && !targetPickerRef.current.contains(e.target as Node)) {
          setShowTargetPicker(false)
        }
      }
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [showTargetPicker])

    const usableTargets = useMemo(() => {
      const list = passiveWindow?.recentTargets ?? []
      return list.filter((item) => isTargetUsable(item, now))
    }, [passiveWindow?.recentTargets, now])

    const pinnedTarget = useMemo(() => {
      if (!pinnedPassiveMsgId) return undefined
      return usableTargets.find(
        (t) => t.msgId === pinnedPassiveMsgId || t.eventId === pinnedPassiveMsgId,
      )
    }, [pinnedPassiveMsgId, usableTargets])

    const effectivePassiveTarget = pinnedTarget ?? usableTargets[0]

    useEffect(() => {
      if (pinnedPassiveMsgId && !pinnedTarget) {
        onPinPassiveMsgId(null)
      }
    }, [pinnedPassiveMsgId, pinnedTarget, onPinPassiveMsgId])

    const handleUploadFile = useCallback(
      async (file: File, explicitKind?: UploadedMedia['kind']) => {
        const kind = explicitKind ?? inferMediaKind(file)
        if (isGuild && kind !== 'image') {
          showToast('QQ 频道暂仅支持发送图片附件，不支持视频/语音/文件', 'warning')
          return
        }

        const replacing = Boolean(pendingMedia)
        setUploading(true)
        try {
          const uploaded = await onUpload(file, kind)
          setPendingMedia(uploaded)
          if (replacing) {
            showToast('官机单条消息仅支持 1 个媒体附件，已替换为新文件', 'warning')
          }
        } catch {
          // onUpload already displays error toast
        } finally {
          setUploading(false)
        }
      },
      [isGuild, pendingMedia, onUpload],
    )

    const handleFileInputChange = (
      e: React.ChangeEvent<HTMLInputElement>,
      kind?: UploadedMedia['kind'],
    ) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (file) {
        void handleUploadFile(file, kind)
      }
    }

    const canSend = useMemo(() => {
      if (sending || uploading) return false
      if (effectiveMode === 'normal') {
        return hasNormalText || Boolean(pendingMedia)
      }
      if (effectiveMode === 'markdown') {
        const hasButtons = keyboardRows.some((r) => r.buttons.length > 0)
        return Boolean(markdownText.trim()) || hasButtons
      }
      return validateArkJson(arkJson).valid
    }, [sending, uploading, effectiveMode, hasNormalText, pendingMedia, markdownText, keyboardRows, arkJson])

    const handleSubmit = useCallback(async () => {
      if (!canSend) return

      const commonMeta: Pick<
        SendMessageRequest,
        'quoteMsgId' | 'passiveMsgId' | 'forceProactive'
      > = {
        ...(quoteMsg?.msgId ? { quoteMsgId: quoteMsg.msgId } : {}),
        ...(!forceProactive && effectivePassiveTarget
          ? { passiveMsgId: effectivePassiveTarget.msgId }
          : {}),
        ...(forceProactive ? { forceProactive: true } : {}),
      }

      try {
        if (effectiveMode === 'normal') {
          const items = richInputRef.current?.getContent() ?? []
          const segments: SendMessageSegment[] = []
          for (const item of items) {
            if (item.type === 'text' && item.content) {
              segments.push({ type: 'text', text: item.content })
            } else if (item.type === 'at') {
              segments.push({
                type: 'at',
                userId: item.userId,
                name: item.name,
                all: item.all,
              })
            } else if (item.type === 'face' && item.faceId !== undefined) {
              segments.push({
                type: 'face',
                id: String(item.faceId),
                name: getFaceName(item.faceId),
              })
            }
          }
          if (pendingMedia) {
            segments.push({
              type: pendingMedia.kind,
              filePath: pendingMedia.filePath,
              url: pendingMedia.previewUrl,
              filename: pendingMedia.filename,
            })
          }
          if (segments.length === 0) return

          await onSend({
            mode: 'normal',
            segments,
            ...commonMeta,
          })

          richInputRef.current?.clear()
          setHasNormalText(false)
          setPendingMedia(null)
          onClearQuote()
          setTimeout(() => richInputRef.current?.focus(), 0)
          return
        }

        if (effectiveMode === 'markdown') {
          const nonEmptyRows = keyboardRows.filter((r) => r.buttons.length > 0)
          await onSend({
            mode: 'markdown',
            markdown: markdownText,
            ...(nonEmptyRows.length > 0 ? { buttons: nonEmptyRows } : {}),
            ...commonMeta,
          })
          setMarkdownText('')
          setKeyboardRows([])
          onClearQuote()
          return
        }

        await onSend({
          mode: 'ark',
          arkJson,
          ...commonMeta,
        })
        onClearQuote()
      } catch {
        // Keep user draft intact on failure; parent already showed toast
      }
    }, [
      canSend,
      effectiveMode,
      quoteMsg,
      forceProactive,
      effectivePassiveTarget,
      pendingMedia,
      keyboardRows,
      markdownText,
      arkJson,
      onSend,
      onClearQuote,
    ])

    const sendCommandDirect = useCallback(
      async (text: string, replyMessage?: OfficialMessage): Promise<boolean> => {
        const trimmed = text.trim()
        if (!trimmed) return false
        const replyPassive =
          replyMessage &&
          usableTargets.find((t) => t.msgId === replyMessage.msgId)?.msgId
        const passiveId = replyPassive ?? effectivePassiveTarget?.msgId
        try {
          await onSend({
            mode: 'normal',
            segments: [{ type: 'text', text: trimmed }],
            ...(replyMessage?.msgId ? { quoteMsgId: replyMessage.msgId } : {}),
            ...(!forceProactive && passiveId ? { passiveMsgId: passiveId } : {}),
            ...(forceProactive ? { forceProactive: true } : {}),
          })
          return true
        } catch {
          return false
        }
      },
      [usableTargets, effectivePassiveTarget, forceProactive, onSend],
    )

    useImperativeHandle(
      ref,
      () => ({
        insertAt: (target) => {
          if (effectiveMode === 'markdown') {
            const tag = target.all
              ? '<qqbot-at-everyone /> '
              : target.userId
                ? `<qqbot-at-user id="${target.userId}" /> `
                : `@${target.name} `
            setMarkdownText((prev) => prev + tag)
            return
          }
          if (effectiveMode !== 'normal') setMode('normal')
          setTimeout(() => richInputRef.current?.insertAt(target), 0)
        },
        insertText: (text) => {
          if (effectiveMode === 'markdown') {
            setMarkdownText((prev) => prev + text)
            return
          }
          if (effectiveMode !== 'normal') setMode('normal')
          setTimeout(() => richInputRef.current?.insertText(text), 0)
        },
        focus: () => {
          if (effectiveMode === 'normal') richInputRef.current?.focus()
        },
        sendCommand: sendCommandDirect,
      }),
      [effectiveMode, sendCommandDirect],
    )

    const handleContentChange = useCallback((items: RichInputItem[]) => {
      const nonEmpty = items.some((item) =>
        item.type === 'text' ? Boolean(item.content?.trim()) : true,
      )
      setHasNormalText(nonEmpty)
    }, [])

    const handleMentionSelect = useCallback((sel: MentionSelection) => {
      richInputRef.current?.insertAt(sel)
    }, [])

    const passiveRemainingMs = effectivePassiveTarget
      ? Math.max(0, effectivePassiveTarget.expiresAt - now)
      : 0
    const passiveRemainingCount = effectivePassiveTarget
      ? effectivePassiveTarget.maxCount === null
        ? null
        : Math.max(0, effectivePassiveTarget.maxCount - effectivePassiveTarget.usedCount)
      : 0

    return (
      <div className="glass-bar hairline-t">
        {/* Reply & Passive Target Bar */}
        <div className="px-2.5 md:px-4 py-1 md:py-1.5 hairline-b fill-quiet flex items-center justify-between gap-1.5 md:gap-2 flex-wrap text-[11px] md:text-xs">
          <div className="flex items-center gap-1.5 md:gap-2 flex-wrap min-w-0 flex-1">
            {/* Quoted message chip */}
            {quoteMsg && (
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 r-inner bg-[var(--accent-soft)] border border-[var(--accent-ring)] text-theme max-w-full sm:max-w-[340px]">
                <Reply size={12} className="text-[var(--accent)] shrink-0" />
                <span className="truncate">
                  <span className="font-medium text-[var(--accent)]">
                    {quoteMsg.senderName || shortId(quoteMsg.senderId)}
                  </span>
                  <span className="text-theme-secondary">：{getQuotePreviewText(quoteMsg)}</span>
                </span>
                <button
                  type="button"
                  onClick={onClearQuote}
                  className="p-0.5 rounded hover:bg-theme-item-hover text-theme-hint hover:text-theme shrink-0 cursor-pointer"
                  title="取消引用"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            {/* Active / selected passive target chip */}
            {forceProactive ? (
              <span
                className="inline-flex items-center gap-1 px-1.5 md:px-2 py-0.5 r-inner whitespace-nowrap shrink-0 bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-ring)]"
                title="已开启强制主动发送，本次消息不会携带 msg_id，消耗官方主动推送额度"
              >
                <Radio size={12} className="shrink-0" />
                <span>强制主动<span className="hidden sm:inline">发送 · 不携带 msg_id</span></span>
              </span>
            ) : effectivePassiveTarget ? (
              <div ref={targetPickerRef} className="relative inline-flex items-center max-w-full">
                <button
                  type="button"
                  onClick={() => {
                    if (usableTargets.length > 1) setShowTargetPicker((v) => !v)
                  }}
                  className={`inline-flex items-center gap-1 px-1.5 md:px-2 py-0.5 r-inner whitespace-nowrap shrink-0 bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-ring)] ${
                    usableTargets.length > 1 ? 'cursor-pointer hover:brightness-110' : 'cursor-default'
                  }`}
                  title={
                    usableTargets.length > 1
                      ? '点击切换可用的被动回复目标消息'
                      : `被动回复目标：${effectivePassiveTarget.senderName}: ${effectivePassiveTarget.preview}`
                  }
                >
                  <Clock size={11} className="shrink-0" />
                  <span className="truncate max-w-[140px] sm:max-w-[200px]">
                    {pinnedTarget ? '已选' : '回复'}
                    <span className="hidden sm:inline font-mono"> {shortId(effectivePassiveTarget.msgId, 5, 4)}</span>
                  </span>
                  <span className="opacity-70">·</span>
                  <span>
                    {passiveRemainingCount === null ? '不限次' : `剩 ${passiveRemainingCount} 次`}
                  </span>
                  <span className="opacity-70">·</span>
                  <span className="font-mono tnum">
                    {formatTimerClock(passiveRemainingMs)}
                  </span>
                  {usableTargets.length > 1 && <ChevronDown size={12} className="shrink-0" />}
                </button>

                {pinnedTarget && (
                  <button
                    type="button"
                    onClick={() => onPinPassiveMsgId(null)}
                    className="ml-1 p-0.5 rounded hover:bg-theme-item text-theme-hint hover:text-theme cursor-pointer shrink-0"
                    title="取消指定，恢复自动选择最新消息"
                  >
                    <X size={12} />
                  </button>
                )}

                {showTargetPicker && usableTargets.length > 1 && (
                  <div className="absolute bottom-full left-0 mb-1.5 z-50 bg-popup glass-dense r-card glass-pop py-1 w-[290px] max-w-[85vw]">
                    <div className="px-3 py-1 text-[11px] text-theme-hint hairline-b flex items-center justify-between gap-2">
                      <span className="whitespace-nowrap">选择被动回复目标 ({usableTargets.length})</span>
                      {pinnedTarget && (
                        <button
                          type="button"
                          onClick={() => {
                            onPinPassiveMsgId(null)
                            setShowTargetPicker(false)
                          }}
                          className="text-[var(--accent)] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                        >
                          恢复自动
                        </button>
                      )}
                    </div>
                    <div className="max-h-[200px] overflow-y-auto py-0.5 webqq-official-scroll" onScroll={(e) => markScrolling(e.currentTarget)}>
                      {usableTargets.map((item) => {
                        const isSelected = item.msgId === effectivePassiveTarget.msgId
                        const remMs = Math.max(0, item.expiresAt - now)
                        const remCnt =
                          item.maxCount === null ? null : Math.max(0, item.maxCount - item.usedCount)
                        return (
                          <button
                            key={item.msgId}
                            type="button"
                            onClick={() => {
                              onPinPassiveMsgId(item.msgId)
                              setShowTargetPicker(false)
                            }}
                            className={`w-full text-left px-3 py-1.5 transition-colors cursor-pointer ${
                              isSelected ? 'fill-selected' : 'hover:bg-theme-item-hover'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-theme truncate">
                                {item.senderName || '用户'}
                              </span>
                              <span className="text-[11px] text-[var(--accent)] font-mono tnum shrink-0">
                                {remCnt === null ? '不限' : `剩${remCnt}`} · {formatTimerClock(remMs)}
                              </span>
                            </div>
                            <div className="text-[11px] text-theme-hint truncate mt-0.5">
                              {item.preview || shortId(item.msgId)}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <span
                className="inline-flex items-center gap-1 px-1.5 md:px-2 py-0.5 r-inner whitespace-nowrap shrink-0 bg-theme-item border border-theme-divider text-theme-secondary"
                title="当前没有处于有效期内的入站消息，将尝试以主动发送模式发出"
              >
                <Radio size={11} className="text-theme-muted shrink-0" />
                <span><span className="hidden sm:inline">无可用被动窗口 · </span>主动发送</span>
              </span>
            )}
          </div>

          {/* Force proactive toggle pill */}
          <label
            className={`inline-flex items-center gap-1 md:gap-1.5 px-1.5 md:px-2 py-0.5 r-capsule border text-[11px] transition-colors cursor-pointer select-none whitespace-nowrap shrink-0 ${
              forceProactive
                ? 'bg-[var(--accent-soft)] border-[var(--accent-ring)] text-[var(--accent)] font-medium'
                : 'bg-theme-input border-theme-divider text-theme-secondary hover:text-theme'
            }`}
            title="开启后将跳过被动回复窗口，以主动推送模式测试发送（受 QQ 开放平台主动配额限制）"
          >
            <input
              type="checkbox"
              checked={forceProactive}
              onChange={(e) => setForceProactive(e.target.checked)}
              className="w-3 h-3 accent-[var(--accent)] cursor-pointer shrink-0"
            />
            <span>强制主动<span className="hidden sm:inline">发送</span></span>
          </label>
        </div>

        <div className="px-2.5 md:px-4 pt-1 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:pb-3">
          {/* Toolbar row */}
          <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5 md:mb-2 relative">
            <div className="flex items-center gap-0.5 flex-wrap min-w-0">
              {effectiveMode === 'normal' ? (
                <>
                  <button
                    ref={emojiButtonRef}
                    type="button"
                    disabled={sending}
                    onClick={() => setShowEmojiPicker((v) => !v)}
                    className={`p-1.5 r-inner transition-colors cursor-pointer shrink-0 ${
                      showEmojiPicker
                        ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'text-theme-muted hover:text-[var(--accent)] hover:bg-theme-item-hover'
                    }`}
                    title="表情"
                  >
                    <Smile size={18} />
                  </button>

                  <button
                    type="button"
                    disabled={sending || uploading}
                    onClick={() => imageInputRef.current?.click()}
                    className="p-1.5 r-inner text-theme-muted hover:text-[var(--accent)] hover:bg-theme-item-hover transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                    title="上传图片（支持粘贴或拖拽）"
                  >
                    <ImageIcon size={18} />
                  </button>

                  <button
                    type="button"
                    disabled={sending || uploading || isGuild}
                    onClick={() => videoInputRef.current?.click()}
                    className="p-1.5 r-inner text-theme-muted hover:text-[var(--accent)] hover:bg-theme-item-hover transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0"
                    title={isGuild ? '频道消息仅支持发送图片' : '上传视频 (MP4)'}
                  >
                    <Film size={18} />
                  </button>

                  <button
                    type="button"
                    disabled={sending || uploading || isGuild}
                    onClick={() => audioInputRef.current?.click()}
                    className="p-1.5 r-inner text-theme-muted hover:text-[var(--accent)] hover:bg-theme-item-hover transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0"
                    title={isGuild ? '频道消息仅支持发送图片' : '上传语音/音频'}
                  >
                    <Mic size={18} />
                  </button>

                  <button
                    type="button"
                    disabled={sending || uploading || isGuild}
                    onClick={() => fileInputRef.current?.click()}
                    className="p-1.5 r-inner text-theme-muted hover:text-[var(--accent)] hover:bg-theme-item-hover transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0"
                    title={isGuild ? '频道消息仅支持发送图片' : '上传文件'}
                  >
                    <Paperclip size={18} />
                  </button>

                  {allowMention && (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => richInputRef.current?.triggerMention()}
                      className="p-1.5 r-inner text-theme-muted hover:text-[var(--accent)] hover:bg-theme-item-hover transition-colors cursor-pointer shrink-0"
                      title="提及成员 (@)"
                    >
                      <AtSign size={17} />
                    </button>
                  )}

                  {showEmojiPicker && (
                    <EmojiPicker
                      scope="chat"
                      accountKey={botSid}
                      triggerRef={emojiButtonRef}
                      onSelect={(faceId) => {
                        richInputRef.current?.insertFace(faceId)
                        setShowEmojiPicker(false)
                      }}
                      onSelectEmoji={(char) => {
                        richInputRef.current?.insertText(char)
                        setShowEmojiPicker(false)
                      }}
                      onClose={() => setShowEmojiPicker(false)}
                    />
                  )}
                </>
              ) : (
                <div className="flex items-center gap-1.5 text-xs text-theme-hint pl-1 min-w-0">
                  <FileCode2 size={14} className="text-[var(--accent)] shrink-0" />
                  <span className="truncate">
                    {effectiveMode === 'markdown'
                      ? '官方 QQ Markdown + 交互按钮模式'
                      : '官方 QQ Ark 模板 JSON 模式'}
                  </span>
                </div>
              )}
            </div>

            {/* Composer mode switcher: 普通 / MD (ARK hidden for now) */}
            <div className="inline-flex items-center r-inner bg-theme-item p-0.5 text-xs border border-theme-divider shrink-0">
              {(
                [
                  { id: 'normal' as const, label: '普通' },
                  { id: 'markdown' as const, label: 'MD' },
                  ...(SHOW_ARK_COMPOSER ? [{ id: 'ark' as const, label: 'ARK' }] : []),
                ]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMode(item.id)
                    setShowEmojiPicker(false)
                    setMentionState({ active: false, query: '' })
                  }}
                  className={`px-2.5 py-0.5 rounded-md font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    effectiveMode === item.id
                      ? 'gradient-primary text-white'
                      : 'text-theme-secondary hover:text-theme'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Pending media attachment bar (Normal mode) */}
          {effectiveMode === 'normal' && (uploading || pendingMedia) && (
            <div className="mb-2 flex items-center gap-2.5 px-3 py-2 r-control bg-theme-item border border-theme-divider text-xs">
              {uploading ? (
                <>
                  <Loader2 size={16} className="animate-spin text-[var(--accent)] shrink-0" />
                  <span className="text-theme-secondary">正在上传媒体文件…</span>
                </>
              ) : pendingMedia ? (
                <>
                  {pendingMedia.kind === 'image' ? (
                    (() => {
                      const thumbUrl = mediaProxyUrl(pendingMedia.previewUrl, {
                        local: pendingMedia.filePath,
                      })
                      return (
                        <img
                          src={thumbUrl}
                          alt={pendingMedia.filename}
                          onClick={() => onPreviewImage(thumbUrl, [thumbUrl])}
                          className="w-11 h-11 r-inner object-cover shrink-0 bg-theme-input cursor-zoom-in"
                          title="点击预览待发送图片"
                        />
                      )
                    })()
                  ) : (
                    <div className="w-10 h-10 r-inner bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                      {pendingMedia.kind === 'video' ? (
                        <Film size={18} />
                      ) : pendingMedia.kind === 'audio' ? (
                        <Mic size={18} />
                      ) : (
                        <FileText size={18} />
                      )}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-theme truncate">{pendingMedia.filename}</div>
                    <div className="text-[11px] text-theme-hint flex items-center gap-2 mt-0.5">
                      <span>{formatFileSize(pendingMedia.size)}</span>
                      <span>·</span>
                      <span>
                        {isGuild
                          ? '频道图片附件（1/1）'
                          : '官机富媒体附件（单条限 1 个）'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingMedia(null)}
                    className="p-1 r-inner text-theme-hint hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                    title="移除附件"
                  >
                    <X size={15} />
                  </button>
                </>
              ) : null}
            </div>
          )}

          {/* Hidden file inputs */}
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            onChange={(e) => handleFileInputChange(e, 'image')}
            className="hidden"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/quicktime,video/webm"
            onChange={(e) => handleFileInputChange(e, 'video')}
            className="hidden"
          />
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*,.silk,.amr,.mp3,.wav,.ogg"
            onChange={(e) => handleFileInputChange(e, 'audio')}
            className="hidden"
          />
          <input
            ref={fileInputRef}
            type="file"
            onChange={(e) => handleFileInputChange(e, 'file')}
            className="hidden"
          />

          {/* Main input body per mode */}
          {effectiveMode === 'normal' && (
            <div className="flex items-end gap-2 relative">
              <div className="flex-1 bg-theme-input border border-theme-input r-control focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)] overflow-hidden transition-shadow">
                <RichInput
                  ref={richInputRef}
                  disabled={sending}
                  enableMention={allowMention}
                  placeholder={
                    isMobile
                      ? '输入消息…'
                      : isGuild
                        ? '输入频道消息…（支持粘贴/拖拽图片）'
                        : '输入消息…（支持 @提及、粘贴/拖拽图片或文件）'
                  }
                  onEnter={() => void handleSubmit()}
                  onFileDrop={(file) => void handleUploadFile(file)}
                  onChange={handleContentChange}
                  onMentionChange={setMentionState}
                />
              </div>

              {mentionState.active && allowMention && (
                <MentionPicker
                  members={members}
                  query={mentionState.query}
                  allowAll
                  onSelect={handleMentionSelect}
                  onClose={() => richInputRef.current?.cancelMention()}
                />
              )}

              {/* 移动端普通输入直接回车发送，仅在附带待发媒体附件或桌面端时展示发送按钮 */}
              <button
                type="button"
                disabled={!canSend}
                onClick={() => void handleSubmit()}
                className={`${pendingMedia ? 'flex' : 'hidden md:flex'} items-center justify-center p-2.5 gradient-primary text-white r-capsule hover:brightness-105 active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed shrink-0 transition-all cursor-pointer`}
                title={forceProactive ? '强制主动发送' : '发送消息 (Enter)'}
              >
                {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              </button>
            </div>
          )}

          {effectiveMode === 'markdown' && (
            <div className="space-y-2">
              <MarkdownComposer
                value={markdownText}
                onChange={setMarkdownText}
                buttons={keyboardRows}
                onButtonsChange={setKeyboardRows}
                members={members}
                allowMention={allowMention}
                disabled={sending}
                isMobile={isMobile}
                onSubmit={() => void handleSubmit()}
              />
              <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                <span className="text-[11px] text-theme-hint min-w-0 flex-1">
                  提示：原生 Markdown 需机器人具备官方 Markdown 权限，按 Ctrl+Enter 快速发送
                </span>
                <button
                  type="button"
                  disabled={!canSend}
                  onClick={() => void handleSubmit()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 r-capsule gradient-primary text-white text-xs font-medium whitespace-nowrap shrink-0 hover:brightness-105 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  {sending ? (
                    <Loader2 size={14} className="animate-spin shrink-0" />
                  ) : (
                    <Send size={14} className="shrink-0" />
                  )}
                  <span>发送 Markdown</span>
                </button>
              </div>
            </div>
          )}

          {SHOW_ARK_COMPOSER && effectiveMode === 'ark' && (
            <div className="space-y-2">
              <ArkComposer
                value={arkJson}
                onChange={setArkJson}
                disabled={sending}
                isMobile={isMobile}
                onSubmit={() => void handleSubmit()}
              />
              <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                <span className="text-[11px] text-theme-hint min-w-0 flex-1">
                  支持 QQ 开放平台 Ark 23 / 24 / 37 模板卡片，按 Ctrl+Enter 快速发送
                </span>
                <button
                  type="button"
                  disabled={!canSend}
                  onClick={() => void handleSubmit()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 r-capsule gradient-primary text-white text-xs font-medium whitespace-nowrap shrink-0 hover:brightness-105 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  {sending ? (
                    <Loader2 size={14} className="animate-spin shrink-0" />
                  ) : (
                    <Send size={14} className="shrink-0" />
                  )}
                  <span>发送 Ark 卡片</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  },
)

ChatInput.displayName = 'ChatInput'
export default ChatInput
