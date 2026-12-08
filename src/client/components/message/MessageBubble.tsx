import React, { memo, useContext, useState } from 'react'
import { Bot, Clock, MoreHorizontal, Reply, Smile } from 'lucide-react'
import type {
  OfficialMessage,
  OfficialMessageElement,
  OfficialScope,
  PassiveTargetItem,
} from '../../../shared/types'
import { getReactionEmojiUrl, reactionEmojiChar } from '../../utils/faceData'
import { formatMsgTime, shortId } from '../../utils/format'
import { useLongPress } from '../../utils/longPress'
import { KeyboardElement } from './KeyboardElement'
import {
  getQuotePreviewText,
  isSystemOnlyMessage,
  MessageElementRenderer,
  MessageRenderContext,
} from './MessageElements'

export interface MessageBubbleProps {
  message: OfficialMessage
  scope: OfficialScope
  allMessages: OfficialMessage[]
  isHighlighted?: boolean
  passiveTarget?: PassiveTargetItem
  onContextMenu: (e: { clientX: number; clientY: number }, message: OfficialMessage) => void
  onAvatarContextMenu: (e: React.MouseEvent, message: OfficialMessage) => void
  onQuickReply: (message: OfficialMessage) => void
  onQuickReactionPicker?: (e: React.MouseEvent, message: OfficialMessage) => void
  onToggleReaction: (
    message: OfficialMessage,
    emojiType: number,
    emojiId: string,
    add: boolean,
  ) => Promise<void>
}

const SEND_MODE_BADGE: Record<
  NonNullable<OfficialMessage['sendMode']>,
  { label: string; title: string }
> = {
  passive: {
    label: '被动',
    title: '通过被动回复窗口发送（携带 msg_id）',
  },
  proactive: {
    label: '主动',
    title: '通过主动发送模式发出（不携带 msg_id）',
  },
  other_plugin: {
    label: '其他插件',
    title: '由其他插件通过机器人发出',
  },
}

function getInitials(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  return Array.from(trimmed)[0]!.toUpperCase()
}

const SenderAvatar = memo<{
  src: string
  name: string
  isSelf: boolean
  onClick?: (e: React.MouseEvent) => void
  onContextMenu?: (e: React.MouseEvent) => void
}>(({ src, name, isSelf, onClick, onContextMenu }) => {
  const [failed, setFailed] = useState(false)

  if (!src || failed) {
    return (
      <div
        onClick={onClick}
        onContextMenu={onContextMenu}
        className={`w-8 h-8 r-capsule shrink-0 flex items-center justify-center text-xs font-semibold cursor-pointer select-none transition-opacity hover:opacity-85 ${
          isSelf
            ? 'gradient-primary text-white'
            : 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-ring)]'
        }`}
        title={name}
      >
        {isSelf ? <Bot size={15} /> : getInitials(name)}
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={name}
      loading="lazy"
      referrerPolicy="no-referrer"
      onClick={onClick}
      onContextMenu={onContextMenu}
      onError={() => setFailed(true)}
      className="w-8 h-8 r-capsule object-cover shrink-0 cursor-pointer hover:opacity-85 transition-opacity bg-theme-item"
    />
  )
})

const ReactionEmojiIcon = memo<{ emojiId: string; emojiType: number }>(
  ({ emojiId, emojiType }) => {
    const [failed, setFailed] = useState(false)
    const fallbackChar = reactionEmojiChar(emojiId, emojiType)

    if (failed) {
      return <span className="text-sm leading-none">{fallbackChar || `#${emojiId}`}</span>
    }

    return (
      <img
        src={getReactionEmojiUrl(emojiId, emojiType)}
        alt={fallbackChar || `表情${emojiId}`}
        className="w-4 h-4 object-contain"
        onError={() => setFailed(true)}
      />
    )
  },
)

const ReactionPills = memo<{
  message: OfficialMessage
  scope: OfficialScope
  onToggleReaction: MessageBubbleProps['onToggleReaction']
}>(({ message, scope, onToggleReaction }) => {
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const reactions = message.reactions
  if (!reactions || reactions.length === 0) return null

  const canToggle = scope === 'guild_channel'

  const handleClick = async (emojiType: number, emojiId: string, currentlyMe: boolean) => {
    if (!canToggle) return
    const key = `${emojiType}:${emojiId}`
    if (busyKey === key) return
    setBusyKey(key)
    try {
      await onToggleReaction(message, emojiType, emojiId, !currentlyMe)
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div
      className={`flex flex-wrap gap-1 mt-1.5 ${message.isSelf ? 'justify-end' : 'justify-start'}`}
    >
      {reactions.map((reaction) => {
        const key = `${reaction.emojiType}:${reaction.emojiId}`
        const isBusy = busyKey === key
        return (
          <button
            key={key}
            type="button"
            disabled={!canToggle || isBusy}
            onClick={(e) => {
              e.stopPropagation()
              void handleClick(reaction.emojiType, reaction.emojiId, Boolean(reaction.me))
            }}
            className={`inline-flex items-center gap-1 px-2 py-0.5 r-capsule text-xs transition-all whitespace-nowrap shrink-0 ${
              canToggle ? 'cursor-pointer hover:scale-105 active:scale-95' : 'cursor-default'
            } ${
              reaction.me
                ? 'fill-selected border border-[var(--accent-ring)] text-[var(--accent)]'
                : 'bg-theme-item border border-theme-divider text-theme-secondary hover:border-[var(--accent-ring)]'
            } ${isBusy ? 'opacity-50' : ''}`}
            title={
              canToggle
                ? reaction.me
                  ? '点击取消表态'
                  : '点击添加表态'
                : '表情回应'
            }
          >
            <ReactionEmojiIcon emojiId={reaction.emojiId} emojiType={reaction.emojiType} />
            <span className="tnum">{reaction.count}</span>
          </button>
        )
      })}
    </div>
  )
})

function renderRoleBadge(role?: string) {
  if (!role) return null
  if (role === 'owner') {
    return (
      <span className="text-[10px] leading-none px-1.5 py-0.5 bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-ring)] rounded font-medium whitespace-nowrap shrink-0">
        群主
      </span>
    )
  }
  if (role === 'admin') {
    return (
      <span className="text-[10px] leading-none px-1.5 py-0.5 bg-theme-item text-theme-secondary border border-theme-divider rounded font-medium whitespace-nowrap shrink-0">
        管理员
      </span>
    )
  }
  if (role === 'bot') {
    return (
      <span className="text-[10px] leading-none px-1.5 py-0.5 bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-ring)] rounded font-medium whitespace-nowrap shrink-0">
        官方Bot
      </span>
    )
  }
  return null
}

export const MessageBubble = memo<MessageBubbleProps>(
  ({
    message,
    scope,
    allMessages,
    isHighlighted = false,
    passiveTarget,
    onContextMenu,
    onAvatarContextMenu,
    onQuickReply,
    onQuickReactionPicker,
    onToggleReaction,
  }) => {
    const renderCtx = useContext(MessageRenderContext)

    if (isSystemOnlyMessage(message)) {
      const tipText = message.elements
        .map((el) => (el.type === 'system' ? el.text : ''))
        .filter(Boolean)
        .join(' ')
      return (
        <div className="flex justify-center py-1.5 px-4">
          <span
            className="text-xs text-theme-hint fill-quiet px-3 py-1 r-capsule text-center max-w-[85%] break-words"
            title={formatMsgTime(message.timestamp)}
          >
            {tipText || message.content || '[系统提示]'}
          </span>
        </div>
      )
    }

    const displayName = renderCtx
      ? renderCtx.resolveMemberName(
          message.senderId,
          message.senderName || shortId(message.senderId) || (message.isSelf ? '机器人' : '用户'),
        )
      : message.senderName || shortId(message.senderId)

    const elements = message.elements || []
    const quoteElement = elements.find(
      (el): el is Extract<OfficialMessageElement, { type: 'quote' }> => el.type === 'quote',
    )
    const keyboardElements = elements.filter(
      (el): el is Extract<OfficialMessageElement, { type: 'keyboard' }> => el.type === 'keyboard',
    )
    const bodyElements = elements.filter((el) => el.type !== 'quote' && el.type !== 'keyboard')

    const quoteMsgId = quoteElement?.msgId || message.quoteMsgId
    const quoteSourceMsg = quoteMsgId
      ? allMessages.find((m) => m.msgId === quoteMsgId || m.id === quoteMsgId)
      : undefined

    const sendModeInfo = message.isSelf && message.sendMode ? SEND_MODE_BADGE[message.sendMode] : null
    const hasBubbleBody = bodyElements.length > 0 || Boolean(quoteMsgId) || Boolean(message.content)

    const bubbleLongPress = useLongPress({
      onLongPress: (point) => onContextMenu(point, message),
    })

    const handleBubbleContextMenu = (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (bubbleLongPress.wasRecentlyTriggered()) return
      onContextMenu(e, message)
    }

    const handleAvatarRightClick = (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      onAvatarContextMenu(e, message)
    }

    const handleAvatarClick = (e: React.MouseEvent) => {
      if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
        e.preventDefault()
        e.stopPropagation()
        onAvatarContextMenu(e, message)
      }
    }

    return (
      <div
        className={`group/msg flex gap-2.5 w-full transition-colors ${
          message.isSelf ? 'flex-row-reverse' : ''
        } ${
          isHighlighted
            ? 'fill-selected r-control -mx-2 px-2 py-1 ring-1 ring-[var(--accent-ring)]'
            : ''
        }`}
      >
        <SenderAvatar
          src={message.senderAvatar}
          name={displayName}
          isSelf={message.isSelf}
          onClick={handleAvatarClick}
          onContextMenu={handleAvatarRightClick}
        />

        <div
          className={`flex flex-col ${
            message.isSelf ? 'items-end' : 'items-start'
          } max-w-[calc(100%-40px)] md:max-w-[74%] min-w-0`}
        >
          {/* Sender header */}
          <div
            className={`flex items-center gap-1 md:gap-1.5 mb-1 max-w-full min-w-0 ${
              message.isSelf ? 'flex-row-reverse' : ''
            }`}
          >
            <span
              className="text-xs text-theme-hint truncate min-w-0 cursor-pointer hover:text-theme-secondary transition-colors"
              title={displayName}
              onContextMenu={handleAvatarRightClick}
            >
              {displayName}
            </span>
            {renderRoleBadge(message.senderRole)}
            {sendModeInfo && (
              <span
                className="text-[10px] leading-none px-1 md:px-1.5 py-0.5 r-capsule font-medium whitespace-nowrap shrink-0 bg-theme-item text-theme-secondary border border-theme-divider"
                title={
                  message.passiveMsgId
                    ? `${sendModeInfo.title}\nmsg_id: ${message.passiveMsgId}`
                    : sendModeInfo.title
                }
              >
                {sendModeInfo.label}
              </span>
            )}
          </div>

          {/* Bubble + quick hover action row */}
          <div
            className={`flex items-end gap-1.5 max-w-full min-w-0 ${
              message.isSelf ? 'flex-row-reverse' : ''
            }`}
          >
            <div className="flex flex-col min-w-0 max-w-full">
              {hasBubbleBody && (
                <div
                  onContextMenu={handleBubbleContextMenu}
                  {...bubbleLongPress.handlers}
                  className={`webqq-official-longpress r-card px-3 py-2 md:px-3.5 min-w-[48px] max-w-full break-words overflow-hidden text-sm leading-relaxed transition-opacity ${
                    message.isSelf
                      ? 'fill-selected border border-[var(--accent-ring)] text-theme'
                      : 'bg-theme-item border border-theme-divider text-theme'
                  } ${message.recalled ? 'opacity-50' : ''}`}
                >
                  {quoteMsgId && (
                    <div
                      onClick={(e) => {
                        e.stopPropagation()
                        renderCtx?.onScrollToMessage(quoteMsgId)
                      }}
                      className="mb-2 pb-1.5 hairline-b cursor-pointer hover:opacity-85 transition-opacity"
                      title="点击跳转到引用消息"
                    >
                      <div className="bg-theme-input r-inner px-2.5 py-1.5 text-xs space-y-0.5">
                        <div className="font-medium text-theme-secondary flex items-center gap-1">
                          <Reply size={11} className="text-[var(--accent)] shrink-0" />
                          <span className="truncate">
                            {quoteSourceMsg?.senderName || quoteElement?.senderName || '引用消息'}
                          </span>
                        </div>
                        <div className="text-theme-muted line-clamp-2 break-words">
                          {quoteSourceMsg
                            ? getQuotePreviewText(quoteSourceMsg)
                            : quoteElement?.content || `消息 ${shortId(quoteMsgId)}`}
                        </div>
                      </div>
                    </div>
                  )}

                  {bodyElements.length > 0 ? (
                    <div className="leading-relaxed">
                      {bodyElements.map((element, index) => (
                        <MessageElementRenderer
                          key={`${element.type}-${index}`}
                          element={element}
                          message={message}
                        />
                      ))}
                    </div>
                  ) : (
                    !quoteMsgId && (
                      <span
                        className="whitespace-pre-wrap break-words"
                        style={{ overflowWrap: 'anywhere' }}
                      >
                        {message.content}
                      </span>
                    )
                  )}
                </div>
              )}

              {/* Attached Official QQ inline keyboard rows */}
              {keyboardElements.map((kb, idx) => (
                <KeyboardElement
                  key={`kb-${idx}`}
                  rows={kb.rows}
                  templateId={kb.templateId}
                  message={message}
                  onInputCommand={renderCtx?.onKeyboardInput}
                  onSendCommand={renderCtx?.onKeyboardSend}
                  onCopyText={renderCtx?.onCopyText}
                />
              ))}
            </div>

            {/* Subtle hover actions (desktop) */}
            <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover/msg:opacity-100 focus-within:opacity-100 transition-opacity shrink-0 pb-1">
              <button
                type="button"
                onClick={() => onQuickReply(message)}
                className="p-1 r-inner text-theme-hint hover:text-theme hover:bg-theme-item transition-colors cursor-pointer"
                title="回复 / 引用"
              >
                <Reply size={13} />
              </button>
              {scope === 'guild_channel' && onQuickReactionPicker && (
                <button
                  type="button"
                  onClick={(e) => onQuickReactionPicker(e, message)}
                  className="p-1 r-inner text-theme-hint hover:text-theme hover:bg-theme-item transition-colors cursor-pointer"
                  title="添加表情回应"
                >
                  <Smile size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => onContextMenu(e, message)}
                className="p-1 r-inner text-theme-hint hover:text-theme hover:bg-theme-item transition-colors cursor-pointer"
                title="更多操作"
              >
                <MoreHorizontal size={13} />
              </button>
            </div>
          </div>

          {message.recalled && (
            <div className="text-[11px] text-theme-muted italic mt-1">已撤回</div>
          )}

          <ReactionPills
            message={message}
            scope={scope}
            onToggleReaction={onToggleReaction}
          />

          {/* Timestamp & passive eligibility hint */}
          <div
            className={`flex items-center gap-2 mt-1 text-[11px] text-theme-hint ${
              message.isSelf ? 'flex-row-reverse' : ''
            }`}
          >
            <span>{formatMsgTime(message.timestamp)}</span>
            {!message.isSelf && passiveTarget && (
              <span
                className="inline-flex items-center gap-0.5 text-[var(--accent)] whitespace-nowrap"
                title={
                  passiveTarget.maxCount === null
                    ? '此消息处于被动回复窗口内（不限次）'
                    : `此消息处于被动回复窗口内（已用 ${passiveTarget.usedCount}/${passiveTarget.maxCount} 次）`
                }
              >
                <Clock size={10} />
                <span>
                  {passiveTarget.maxCount === null
                    ? '可被动回复'
                    : `可回复 ${Math.max(0, passiveTarget.maxCount - passiveTarget.usedCount)}/${passiveTarget.maxCount}`}
                </span>
              </span>
            )}
          </div>
        </div>
      </div>
    )
  },
)

MessageBubble.displayName = 'MessageBubble'
export default MessageBubble
