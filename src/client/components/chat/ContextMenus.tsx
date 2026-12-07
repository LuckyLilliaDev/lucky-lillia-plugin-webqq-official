import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AtSign,
  Clock,
  Code2,
  Copy,
  Hash,
  Reply,
  Smile,
  Trash2,
  UserX,
  VolumeX,
} from 'lucide-react'
import type {
  OfficialMessage,
  OfficialScope,
  PassiveTargetItem,
} from '../../../shared/types'
import { formatCountdown } from '../../utils/format'
import { EmojiPicker } from '../message/EmojiPicker'
import { extractPlainText } from '../message/MessageElements'

function useMenuPosition(
  x: number,
  y: number,
  menuRef: React.RefObject<HTMLDivElement | null>,
) {
  const [position, setPosition] = useState<{ left: number; top: number; ready: boolean }>({
    left: -9999,
    top: -9999,
    ready: false,
  })

  useEffect(() => {
    setPosition({ left: -9999, top: -9999, ready: false })
    const frame = requestAnimationFrame(() => {
      if (!menuRef.current) {
        setPosition({ left: x, top: y, ready: true })
        return
      }
      const rect = menuRef.current.getBoundingClientRect()
      const padding = 10
      let left = x
      let top = y
      if (x + rect.width > window.innerWidth - padding) {
        left = x - rect.width
      }
      if (left < padding) left = padding
      if (y + rect.height > window.innerHeight - padding) {
        top = y - rect.height
      }
      if (top < padding) top = padding
      setPosition({ left, top, ready: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [x, y, menuRef])

  return position
}

const QUICK_GUILD_REACTIONS: readonly { emojiType: number; emojiId: string; glyph: string; title: string }[] = [
  { emojiType: 2, emojiId: String(0x1f44d), glyph: '👍', title: '赞' },
  { emojiType: 2, emojiId: String(0x1f602), glyph: '😂', title: '笑哭' },
  { emojiType: 2, emojiId: String(0x1f389), glyph: '🎉', title: '庆祝' },
  { emojiType: 2, emojiId: String(0x1f440), glyph: '👀', title: '围观' },
  { emojiType: 2, emojiId: String(0x1f525), glyph: '🔥', title: '火' },
  { emojiType: 2, emojiId: String(0x1f64f), glyph: '🙏', title: '感谢' },
]

export interface MessageContextMenuProps {
  x: number
  y: number
  message: OfficialMessage
  scope: OfficialScope
  passiveTarget?: PassiveTargetItem
  now: number
  onClose: () => void
  onReplyQuote: (message: OfficialMessage) => void
  onSelectPassiveOnly: (message: OfficialMessage) => void
  onCopyText: (text: string, label?: string) => void
  onRecall: (message: OfficialMessage) => Promise<void>
  onQuickReaction: (message: OfficialMessage, emojiType: number, emojiId: string) => Promise<void>
  onOpenReactionPicker: (message: OfficialMessage, x: number, y: number) => void
  onInspectJson: (message: OfficialMessage) => void
}

export const MessageContextMenu: React.FC<MessageContextMenuProps> = ({
  x,
  y,
  message,
  scope,
  passiveTarget,
  now,
  onClose,
  onReplyQuote,
  onSelectPassiveOnly,
  onCopyText,
  onRecall,
  onQuickReaction,
  onOpenReactionPicker,
  onInspectJson,
}) => {
  const menuRef = useRef<HTMLDivElement>(null)
  const position = useMenuPosition(x, y, menuRef)

  const canRecall = message.isSelf && !message.recalled && Boolean(message.msgId)
  const isGuildChannel = scope === 'guild_channel'
  const remainingMs = passiveTarget ? passiveTarget.expiresAt - now : 0
  const passiveUsable =
    !message.isSelf &&
    Boolean(passiveTarget) &&
    remainingMs > 5_000 &&
    (passiveTarget!.maxCount === null || passiveTarget!.usedCount < passiveTarget!.maxCount)

  const plainText = extractPlainText(message)

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-40"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault()
          onClose()
        }}
      />
      <div
        ref={menuRef}
        className="fixed z-50 bg-popup glass-dense r-control glass-pop origin-top-left py-1.5 min-w-[184px]"
        style={{
          left: position.left,
          top: position.top,
          visibility: position.ready ? 'visible' : 'hidden',
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Quick guild reaction bar */}
        {isGuildChannel && (
          <div className="px-2 pb-1.5 mb-1 hairline-b flex items-center justify-between gap-0.5">
            {QUICK_GUILD_REACTIONS.map((item) => (
              <button
                key={item.emojiId}
                type="button"
                title={`表态 ${item.title}`}
                onClick={() => {
                  onClose()
                  void onQuickReaction(message, item.emojiType, item.emojiId)
                }}
                className="w-7 h-7 flex items-center justify-center r-inner hover:bg-theme-item-hover text-base transition-transform hover:scale-110 cursor-pointer"
              >
                {item.glyph}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onReplyQuote(message)
            onClose()
          }}
          className="w-full flex items-center gap-2.5 px-3 py-1.5 text-sm text-theme hover:bg-theme-item-hover transition-colors cursor-pointer whitespace-nowrap"
        >
          <Reply size={14} className="text-[var(--accent)] shrink-0" />
          <span>回复 / 引用</span>
        </button>

        {passiveUsable && passiveTarget && (
          <button
            type="button"
            onClick={() => {
              onSelectPassiveOnly(message)
              onClose()
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-sm text-[var(--accent)] hover:bg-theme-item-hover transition-colors cursor-pointer whitespace-nowrap"
            title="仅绑定此消息为被动回复目标，不添加引用样式"
          >
            <span className="flex items-center gap-2.5">
              <Clock size={14} className="shrink-0" />
              <span>仅被动回复此消息</span>
            </span>
            <span className="text-[10px] opacity-80 tnum">
              {formatCountdown(remainingMs)}
            </span>
          </button>
        )}

        {isGuildChannel && (
          <button
            type="button"
            onClick={() => {
              onOpenReactionPicker(message, x, y)
              onClose()
            }}
            className="w-full flex items-center gap-2.5 px-3 py-1.5 text-sm text-theme hover:bg-theme-item-hover transition-colors cursor-pointer whitespace-nowrap"
          >
            <Smile size={14} className="text-theme-muted shrink-0" />
            <span>添加表情回应</span>
          </button>
        )}

        <div className="my-1 hairline-b" />

        {plainText && (
          <button
            type="button"
            onClick={() => {
              onCopyText(plainText, '消息文本')
              onClose()
            }}
            className="w-full flex items-center gap-2.5 px-3 py-1.5 text-sm text-theme hover:bg-theme-item-hover transition-colors cursor-pointer whitespace-nowrap"
          >
            <Copy size={14} className="text-theme-muted shrink-0" />
            <span>复制文本</span>
          </button>
        )}

        {message.msgId && (
          <button
            type="button"
            onClick={() => {
              onCopyText(message.msgId, '消息 ID')
              onClose()
            }}
            className="w-full flex items-center gap-2.5 px-3 py-1.5 text-sm text-theme hover:bg-theme-item-hover transition-colors cursor-pointer whitespace-nowrap"
          >
            <Hash size={14} className="text-theme-muted shrink-0" />
            <span>复制消息 ID</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onInspectJson(message)
            onClose()
          }}
          className="w-full flex items-center gap-2.5 px-3 py-1.5 text-sm text-theme hover:bg-theme-item-hover transition-colors cursor-pointer whitespace-nowrap"
        >
          <Code2 size={14} className="text-theme-muted shrink-0" />
          <span>查看原始 JSON</span>
        </button>

        {canRecall && (
          <>
            <div className="my-1 hairline-b" />
            <button
              type="button"
              onClick={() => {
                onClose()
                void onRecall(message)
              }}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 text-sm text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 size={14} className="shrink-0" />
              <span>撤回消息</span>
            </button>
          </>
        )}
      </div>
    </>,
    document.body,
  )
}

export interface AvatarContextMenuProps {
  x: number
  y: number
  message: OfficialMessage
  displayName: string
  scope: OfficialScope
  canSelectPassive: boolean
  canMute?: boolean
  canKick?: boolean
  kickLabel?: string
  onClose: () => void
  onMention: (userId: string, name: string) => void
  onCopyUserId: (userId: string) => void
  onSelectPassiveOnly: (message: OfficialMessage) => void
  onMute?: () => void
  onKick?: () => void
}

export const AvatarContextMenu: React.FC<AvatarContextMenuProps> = ({
  x,
  y,
  message,
  displayName,
  scope,
  canSelectPassive,
  canMute = false,
  canKick = false,
  kickLabel,
  onClose,
  onMention,
  onCopyUserId,
  onSelectPassiveOnly,
  onMute,
  onKick,
}) => {
  const menuRef = useRef<HTMLDivElement>(null)
  const position = useMenuPosition(x, y, menuRef)
  const allowMention = (scope === 'group' || scope === 'guild_channel') && !message.isSelf && Boolean(message.senderId)
  const showMute = Boolean(canMute && onMute)
  const showKick = Boolean(canKick && onKick)

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-40"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault()
          onClose()
        }}
      />
      <div
        ref={menuRef}
        className="fixed z-50 bg-popup glass-dense r-control glass-pop origin-top-left py-1.5 min-w-[152px]"
        style={{
          left: position.left,
          top: position.top,
          visibility: position.ready ? 'visible' : 'hidden',
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="px-3 py-1 text-[11px] text-theme-hint truncate max-w-[200px] hairline-b mb-1">
          {displayName}
        </div>
        {allowMention && (
          <button
            type="button"
            onClick={() => {
              onMention(message.senderId, displayName)
              onClose()
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-theme hover:bg-theme-item-hover transition-colors cursor-pointer whitespace-nowrap"
          >
            <AtSign size={14} className="text-[var(--accent)] shrink-0" />
            <span>@提及 Ta</span>
          </button>
        )}
        {canSelectPassive && (
          <button
            type="button"
            onClick={() => {
              onSelectPassiveOnly(message)
              onClose()
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-[var(--accent)] hover:bg-theme-item-hover transition-colors cursor-pointer whitespace-nowrap"
          >
            <Clock size={14} className="shrink-0" />
            <span>仅被动回复此消息</span>
          </button>
        )}
        {message.senderId && (
          <button
            type="button"
            onClick={() => {
              onCopyUserId(message.senderId)
              onClose()
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-theme hover:bg-theme-item-hover transition-colors cursor-pointer whitespace-nowrap"
          >
            <Copy size={14} className="text-theme-muted shrink-0" />
            <span>复制用户 ID</span>
          </button>
        )}
        {(showMute || showKick) && (
          <>
            <div className="my-1 hairline-b" />
            {showMute && (
              <button
                type="button"
                onClick={() => {
                  onMute!()
                  onClose()
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer whitespace-nowrap"
              >
                <VolumeX size={14} className="shrink-0" />
                <span>禁言</span>
              </button>
            )}
            {showKick && (
              <button
                type="button"
                onClick={() => {
                  onKick!()
                  onClose()
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer whitespace-nowrap"
              >
                <UserX size={14} className="shrink-0" />
                <span>{kickLabel || '踢出群聊'}</span>
              </button>
            )}
          </>
        )}
      </div>
    </>,
    document.body,
  )
}

export interface GuildReactionPickerModalProps {
  message: OfficialMessage
  accountKey?: string
  containerRef?: React.RefObject<HTMLDivElement | null>
  onClose: () => void
  onSelectReaction: (message: OfficialMessage, emojiType: number, emojiId: string) => Promise<void>
}

export const GuildReactionPickerModal: React.FC<GuildReactionPickerModalProps> = ({
  message,
  accountKey,
  containerRef,
  onClose,
  onSelectReaction,
}) => {
  const getCenter = () => {
    if (containerRef?.current) {
      const rect = containerRef.current.getBoundingClientRect()
      return {
        left: rect.left + rect.width / 2,
        top: rect.top + rect.height / 2,
      }
    }
    return {
      left: window.innerWidth / 2,
      top: window.innerHeight / 2,
    }
  }

  const pos = getCenter()

  return createPortal(
    <>
      <div className="fixed inset-0 z-40 scrim" onClick={onClose} />
      <div
        className="fixed z-50 -translate-x-1/2 -translate-y-1/2"
        style={{ left: pos.left, top: pos.top }}
      >
        <EmojiPicker
          inline
          scope="reaction"
          accountKey={accountKey}
          onSelect={(faceId) => {
            onClose()
            void onSelectReaction(message, 1, String(faceId))
          }}
          onSelectEmoji={(char) => {
            const cp = char.codePointAt(0)
            onClose()
            if (cp) {
              void onSelectReaction(message, 2, String(cp))
            }
          }}
          onClose={onClose}
        />
      </div>
    </>,
    document.body,
  )
}
