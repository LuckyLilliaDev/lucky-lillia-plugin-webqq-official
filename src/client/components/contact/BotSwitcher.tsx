import React, { useState, useRef, useEffect } from 'react'
import { Bot, ChevronDown, Check, Wifi, WifiOff } from 'lucide-react'
import type { OfficialBotInfo } from '../../../shared/types'

const STATUS_META: Record<number, { label: string; dotClass: string }> = {
  1: { label: '在线', dotClass: 'bg-[var(--sys-green)]' },
  2: { label: '连接中', dotClass: 'bg-[var(--accent)] animate-pulse' },
  3: { label: '断开中', dotClass: 'bg-[var(--sys-gray)]' },
  4: { label: '重连中', dotClass: 'bg-[var(--accent)] animate-pulse' },
  0: { label: '离线', dotClass: 'bg-[var(--sys-gray)]' },
}

export interface BotSwitcherProps {
  bots: OfficialBotInfo[]
  activeBotSid: string | null
  sseConnected: boolean
  onSelectBot: (sid: string) => void
}

export const BotSwitcher: React.FC<BotSwitcherProps> = ({
  bots,
  activeBotSid,
  sseConnected,
  onSelectBot,
}) => {
  const [open, setOpen] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState<Record<string, boolean>>({})
  const wrapperRef = useRef<HTMLDivElement>(null)

  const activeBot = bots.find(b => b.sid === activeBotSid) ?? bots[0] ?? null
  const multiple = bots.length > 1

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  if (!activeBot) {
    return (
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center flex-shrink-0">
          <Bot size={18} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-medium text-theme truncate">未连接官机</div>
          <div className="text-[11px] text-theme-hint">等待官方机器人上线</div>
        </div>
      </div>
    )
  }

  const status = STATUS_META[activeBot.status] ?? STATUS_META[0]
  const displayName = activeBot.name || `官机 ${activeBot.appId}`

  const renderAvatar = (bot: OfficialBotInfo, sizeClass = 'w-9 h-9') => {
    if (bot.avatar && !avatarFailed[bot.sid]) {
      return (
        <img
          src={bot.avatar}
          alt={bot.name || bot.appId}
          referrerPolicy="no-referrer"
          className={`${sizeClass} rounded-full object-cover flex-shrink-0`}
          onError={() => setAvatarFailed(prev => ({ ...prev, [bot.sid]: true }))}
        />
      )
    }
    return (
      <div className={`${sizeClass} rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center flex-shrink-0`}>
        <Bot size={18} />
      </div>
    )
  }

  return (
    <div ref={wrapperRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => multiple && setOpen(v => !v)}
        className={`w-full flex items-center gap-2.5 text-left rounded-xl p-1 -m-1 transition-colors ${
          multiple ? 'hover:bg-theme-item-hover cursor-pointer' : 'cursor-default'
        }`}
        title={multiple ? '切换官方机器人账号' : `${displayName} (AppID: ${activeBot.appId})`}
      >
        <div className="relative flex-shrink-0">
          {renderAvatar(activeBot)}
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[rgb(var(--glass-tint))] ${status.dotClass}`}
            title={status.label}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-semibold text-theme truncate">{displayName}</span>
            {multiple && (
              <ChevronDown
                size={14}
                className={`text-theme-hint flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
              />
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-theme-hint truncate">
            <span className="truncate">AppID {activeBot.appId}</span>
            <span className="opacity-50">·</span>
            <span className="inline-flex items-center gap-0.5 flex-shrink-0" title={sseConnected ? '实时推送已连接' : '实时推送重连中'}>
              {sseConnected
                ? <Wifi size={10} className="text-[var(--accent)]" />
                : <WifiOff size={10} className="text-theme-hint" />}
              <span>{status.label}</span>
            </span>
          </div>
        </div>
      </button>

      {open && multiple && (
        <div className="absolute left-0 right-0 top-full mt-2 z-50 glass glass-thick glass-dense r-card glass-pop py-1.5">
          <div className="px-3 py-1 text-[11px] text-theme-hint font-medium">
            选择官方机器人 ({bots.length})
          </div>
          {bots.map((bot) => {
            const botStatus = STATUS_META[bot.status] ?? STATUS_META[0]
            const selected = bot.sid === activeBot.sid
            return (
              <button
                key={bot.sid}
                type="button"
                onClick={() => {
                  setOpen(false)
                  onSelectBot(bot.sid)
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors cursor-pointer ${
                  selected ? 'fill-selected' : 'hover:bg-theme-item-hover'
                }`}
              >
                <div className="relative flex-shrink-0">
                  {renderAvatar(bot, 'w-8 h-8')}
                  <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[rgb(var(--glass-tint))] ${botStatus.dotClass}`} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-theme truncate">{bot.name || `官机 ${bot.appId}`}</div>
                  <div className="text-[11px] text-theme-hint truncate">AppID {bot.appId} · {botStatus.label}</div>
                </div>
                {selected && <Check size={15} className="text-[var(--accent)] flex-shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default BotSwitcher
