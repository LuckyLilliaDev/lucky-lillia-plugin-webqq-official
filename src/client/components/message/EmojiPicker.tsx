import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import {
  QQ_FACE_IDS,
  UNICODE_EMOJI_LIST,
  getFaceImageUrl,
  getFaceName,
} from '../../utils/faceData'
import { markScrolling } from '../../utils/scrollbar'

export type EmojiPickerTab = 'qq' | 'emoji'
export type EmojiPickerScope = 'chat' | 'reaction'

export interface RecentEmojiItem {
  type: 'face' | 'emoji'
  faceId?: number
  codePoint?: number
  char?: string
}

interface EmojiPickerMemory {
  tab: EmojiPickerTab
  scrollTop: Record<EmojiPickerTab, number>
}

const RECENT_KEY_PREFIX = 'webqq-official-emoji-recent'
const STATE_KEY_PREFIX = 'webqq-official-emoji-state'
const MAX_RECENT = 8

const loadedFaceCache = new Set<number>()
const memoryStateCache = new Map<string, EmojiPickerMemory>()

function storageSuffix(accountKey?: string): string {
  return accountKey ? `:${accountKey}` : ''
}

function getRecentStorageKey(accountKey?: string): string {
  return `${RECENT_KEY_PREFIX}${storageSuffix(accountKey)}`
}

function getStateStorageKey(scope: EmojiPickerScope, accountKey?: string): string {
  return `${STATE_KEY_PREFIX}-${scope}${storageSuffix(accountKey)}`
}

function defaultMemory(): EmojiPickerMemory {
  return { tab: 'qq', scrollTop: { qq: 0, emoji: 0 } }
}

function sanitizeScrollTop(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0
  return Math.round(value)
}

function loadPickerMemory(scope: EmojiPickerScope, accountKey?: string): EmojiPickerMemory {
  const key = getStateStorageKey(scope, accountKey)
  const cached = memoryStateCache.get(key)
  if (cached) return cached

  let state = defaultMemory()
  try {
    const raw = localStorage.getItem(key)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const tab: EmojiPickerTab = parsed.tab === 'emoji' ? 'emoji' : 'qq'
      const scroll = (parsed.scrollTop && typeof parsed.scrollTop === 'object')
        ? parsed.scrollTop as Record<string, unknown>
        : {}
      state = {
        tab,
        scrollTop: {
          qq: sanitizeScrollTop(scroll.qq),
          emoji: sanitizeScrollTop(scroll.emoji),
        },
      }
    }
  } catch {
    state = defaultMemory()
  }
  memoryStateCache.set(key, state)
  return state
}

function savePickerMemory(scope: EmojiPickerScope, state: EmojiPickerMemory, accountKey?: string, persist = true): void {
  const key = getStateStorageKey(scope, accountKey)
  memoryStateCache.set(key, state)
  if (!persist) return
  try {
    localStorage.setItem(key, JSON.stringify(state))
  } catch { /* ignore storage quota errors */ }
}

function getRecentEmojis(accountKey?: string): RecentEmojiItem[] {
  try {
    const stored = localStorage.getItem(getRecentStorageKey(accountKey))
    if (!stored) return []
    const parsed = JSON.parse(stored)
    if (!Array.isArray(parsed)) return []
    return parsed.slice(0, MAX_RECENT)
  } catch {
    return []
  }
}

function addRecentEmoji(item: RecentEmojiItem, accountKey?: string): RecentEmojiItem[] {
  const recent = getRecentEmojis(accountKey).filter(r => {
    if (r.type !== item.type) return true
    if (r.type === 'face') return r.faceId !== item.faceId
    return r.codePoint !== item.codePoint
  })
  recent.unshift(item)
  const next = recent.slice(0, MAX_RECENT)
  try {
    localStorage.setItem(getRecentStorageKey(accountKey), JSON.stringify(next))
  } catch { /* ignore */ }
  return next
}

export interface EmojiPickerProps {
  onSelect: (faceId: number) => void
  onSelectEmoji?: (emoji: string) => void
  onClose: () => void
  position?: { x: number; y: number }
  inline?: boolean
  scope?: EmojiPickerScope
  accountKey?: string
  showQQFaces?: boolean
  triggerRef?: React.RefObject<HTMLElement | null>
}

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  onSelect,
  onSelectEmoji,
  onClose,
  position,
  inline,
  scope = 'chat',
  accountKey,
  showQQFaces = true,
  triggerRef,
}) => {
  const [loadedFaces, setLoadedFaces] = useState<Set<number>>(() => new Set(loadedFaceCache))
  const [recentEmojis, setRecentEmojis] = useState<RecentEmojiItem[]>(() => getRecentEmojis(accountKey))
  const [activeTab, setActiveTab] = useState<EmojiPickerTab>(() => {
    if (!showQQFaces) return 'emoji'
    return loadPickerMemory(scope, accountKey).tab
  })

  const pickerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const pendingRestoreTabRef = useRef<EmojiPickerTab | null>(activeTab)
  const persistTimerRef = useRef<number | null>(null)

  const effectiveTab: EmojiPickerTab = !showQQFaces ? 'emoji' : activeTab
  const effectiveTabRef = useRef<EmojiPickerTab>(effectiveTab)
  effectiveTabRef.current = effectiveTab

  const restoreScrollForTab = useCallback((tab: EmojiPickerTab) => {
    const el = contentRef.current
    if (!el) return
    const saved = loadPickerMemory(scope, accountKey)
    el.scrollTop = saved.scrollTop[tab] || 0
    pendingRestoreTabRef.current = null
  }, [scope, accountKey])

  const persistCurrentScroll = useCallback(() => {
    const tab = effectiveTabRef.current
    const current = loadPickerMemory(scope, accountKey)
    const next: EmojiPickerMemory = {
      tab: current.tab,
      scrollTop: {
        ...current.scrollTop,
        ...(pendingRestoreTabRef.current !== tab && contentRef.current
          ? { [tab]: sanitizeScrollTop(contentRef.current.scrollTop) }
          : {}),
      },
    }
    savePickerMemory(scope, next, accountKey, true)
  }, [scope, accountKey])

  useLayoutEffect(() => {
    restoreScrollForTab(effectiveTab)
  }, [effectiveTab, restoreScrollForTab])

  const handleScroll = useCallback(() => {
    const el = contentRef.current
    if (!el) return
    markScrolling(el)
    const tab = effectiveTabRef.current
    if (pendingRestoreTabRef.current === tab) return
    const current = loadPickerMemory(scope, accountKey)
    savePickerMemory(
      scope,
      {
        tab: current.tab,
        scrollTop: { ...current.scrollTop, [tab]: sanitizeScrollTop(el.scrollTop) },
      },
      accountKey,
      false,
    )
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current)
    }
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null
      persistCurrentScroll()
    }, 150)
  }, [scope, accountKey, persistCurrentScroll])

  useEffect(() => {
    return () => {
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current)
        persistTimerRef.current = null
      }
      persistCurrentScroll()
    }
  }, [persistCurrentScroll])

  const handleTabChange = useCallback((tab: EmojiPickerTab) => {
    if (tab === effectiveTabRef.current) return
    const current = loadPickerMemory(scope, accountKey)
    const nextScroll = pendingRestoreTabRef.current !== effectiveTabRef.current && contentRef.current
      ? { ...current.scrollTop, [effectiveTabRef.current]: sanitizeScrollTop(contentRef.current.scrollTop) }
      : { ...current.scrollTop }
    pendingRestoreTabRef.current = tab
    savePickerMemory(scope, { tab, scrollTop: nextScroll }, accountKey, true)
    setActiveTab(tab)
  }, [scope, accountKey])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node
      if (pickerRef.current?.contains(target)) return
      if (triggerRef?.current?.contains(target)) return
      onClose()
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, triggerRef])

  const handleFaceLoad = useCallback((faceId: number) => {
    if (loadedFaceCache.has(faceId)) return
    loadedFaceCache.add(faceId)
    setLoadedFaces(prev => {
      const next = new Set(prev)
      next.add(faceId)
      return next
    })
  }, [])

  const handleSelectFace = (faceId: number) => {
    persistCurrentScroll()
    setRecentEmojis(addRecentEmoji({ type: 'face', faceId }, accountKey))
    onSelect(faceId)
  }

  const handleSelectEmoji = (codePoint: number, char: string) => {
    persistCurrentScroll()
    setRecentEmojis(addRecentEmoji({ type: 'emoji', codePoint, char }, accountKey))
    onSelectEmoji?.(char)
  }

  const visibleRecent = showQQFaces ? recentEmojis : recentEmojis.filter(item => item.type === 'emoji')

  const tabs: { id: EmojiPickerTab; label: string }[] = showQQFaces
    ? [
        { id: 'qq', label: 'QQ表情' },
        { id: 'emoji', label: 'Emoji' },
      ]
    : [{ id: 'emoji', label: 'Emoji' }]

  return (
    <div
      ref={pickerRef}
      className={`${inline ? '' : 'absolute bottom-full left-0 mb-2'} glass glass-thick glass-dense r-card glass-pop origin-bottom-left z-50 w-[320px] max-w-[calc(100vw-2rem)]`}
      style={position ? { left: position.x, bottom: position.y } : undefined}
    >
      <div className="flex hairline-b">
        {tabs.map((tab) => {
          const isActive = effectiveTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              className={`flex-1 px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors cursor-pointer ${
                isActive
                  ? 'text-[var(--accent)] border-[var(--accent)] font-medium'
                  : 'text-theme-secondary border-transparent hover:text-theme'
              }`}
              onClick={() => handleTabChange(tab.id)}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      <div ref={contentRef} onScroll={handleScroll} className="p-2 h-[280px] max-h-[45dvh] overflow-y-auto webqq-official-scroll">
        {visibleRecent.length > 0 && (
          <>
            <div className="text-xs text-theme-hint mb-1">最近使用</div>
            <div className="grid grid-cols-8 gap-1 mb-2 pb-2 hairline-b">
              {visibleRecent.map((item) => {
                if (item.type === 'face' && item.faceId !== undefined) {
                  const name = getFaceName(item.faceId)
                  return (
                    <button
                      key={`recent-face-${item.faceId}`}
                      type="button"
                      onClick={() => handleSelectFace(item.faceId!)}
                      className="w-full aspect-square max-w-8 mx-auto flex items-center justify-center hover:bg-theme-item rounded transition-colors cursor-pointer"
                      title={name}
                    >
                      <img src={getFaceImageUrl(item.faceId)} alt={name} className="w-6 h-6" />
                    </button>
                  )
                }
                if (item.type === 'emoji' && item.char) {
                  return (
                    <button
                      key={`recent-emoji-${item.codePoint}`}
                      type="button"
                      onClick={() => handleSelectEmoji(item.codePoint!, item.char!)}
                      className="w-full aspect-square max-w-8 mx-auto flex items-center justify-center hover:bg-theme-item rounded transition-colors text-xl cursor-pointer"
                      title={item.char}
                    >
                      {item.char}
                    </button>
                  )
                }
                return null
              })}
            </div>
          </>
        )}
        {effectiveTab === 'qq' ? (
          <>
            {visibleRecent.length > 0 && <div className="text-xs text-theme-hint mb-1">全部</div>}
            <div className="grid grid-cols-8 gap-1">
              {QQ_FACE_IDS.map((faceId) => {
                const name = getFaceName(faceId)
                return (
                  <button
                    key={faceId}
                    type="button"
                    onClick={() => handleSelectFace(faceId)}
                    className="w-full aspect-square max-w-8 mx-auto flex items-center justify-center hover:bg-theme-item rounded transition-colors cursor-pointer"
                    title={name}
                  >
                    <img
                      src={getFaceImageUrl(faceId)}
                      alt={name}
                      loading="lazy"
                      className={`w-6 h-6 transition-opacity ${loadedFaces.has(faceId) ? 'opacity-100' : 'opacity-0'}`}
                      onLoad={() => handleFaceLoad(faceId)}
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none'
                      }}
                    />
                  </button>
                )
              })}
            </div>
          </>
        ) : (
          <>
            {visibleRecent.length > 0 && <div className="text-xs text-theme-hint mb-1">全部</div>}
            <div className="grid grid-cols-8 gap-1">
              {UNICODE_EMOJI_LIST.map(({ codePoint, char }) => (
                <button
                  key={codePoint}
                  type="button"
                  onClick={() => handleSelectEmoji(codePoint, char)}
                  className="w-full aspect-square max-w-8 mx-auto flex items-center justify-center hover:bg-theme-item rounded transition-colors text-xl cursor-pointer"
                  title={char}
                >
                  {char}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default EmojiPicker
