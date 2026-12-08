import React, { useState, useRef, useEffect } from 'react'
import { Pin, Pencil, Copy, CheckCheck, Eraser, Trash2, Hash, Users, User, MessageSquare } from 'lucide-react'
import type { OfficialConversation, OfficialScope } from '../../../shared/types'
import { formatChatTime, shortId } from '../../utils/format'
import { useLongPress } from '../../utils/longPress'
import { Portal } from '../common/Portal'

const SCOPE_LABELS: Record<OfficialScope, string> = {
  group: '群',
  c2c: '私聊',
  guild_channel: '频道',
  guild_dm: '私信',
}

function useMenuPosition(x: number, y: number, menuRef: React.RefObject<HTMLDivElement | null>) {
  const [pos, setPos] = useState({ left: -9999, top: -9999, ready: false })

  useEffect(() => {
    setPos({ left: -9999, top: -9999, ready: false })
    const frame = requestAnimationFrame(() => {
      if (!menuRef.current) {
        setPos({ left: x, top: y, ready: true })
        return
      }
      const rect = menuRef.current.getBoundingClientRect()
      const pad = 10
      let left = x
      let top = y
      if (left + rect.width > window.innerWidth - pad) left = x - rect.width
      if (left < pad) left = pad
      if (top + rect.height > window.innerHeight - pad) top = y - rect.height
      if (top < pad) top = pad
      setPos({ left, top, ready: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [x, y, menuRef])

  return pos
}

export interface ConversationAvatarProps {
  conversation: Pick<OfficialConversation, 'avatar' | 'name' | 'remark' | 'peerId' | 'scope'>
  sizeClass?: string
}

export const ConversationAvatar: React.FC<ConversationAvatarProps> = ({
  conversation,
  sizeClass = 'w-10 h-10',
}) => {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [conversation.avatar])

  if (conversation.avatar && !failed) {
    return (
      <img
        src={conversation.avatar}
        alt={conversation.remark || conversation.name || conversation.peerId}
        loading="lazy"
        referrerPolicy="no-referrer"
        className={`${sizeClass} rounded-full object-cover flex-shrink-0`}
        onError={() => setFailed(true)}
      />
    )
  }

  const label = (conversation.remark || conversation.name || '').trim()
  const glyph = label ? Array.from(label)[0].toUpperCase() : null

  return (
    <div
      className={`${sizeClass} rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-semibold text-sm flex items-center justify-center flex-shrink-0 select-none`}
    >
      {glyph ?? (
        conversation.scope === 'guild_channel' ? <Hash size={17} />
          : conversation.scope === 'c2c' ? <User size={17} />
            : conversation.scope === 'group' ? <Users size={17} />
              : <MessageSquare size={17} />
      )}
    </div>
  )
}

export interface ConversationListItemProps {
  conversation: OfficialConversation
  isSelected: boolean
  compact?: boolean
  onSelect: () => void
  onTogglePin: () => void
  onEditRemark: () => void
  onCopyId: () => void
  onMarkRead: () => void
  onClearHistory: () => void
  onRemove: () => void
}

export const ConversationListItem: React.FC<ConversationListItemProps> = ({
  conversation,
  isSelected,
  compact = false,
  onSelect,
  onTogglePin,
  onEditRemark,
  onCopyId,
  onMarkRead,
  onClearHistory,
  onRemove,
}) => {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuPos = useMenuPosition(menu?.x ?? 0, menu?.y ?? 0, menuRef)

  const displayName = conversation.remark || conversation.name || shortId(conversation.peerId)
  const scopeTag = SCOPE_LABELS[conversation.scope] ?? '群'
  const pw = conversation.passiveWindow
  const passiveActive = Boolean(
    pw?.available
    && (!pw.expiresAt || pw.expiresAt > Date.now())
    && (pw.remainingCount === null || pw.remainingCount > 0),
  )

  const subtitle = conversation.lastMsgPreview
    || (conversation.scope === 'guild_channel' && conversation.guildName
      ? `${conversation.guildName} · ${shortId(conversation.peerId)}`
      : shortId(conversation.peerId, 8, 6))

  const longPress = useLongPress({
    onLongPress: (point) => setMenu({ x: point.clientX, y: point.clientY }),
  })

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (longPress.wasRecentlyTriggered()) return
    setMenu({ x: e.clientX, y: e.clientY })
  }

  const closeMenu = () => setMenu(null)

  useEffect(() => {
    if (!menu) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [menu])

  return (
    <>
      <div
        onClick={() => {
          if (longPress.wasRecentlyTriggered()) return
          onSelect()
        }}
        onContextMenu={handleContextMenu}
        {...longPress.handlers}
        className={`webqq-official-longpress flex items-center gap-3 px-3 ${compact ? 'py-2' : 'py-2.5'} cursor-pointer transition-colors select-none ${
          isSelected
            ? 'fill-selected'
            : conversation.pinned
              ? 'bg-theme-item hover:bg-theme-item-hover'
              : 'hover:bg-theme-item-hover'
        }`}
      >
        <div className="relative flex-shrink-0">
          <ConversationAvatar conversation={conversation} sizeClass={compact ? 'w-8 h-8' : 'w-10 h-10'} />
          {passiveActive && (
            <span
              className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[var(--accent)] ring-2 ring-[rgb(var(--glass-tint))]"
              title="当前处于被动回复有效窗口内"
            />
          )}
          {conversation.unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-[var(--sys-red)] text-white text-[10px] font-semibold rounded-full flex items-center justify-center">
              {conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {conversation.pinned && <Pin size={11} className="text-[var(--accent)] flex-shrink-0" />}
              <span className="text-sm font-medium text-theme truncate">{displayName}</span>
              {!compact && (
                <span className="text-[10px] px-1.5 py-0.25 rounded-md font-medium flex-shrink-0 bg-theme-item text-theme-secondary whitespace-nowrap">
                  {scopeTag}
                </span>
              )}
            </div>
            {conversation.lastMsgTime > 0 && (
              <span className="text-[11px] text-theme-hint flex-shrink-0">
                {formatChatTime(conversation.lastMsgTime)}
              </span>
            )}
          </div>
          <div className="text-xs text-theme-hint truncate mt-0.5">{subtitle}</div>
        </div>
      </div>

      {menu && (
        <Portal>
          <div
            className="fixed inset-0 z-[80]"
            onClick={closeMenu}
            onContextMenu={(e) => { e.preventDefault(); closeMenu() }}
          />
          <div
            ref={menuRef}
            className="fixed z-[85] bg-popup glass-dense r-control glass-pop origin-top-left py-1 min-w-[156px]"
            style={{
              left: menuPos.left,
              top: menuPos.top,
              visibility: menuPos.ready ? 'visible' : 'hidden',
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <button
              type="button"
              onClick={() => { closeMenu(); onTogglePin() }}
              className="w-full px-3 py-2 text-left text-sm hover:bg-theme-item-hover flex items-center gap-2 text-theme cursor-pointer"
            >
              <Pin size={14} className="flex-shrink-0" />
              <span>{conversation.pinned ? '取消置顶' : '置顶会话'}</span>
            </button>
            <button
              type="button"
              onClick={() => { closeMenu(); onEditRemark() }}
              className="w-full px-3 py-2 text-left text-sm hover:bg-theme-item-hover flex items-center gap-2 text-theme cursor-pointer"
            >
              <Pencil size={14} className="flex-shrink-0" />
              <span>修改备注</span>
            </button>
            <button
              type="button"
              onClick={() => { closeMenu(); onCopyId() }}
              className="w-full px-3 py-2 text-left text-sm hover:bg-theme-item-hover flex items-center gap-2 text-theme cursor-pointer"
            >
              <Copy size={14} className="flex-shrink-0" />
              <span>复制 ID</span>
            </button>
            {conversation.unreadCount > 0 && (
              <button
                type="button"
                onClick={() => { closeMenu(); onMarkRead() }}
                className="w-full px-3 py-2 text-left text-sm hover:bg-theme-item-hover flex items-center gap-2 text-theme cursor-pointer"
              >
                <CheckCheck size={14} className="flex-shrink-0" />
                <span>标记已读</span>
              </button>
            )}
            <div className="my-1 hairline-t" />
            <button
              type="button"
              onClick={() => { closeMenu(); onClearHistory() }}
              className="w-full px-3 py-2 text-left text-sm hover:bg-theme-item-hover flex items-center gap-2 text-theme-secondary hover:text-theme cursor-pointer"
            >
              <Eraser size={14} className="flex-shrink-0" />
              <span>清空本地记录</span>
            </button>
            <button
              type="button"
              onClick={() => { closeMenu(); onRemove() }}
              className="w-full px-3 py-2 text-left text-sm hover:bg-theme-item-hover flex items-center gap-2 text-red-500 cursor-pointer"
            >
              <Trash2 size={14} className="flex-shrink-0" />
              <span>移除会话</span>
            </button>
          </div>
        </Portal>
      )}
    </>
  )
}

export interface RemarkDialogProps {
  conversation: OfficialConversation | null
  onClose: () => void
  onSave: (remark: string) => Promise<void>
}

export const RemarkDialog: React.FC<RemarkDialogProps> = ({ conversation, onClose, onSave }) => {
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (conversation) {
      setValue(conversation.remark || '')
      setSaving(false)
    }
  }, [conversation])

  if (!conversation) return null

  const submit = async () => {
    if (saving) return
    setSaving(true)
    try {
      await onSave(value.trim())
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[80] scrim" onClick={saving ? undefined : onClose} />
      <div className="fixed z-[85] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 glass glass-thick glass-dense r-panel glass-pop p-5 w-80 max-w-[90vw]">
        <div className="font-medium text-theme mb-1">修改会话备注</div>
        <div className="text-xs text-theme-hint mb-3 truncate">
          原名称：{conversation.name || shortId(conversation.peerId)}
        </div>
        <input
          type="text"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="留空则恢复原名称"
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit()
            if (e.key === 'Escape' && !saving) onClose()
          }}
          className="w-full px-3 py-2 text-sm bg-theme-input border border-theme-input rounded-xl text-theme placeholder:text-theme-hint focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)] focus:border-[var(--accent)]"
        />
        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-3.5 py-1.5 text-sm text-theme-hint hover:text-theme transition-colors cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className="px-3.5 py-1.5 text-sm btn-primary disabled:opacity-50 cursor-pointer"
          >
            保存
          </button>
        </div>
      </div>
    </Portal>
  )
}
