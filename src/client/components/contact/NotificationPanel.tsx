import React, { useState } from 'react'
import {
  Bell,
  CheckCheck,
  Trash2,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  UserPlus,
  UserMinus,
  Users,
  ShieldOff,
  Radio,
  Sparkles,
  Loader2,
  RefreshCw,
} from 'lucide-react'
import type { OfficialNotification } from '../../../shared/types'
import { formatMsgTime, shortId } from '../../utils/format'
import { markScrolling } from '../../utils/scrollbar'

function pickEventVisual(eventType: string): { icon: React.ReactNode; badgeClass: string } {
  const upper = eventType.toUpperCase()
  if (upper.includes('ADD_ROBOT') || upper.includes('FRIEND_ADD') || upper.includes('GUILD_CREATE')) {
    return { icon: <UserPlus size={14} />, badgeClass: 'bg-theme-item text-theme-secondary' }
  }
  if (upper.includes('DEL_ROBOT') || upper.includes('FRIEND_DEL') || upper.includes('GUILD_DELETE')) {
    return { icon: <UserMinus size={14} />, badgeClass: 'bg-theme-item text-red-500' }
  }
  if (upper.includes('REJECT')) {
    return { icon: <ShieldOff size={14} />, badgeClass: 'bg-theme-item text-theme-secondary' }
  }
  if (upper.includes('INTERACTION')) {
    return { icon: <Sparkles size={14} />, badgeClass: 'bg-theme-item text-theme-secondary' }
  }
  if (upper.includes('GROUP')) {
    return { icon: <Users size={14} />, badgeClass: 'bg-theme-item text-theme-secondary' }
  }
  if (upper.includes('GUILD') || upper.includes('CHANNEL')) {
    return { icon: <Radio size={14} />, badgeClass: 'bg-theme-item text-theme-secondary' }
  }
  return { icon: <Bell size={14} />, badgeClass: 'bg-theme-item text-theme-secondary' }
}

function formatPrettyJson(raw?: string): string {
  if (!raw) return ''
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

export interface NotificationPanelProps {
  notifications: OfficialNotification[]
  unreadCount: number
  loading: boolean
  onRefresh: () => void
  onMarkRead: (id?: string) => void
  onClearAll: () => void
  onJumpToChat: (channelId: string) => void
}

export const NotificationPanel: React.FC<NotificationPanelProps> = ({
  notifications,
  unreadCount,
  loading,
  onRefresh,
  onMarkRead,
  onClearAll,
  onJumpToChat,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null)

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 hairline-b">
        <div className="flex items-center gap-1.5 text-xs font-medium text-theme-secondary">
          <Bell size={13} />
          <span>官机事件通知</span>
          {unreadCount > 0 && (
            <span className="px-1.5 py-0.25 rounded-full bg-[var(--sys-red)] text-white text-[10px]">
              {unreadCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            title="刷新通知"
            className="p-1.5 text-theme-hint hover:text-theme hover:bg-theme-item rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => onMarkRead()}
              title="全部标记已读"
              className="p-1.5 text-theme-hint hover:text-[var(--accent)] hover:bg-theme-item rounded-lg transition-colors cursor-pointer"
            >
              <CheckCheck size={14} />
            </button>
          )}
          {notifications.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              title="清空通知"
              className="p-1.5 text-theme-hint hover:text-red-500 hover:bg-theme-item rounded-lg transition-colors cursor-pointer"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto webqq-official-scroll" onScroll={(e) => markScrolling(e.currentTarget)}>
        {loading && notifications.length === 0 ? (
          <div className="flex items-center justify-center h-32">
            <Loader2 size={20} className="animate-spin text-[var(--accent)]" />
          </div>
        ) : notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 px-4 text-center text-theme-hint text-xs gap-1.5">
            <Bell size={24} className="opacity-40" />
            <span>暂无事件通知</span>
            <span className="opacity-75">进群、退群、加好友、拒收开关、按钮回调等事件将展示在这里</span>
          </div>
        ) : (
          <div>
            {notifications.map((item) => {
              const visual = pickEventVisual(item.eventType)
              const expanded = expandedId === item.id
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (!item.read) onMarkRead(item.id)
                  }}
                  className={`px-3 py-2.5 hairline-b last:border-b-0 transition-colors ${
                    item.read ? 'hover:bg-theme-item-hover' : 'fill-selected hover:bg-theme-item-hover'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5 ${visual.badgeClass}`}>
                      {visual.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {!item.read && <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] flex-shrink-0" />}
                          <span className="text-xs font-semibold text-theme truncate">{item.title}</span>
                        </div>
                        <span className="text-[10px] text-theme-hint flex-shrink-0">
                          {formatMsgTime(item.timestamp)}
                        </span>
                      </div>

                      {item.description && (
                        <div className="text-xs text-theme-secondary mt-0.5 break-words leading-relaxed">
                          {item.description}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="text-[10px] px-1.5 py-0.25 rounded bg-theme-item text-theme-hint font-mono">
                          {item.eventType}
                        </span>
                        {item.peerId && (
                          <span className="text-[10px] text-theme-hint font-mono">
                            {shortId(item.peerId)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 mt-1.5">
                        {item.channelId && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              if (!item.read) onMarkRead(item.id)
                              onJumpToChat(item.channelId!)
                            }}
                            className="inline-flex items-center gap-0.5 text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            前往会话
                            <ArrowUpRight size={12} />
                          </button>
                        )}
                        {item.rawJson && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setExpandedId(expanded ? null : item.id)
                            }}
                            className="inline-flex items-center gap-0.5 text-[11px] text-theme-hint hover:text-theme cursor-pointer"
                          >
                            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                            原始 JSON
                          </button>
                        )}
                      </div>

                      {expanded && item.rawJson && (
                        <pre className="mt-2 p-2 rounded-lg bg-theme-input border border-theme-divider text-[10px] font-mono text-theme-secondary overflow-x-auto max-h-48 whitespace-pre-wrap break-all">
                          {formatPrettyJson(item.rawJson)}
                        </pre>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export default NotificationPanel
