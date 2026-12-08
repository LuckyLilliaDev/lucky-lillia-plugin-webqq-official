import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Crown, Shield, Users } from 'lucide-react'
import type { OfficialMember } from '../../../shared/types'
import { shortId } from '../../utils/format'
import { markScrolling } from '../../utils/scrollbar'

export interface MentionSelection {
  userId?: string
  name: string
  all?: boolean
}

export interface MentionPickerProps {
  members: OfficialMember[]
  query: string
  allowAll?: boolean
  onSelect: (selection: MentionSelection) => void
  onClose: () => void
}

type MentionEntry =
  | { kind: 'all'; key: string; name: string }
  | { kind: 'member'; key: string; member: OfficialMember; displayName: string }

const MemberAvatar: React.FC<{ avatar: string; name: string }> = ({ avatar, name }) => {
  const [failed, setFailed] = useState(false)
  if (!avatar || failed) {
    const initial = Array.from(name.trim())[0]?.toUpperCase() || '?'
    return (
      <div className="w-7 h-7 r-capsule shrink-0 bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-ring)] text-xs font-medium flex items-center justify-center">
        {initial}
      </div>
    )
  }
  return (
    <img
      src={avatar}
      alt={name}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-7 h-7 r-capsule object-cover shrink-0 bg-theme-item"
    />
  )
}

export const MentionPicker: React.FC<MentionPickerProps> = ({
  members,
  query,
  allowAll = true,
  onSelect,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)

  const entries = useMemo<MentionEntry[]>(() => {
    const lower = query.trim().toLowerCase()
    const list: MentionEntry[] = []

    if (allowAll) {
      const matchesAll =
        !lower ||
        '全体成员'.includes(lower) ||
        'all'.includes(lower) ||
        'everyone'.includes(lower)
      if (matchesAll) {
        list.push({ kind: 'all', key: '__all__', name: '全体成员' })
      }
    }

    for (const member of members) {
      const displayName = member.remark || member.name || shortId(member.userId)
      if (lower) {
        const hit =
          displayName.toLowerCase().includes(lower) ||
          member.name.toLowerCase().includes(lower) ||
          (member.remark && member.remark.toLowerCase().includes(lower)) ||
          member.userId.toLowerCase().includes(lower)
        if (!hit) continue
      }
      list.push({
        kind: 'member',
        key: member.userId,
        member,
        displayName,
      })
      if (list.length >= 25) break
    }

    return list
  }, [members, query, allowAll])

  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex((i) => Math.min(i + 1, Math.max(0, entries.length - 1)))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex((i) => Math.max(i - 1, 0))
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        const current = entries[selectedIndex]
        if (current) {
          if (current.kind === 'all') {
            onSelect({ all: true, name: '全体成员' })
          } else {
            onSelect({ userId: current.member.userId, name: current.displayName })
          }
        }
      } else if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [entries, selectedIndex, onSelect, onClose])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [onClose])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const selectedEl = container.querySelector(`[data-mention-index="${selectedIndex}"]`)
    if (selectedEl) {
      selectedEl.scrollIntoView({ block: 'nearest' })
    }
  }, [selectedIndex])

  const getRoleIcon = (role?: string) => {
    if (role === 'owner') return <Crown size={12} className="text-[var(--accent)] shrink-0" />
    if (role === 'admin') return <Shield size={12} className="text-theme-secondary shrink-0" />
    return null
  }

  return (
    <div
      ref={containerRef}
      className="absolute bottom-full left-0 mb-2 z-50 glass glass-thick glass-dense r-card glass-pop origin-bottom-left overflow-hidden min-w-[240px]"
      style={{ maxWidth: 'min(320px, calc(100vw - 1.5rem))' }}
    >
      <div className="px-3 py-1.5 text-[11px] text-theme-hint hairline-b flex items-center justify-between gap-2">
        <span className="whitespace-nowrap">选择 @ 提及对象</span>
        {members.length === 0 && <span className="whitespace-nowrap">仅显示已记录成员</span>}
      </div>
      {entries.length === 0 ? (
        <div className="py-4 px-4 text-xs text-theme-muted text-center">
          {query ? '没有匹配的成员' : '暂无已记录成员'}
        </div>
      ) : (
        <div className="max-h-[220px] overflow-y-auto py-1 webqq-official-scroll" onScroll={(e) => markScrolling(e.currentTarget)}>
          {entries.map((entry, index) => {
            const isSelected = index === selectedIndex
            if (entry.kind === 'all') {
              return (
                <button
                  key={entry.key}
                  type="button"
                  data-mention-index={index}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    onSelect({ all: true, name: '全体成员' })
                  }}
                  onMouseEnter={() => setSelectedIndex(index)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors cursor-pointer ${
                    isSelected ? 'fill-selected' : 'hover:bg-theme-item-hover'
                  }`}
                >
                  <div className="w-7 h-7 r-capsule shrink-0 bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                    <Users size={15} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-theme truncate">@全体成员</div>
                    <div className="text-[11px] text-theme-hint truncate">提醒会话内所有成员</div>
                  </div>
                </button>
              )
            }

            const { member, displayName } = entry
            return (
              <button
                key={entry.key}
                type="button"
                data-mention-index={index}
                onMouseDown={(e) => {
                  e.preventDefault()
                  onSelect({ userId: member.userId, name: displayName })
                }}
                onMouseEnter={() => setSelectedIndex(index)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors cursor-pointer ${
                  isSelected ? 'fill-selected' : 'hover:bg-theme-item-hover'
                }`}
              >
                <MemberAvatar avatar={member.avatar} name={displayName} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-sm text-theme truncate">{displayName}</span>
                    {getRoleIcon(member.role)}
                  </div>
                  <div className="text-[11px] text-theme-hint truncate font-mono">
                    {member.remark && member.remark !== member.name
                      ? `${member.name} · ${shortId(member.userId)}`
                      : shortId(member.userId)}
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default MentionPicker
