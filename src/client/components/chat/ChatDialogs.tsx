import React, { useEffect, useMemo, useState } from 'react'
import { Code2, Copy, Loader2, UserX, VolumeX, X } from 'lucide-react'
import type { OfficialMessage, OfficialScope } from '../../../shared/types'
import { formatMsgTime, scopeLabel, shortId } from '../../utils/format'
import { markScrolling } from '../../utils/scrollbar'
import { Portal } from '../common/Portal'

export interface RawMessageJsonDialogProps {
  message: OfficialMessage | null
  onClose: () => void
  onCopyText: (text: string, label?: string) => void
}

function formatJsonString(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

export const RawMessageJsonDialog: React.FC<RawMessageJsonDialogProps> = ({
  message,
  onClose,
  onCopyText,
}) => {
  const hasRawJson = Boolean(message?.rawJson && message.rawJson.trim().length > 0)
  const [tab, setTab] = useState<'raw' | 'normalized'>(hasRawJson ? 'raw' : 'normalized')

  useEffect(() => {
    setTab(message?.rawJson && message.rawJson.trim().length > 0 ? 'raw' : 'normalized')
  }, [message?.id, message?.rawJson])

  useEffect(() => {
    if (!message) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [message, onClose])

  const formattedRaw = useMemo(() => {
    if (!message?.rawJson) return ''
    return formatJsonString(message.rawJson)
  }, [message?.rawJson])

  const formattedNormalized = useMemo(() => {
    if (!message) return ''
    const { rawJson: _ignored, ...rest } = message
    try {
      return JSON.stringify(rest, null, 2)
    } catch {
      return String(rest)
    }
  }, [message])

  if (!message) return null

  const activeText = tab === 'raw' && hasRawJson ? formattedRaw : formattedNormalized

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[9998] flex items-center justify-center scrim p-4"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label="查看消息 JSON"
      >
      <div
        className="glass glass-thick r-panel glass-pop w-[92vw] max-w-[680px] max-h-[82vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 hairline-b shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Code2 size={18} className="text-[var(--accent)] shrink-0" />
            <h3 className="text-sm font-semibold text-theme truncate">消息原始数据</h3>
            <span className="text-[11px] px-2 py-0.5 r-capsule bg-theme-item text-theme-secondary border border-theme-divider whitespace-nowrap shrink-0">
              {scopeLabel(message.scope)}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onCopyText(activeText, '消息 JSON')}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs r-inner bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Copy size={13} className="shrink-0" />
              <span>复制 JSON</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 r-inner text-theme-hint hover:text-theme hover:bg-theme-item transition-colors cursor-pointer shrink-0"
              title="关闭"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Metadata strip */}
        <div className="px-4 py-2 fill-quiet hairline-b flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-theme-secondary shrink-0">
          <span className="font-mono break-all">
            <span className="text-theme-hint">msgId: </span>
            {message.msgId || '(空)'}
          </span>
          <span className="font-mono break-all">
            <span className="text-theme-hint">senderId: </span>
            {message.senderId || '(空)'}
          </span>
          <span>
            <span className="text-theme-hint">时间: </span>
            {formatMsgTime(message.timestamp)}
          </span>
          {message.sendMode && (
            <span>
              <span className="text-theme-hint">发送方式: </span>
              {message.sendMode}
            </span>
          )}
          {message.passiveMsgId && (
            <span className="font-mono break-all">
              <span className="text-theme-hint">passiveMsgId: </span>
              {message.passiveMsgId}
            </span>
          )}
          {message.recalled && <span className="text-red-500 font-medium">已撤回</span>}
        </div>

        {/* Tab switch */}
        <div className="flex items-center gap-1 px-4 pt-2 hairline-b shrink-0">
          {hasRawJson && (
            <button
              type="button"
              onClick={() => setTab('raw')}
              className={`px-3 py-1.5 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'raw'
                  ? 'border-[var(--accent)] text-[var(--accent)]'
                  : 'border-transparent text-theme-secondary hover:text-theme'
              }`}
            >
              原始协议 JSON
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('normalized')}
            className={`px-3 py-1.5 text-xs font-medium border-b-2 -mb-px transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              tab === 'normalized' || !hasRawJson
                ? 'border-[var(--accent)] text-[var(--accent)]'
                : 'border-transparent text-theme-secondary hover:text-theme'
            }`}
          >
            规范化消息对象
          </button>
        </div>

        {/* JSON body */}
        <div className="flex-1 overflow-auto p-4 webqq-official-scroll" onScroll={(e) => markScrolling(e.currentTarget)}>
          <pre className="text-xs font-mono text-theme bg-theme-input border border-theme-divider r-control p-3.5 overflow-x-auto whitespace-pre-wrap break-all leading-relaxed select-text webqq-official-scroll">
            {activeText}
          </pre>
        </div>
      </div>
    </div>
    </Portal>
  )
}

export const MAX_MUTE_SECONDS = 30 * 86400

const MUTE_PRESETS: readonly { label: string; seconds: number }[] = [
  { label: '1 分钟', seconds: 60 },
  { label: '10 分钟', seconds: 600 },
  { label: '1 小时', seconds: 3600 },
  { label: '12 小时', seconds: 43200 },
  { label: '1 天', seconds: 86400 },
  { label: '7 天', seconds: 604800 },
]

export function formatMuteDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.min(MAX_MUTE_SECONDS, Math.floor(totalSeconds)))
  if (clamped <= 0) return '0 秒'
  const days = Math.floor(clamped / 86400)
  const hours = Math.floor((clamped % 86400) / 3600)
  const minutes = Math.floor((clamped % 3600) / 60)
  const seconds = clamped % 60
  const parts: string[] = []
  if (days > 0) parts.push(`${days} 天`)
  if (hours > 0) parts.push(`${hours} 小时`)
  if (minutes > 0) parts.push(`${minutes} 分钟`)
  if (seconds > 0) parts.push(`${seconds} 秒`)
  return parts.join(' ')
}

function splitMuteDuration(totalSeconds: number): {
  days: number
  hours: number
  minutes: number
  seconds: number
} {
  const clamped = Math.max(0, Math.min(MAX_MUTE_SECONDS, Math.floor(totalSeconds)))
  return {
    days: Math.floor(clamped / 86400),
    hours: Math.floor((clamped % 86400) / 3600),
    minutes: Math.floor((clamped % 3600) / 60),
    seconds: clamped % 60,
  }
}

export interface MuteDialogProps {
  open: boolean
  targetName: string
  targetId?: string
  submitting?: boolean
  onConfirm: (durationSeconds: number) => Promise<void> | void
  onClose: () => void
}

export const MuteDialog: React.FC<MuteDialogProps> = ({
  open,
  targetName,
  targetId,
  submitting = false,
  onConfirm,
  onClose,
}) => {
  const [days, setDays] = useState(0)
  const [hours, setHours] = useState(0)
  const [minutes, setMinutes] = useState(10)
  const [seconds, setSeconds] = useState(0)
  const [pendingAction, setPendingAction] = useState<'mute' | 'unmute' | null>(null)

  useEffect(() => {
    if (!open) return
    setDays(0)
    setHours(0)
    setMinutes(10)
    setSeconds(0)
    setPendingAction(null)
  }, [open, targetId, targetName])

  useEffect(() => {
    if (!submitting) setPendingAction(null)
  }, [submitting])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, submitting, onClose])

  if (!open) return null

  const totalSeconds = Math.min(
    MAX_MUTE_SECONDS,
    days * 86400 + hours * 3600 + minutes * 60 + seconds,
  )

  const applyPreset = (presetSeconds: number) => {
    const split = splitMuteDuration(presetSeconds)
    setDays(split.days)
    setHours(split.hours)
    setMinutes(split.minutes)
    setSeconds(split.seconds)
  }

  const updateParts = (next: { days?: number; hours?: number; minutes?: number; seconds?: number }) => {
    const d = Math.max(0, Math.min(30, next.days ?? days))
    if (d >= 30) {
      setDays(30)
      setHours(0)
      setMinutes(0)
      setSeconds(0)
      return
    }
    setDays(d)
    setHours(Math.max(0, Math.min(23, next.hours ?? hours)))
    setMinutes(Math.max(0, Math.min(59, next.minutes ?? minutes)))
    setSeconds(Math.max(0, Math.min(59, next.seconds ?? seconds)))
  }

  const handleConfirmMute = () => {
    if (submitting || totalSeconds <= 0) return
    setPendingAction('mute')
    void onConfirm(totalSeconds)
  }

  const handleUnmute = () => {
    if (submitting) return
    setPendingAction('unmute')
    void onConfirm(0)
  }

  const parseInputInt = (raw: string) => {
    const parsed = Number.parseInt(raw, 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  }

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[9998] flex items-center justify-center scrim p-4"
        onClick={() => {
          if (!submitting) onClose()
        }}
        role="dialog"
        aria-modal="true"
        aria-label={`禁言 ${targetName}`}
      >
      <div
        className="glass glass-thick glass-dense r-panel glass-pop w-[92vw] max-w-[420px] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 hairline-b">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 r-inner bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <VolumeX size={16} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-theme truncate">禁言 {targetName}</h3>
              {targetId && (
                <div className="text-[11px] text-theme-hint font-mono truncate" title={targetId}>
                  {shortId(targetId, 8, 6)}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 r-inner text-theme-hint hover:text-theme hover:bg-theme-item transition-colors cursor-pointer disabled:opacity-40 shrink-0"
            title="关闭"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          {/* Quick presets */}
          <div className="space-y-1.5">
            <div className="text-xs text-theme-secondary">快捷时长</div>
            <div className="flex flex-wrap gap-1.5">
              {MUTE_PRESETS.map((preset) => {
                const active = totalSeconds === preset.seconds
                return (
                  <button
                    key={preset.seconds}
                    type="button"
                    disabled={submitting}
                    onClick={() => applyPreset(preset.seconds)}
                    className={`px-2.5 py-1 text-xs r-capsule border transition-all cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      active
                        ? 'fill-selected border-[var(--accent-ring)] text-[var(--accent)] font-medium'
                        : 'bg-theme-item border-theme-divider text-theme-secondary hover:text-theme hover:bg-theme-item-hover'
                    }`}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* 4-column custom duration inputs */}
          <div className="space-y-2">
            <div className="text-xs text-theme-secondary">自定义时长</div>
            <div className="grid grid-cols-4 gap-2">
              <label className="flex flex-col items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={30}
                  disabled={submitting}
                  value={days}
                  onChange={(e) => updateParts({ days: parseInputInt(e.target.value) })}
                  className="w-full px-2 py-2 text-center text-sm font-mono tnum bg-theme-input border border-theme-input r-control text-theme outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] disabled:opacity-50"
                />
                <span className="text-xs text-theme-muted">天</span>
              </label>

              <label className="flex flex-col items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={23}
                  disabled={submitting || days >= 30}
                  value={hours}
                  onChange={(e) => updateParts({ hours: parseInputInt(e.target.value) })}
                  className="w-full px-2 py-2 text-center text-sm font-mono tnum bg-theme-input border border-theme-input r-control text-theme outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] disabled:opacity-50"
                />
                <span className="text-xs text-theme-muted">时</span>
              </label>

              <label className="flex flex-col items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={59}
                  disabled={submitting || days >= 30}
                  value={minutes}
                  onChange={(e) => updateParts({ minutes: parseInputInt(e.target.value) })}
                  className="w-full px-2 py-2 text-center text-sm font-mono tnum bg-theme-input border border-theme-input r-control text-theme outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] disabled:opacity-50"
                />
                <span className="text-xs text-theme-muted">分</span>
              </label>

              <label className="flex flex-col items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={59}
                  disabled={submitting || days >= 30}
                  value={seconds}
                  onChange={(e) => updateParts({ seconds: parseInputInt(e.target.value) })}
                  className="w-full px-2 py-2 text-center text-sm font-mono tnum bg-theme-input border border-theme-input r-control text-theme outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] disabled:opacity-50"
                />
                <span className="text-xs text-theme-muted">秒</span>
              </label>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-theme-hint pt-0.5">
              <span>
                当前设置：
                <span className="text-theme-secondary font-medium">
                  {totalSeconds > 0 ? formatMuteDuration(totalSeconds) : '未选择时长'}
                </span>
              </span>
              <span className="whitespace-nowrap shrink-0">最长 30 天</span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 hairline-t fill-quiet flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            disabled={submitting}
            onClick={handleUnmute}
            className="btn-glass px-3.5 py-1.5 text-xs text-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {submitting && pendingAction === 'unmute' && (
              <Loader2 size={13} className="animate-spin shrink-0" />
            )}
            <span>解除禁言</span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="btn-glass px-3.5 py-1.5 text-xs whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submitting || totalSeconds <= 0}
              onClick={handleConfirmMute}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 r-capsule gradient-primary text-white text-xs font-medium hover:brightness-105 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              {submitting && pendingAction === 'mute' && (
                <Loader2 size={13} className="animate-spin shrink-0" />
              )}
              <span>确定禁言</span>
            </button>
          </div>
        </div>
      </div>
    </div>
    </Portal>
  )
}

export interface KickDialogProps {
  open: boolean
  targetName: string
  targetId: string
  scope: OfficialScope
  submitting?: boolean
  onConfirm: (permanent: boolean) => Promise<void> | void
  onClose: () => void
}

export const KickDialog: React.FC<KickDialogProps> = ({
  open,
  targetName,
  targetId,
  scope,
  submitting = false,
  onConfirm,
  onClose,
}) => {
  const [permanent, setPermanent] = useState(false)

  useEffect(() => {
    if (!open) return
    setPermanent(false)
  }, [open, targetId, targetName])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, submitting, onClose])

  if (!open) return null

  const isGroup = scope === 'group'
  const placeLabel = isGroup ? '群聊' : '频道'

  const handleConfirm = () => {
    if (submitting) return
    void onConfirm(isGroup ? permanent : false)
  }

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[9998] flex items-center justify-center scrim p-4"
        onClick={() => {
          if (!submitting) onClose()
        }}
        role="dialog"
        aria-modal="true"
        aria-label={`移出${placeLabel}`}
      >
      <div
        className="glass glass-thick glass-dense r-panel glass-pop w-[92vw] max-w-[400px] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 hairline-b">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 r-inner bg-red-500/10 flex items-center justify-center shrink-0">
              <UserX size={18} className="text-red-500" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-theme truncate">移出{placeLabel}</h3>
              {targetId && (
                <div className="text-[11px] text-theme-hint font-mono truncate" title={targetId}>
                  {shortId(targetId, 8, 6)}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 r-inner text-theme-hint hover:text-theme hover:bg-theme-item transition-colors cursor-pointer disabled:opacity-40 shrink-0"
            title="关闭"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-3.5">
          <p className="text-sm text-theme leading-relaxed break-words">
            确定要将「<span className="font-semibold">{targetName}</span>」移出该{placeLabel}吗？
          </p>

          {targetId && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 r-inner bg-theme-item border border-theme-divider text-xs text-theme-secondary max-w-full">
              <span className="text-theme-hint shrink-0">用户 ID</span>
              <span className="font-mono truncate" title={targetId}>
                {shortId(targetId, 8, 6)}
              </span>
            </div>
          )}

          {isGroup && (
            <label className="flex items-center gap-2 px-3 py-2.5 r-control bg-theme-item border border-theme-divider text-xs text-theme-secondary hover:text-theme transition-colors cursor-pointer select-none">
              <input
                type="checkbox"
                checked={permanent}
                disabled={submitting}
                onChange={(e) => setPermanent(e.target.checked)}
                className="w-3.5 h-3.5 accent-[var(--accent)] cursor-pointer shrink-0"
              />
              <span>同时加入黑名单（拒绝再次加群）</span>
            </label>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 hairline-t fill-quiet flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="btn-glass px-3.5 py-1.5 text-xs whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 r-control bg-red-500 hover:bg-red-600 text-white text-xs font-medium active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            {submitting && <Loader2 size={13} className="animate-spin shrink-0" />}
            <span>确认移出</span>
          </button>
        </div>
      </div>
    </div>
    </Portal>
  )
}

export default RawMessageJsonDialog
