import React, { useState } from 'react'
import { ExternalLink, PencilLine, Sparkles, Zap } from 'lucide-react'
import type {
  OfficialKeyboardButton,
  OfficialKeyboardRow,
  OfficialMessage,
} from '../../../shared/types'
import { safeWebUrl } from '../../utils/qqMarkdown'
import { showToast } from '../../context'

export interface KeyboardElementProps {
  rows: OfficialKeyboardRow[]
  templateId?: string
  message?: OfficialMessage
  previewOnly?: boolean
  onInputCommand?: (text: string, replyMessage?: OfficialMessage) => void
  onSendCommand?: (text: string, replyMessage?: OfficialMessage) => Promise<void> | void
  onCopyText?: (text: string, label?: string) => void
}

function buttonStyleClass(style?: OfficialKeyboardButton['style']): string {
  switch (style) {
    case 0:
      return 'border-theme-divider bg-theme-item hover:bg-theme-item-hover text-theme'
    case 3:
      return 'border-red-500/40 bg-red-500/10 hover:bg-red-500/15 text-red-500'
    case 4:
      return 'border-transparent gradient-primary text-white hover:brightness-105'
    case 1:
    default:
      return 'border-[var(--accent-ring)] bg-[var(--accent-soft)] hover:brightness-110 text-[var(--accent)]'
  }
}

function buttonTooltip(btn: OfficialKeyboardButton, previewOnly: boolean): string {
  const prefix = previewOnly ? '[预览] ' : ''
  if (btn.actionType === 0) {
    return `${prefix}跳转链接：${btn.data || '(未设置)'}`
  }
  if (btn.actionType === 1) {
    return `${prefix}回调按钮 · data: ${btn.data || '(空)'}（点击复制回调数据）`
  }
  return `${prefix}点击填入输入框：${btn.data}${btn.reply ? '（带引用）' : ''}`
}

export const KeyboardElement: React.FC<KeyboardElementProps> = ({
  rows,
  templateId,
  message,
  previewOnly = false,
  onInputCommand,
  onCopyText,
}) => {
  const [clickedIds, setClickedIds] = useState<Set<string>>(() => new Set())

  const nonEmptyRows = rows.filter((row) => row.buttons && row.buttons.length > 0)

  if (nonEmptyRows.length === 0) {
    if (!templateId) return null
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 r-inner bg-theme-item border border-theme-divider text-xs text-theme-secondary mt-1.5">
        <Sparkles size={12} className="text-[var(--accent)] shrink-0" />
        <span>交互按钮模板 #{templateId}</span>
      </div>
    )
  }

  const handleClick = (btn: OfficialKeyboardButton, key: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (previewOnly) return

    setClickedIds((prev) => {
      if (prev.has(key)) return prev
      const next = new Set(prev)
      next.add(key)
      return next
    })

    if (btn.actionType === 0) {
      const safe = safeWebUrl(btn.data)
      if (!safe) {
        showToast(btn.unsupportTips || '无效或不安全的跳转链接', 'warning')
        return
      }
      window.open(safe, '_blank', 'noopener,noreferrer')
      return
    }

    if (btn.actionType === 1) {
      const payload = btn.data || ''
      if (payload && onCopyText) {
        onCopyText(payload, '按钮回调数据')
      } else {
        showToast(`回调按钮数据：${payload || '(空)'}`, 'warning')
      }
      return
    }

    const cmdText = btn.data || ''
    if (!cmdText.trim()) return
    const replyTarget = btn.reply ? message : undefined
    onInputCommand?.(cmdText, replyTarget)
  }

  return (
    <div className="flex flex-col gap-1.5 w-full max-w-[340px] mt-1.5">
      {nonEmptyRows.map((row, rowIdx) => (
        <div key={rowIdx} className="flex items-stretch gap-1.5 w-full">
          {row.buttons.map((btn, colIdx) => {
            const key = btn.id || `${rowIdx}-${colIdx}`
            const isClicked = clickedIds.has(key)
            const label = (isClicked && btn.visitedLabel) || btn.label || btn.data || '按钮'

            return (
              <button
                key={key}
                type="button"
                onClick={(e) => handleClick(btn, key, e)}
                title={buttonTooltip(btn, previewOnly)}
                className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 r-inner border text-xs font-medium transition-all whitespace-nowrap ${
                  previewOnly ? 'cursor-default' : 'cursor-pointer active:scale-[0.98]'
                } ${buttonStyleClass(btn.style)}`}
              >
                <span className="truncate">{label}</span>
                {btn.actionType === 0 && <ExternalLink size={11} className="shrink-0 opacity-75" />}
                {btn.actionType === 1 && <Zap size={11} className="shrink-0 opacity-75" />}
                {btn.actionType === 2 && <PencilLine size={11} className="shrink-0 opacity-75" />}
              </button>
            )
          })}
        </div>
      ))}
      {templateId && (
        <div className="text-[11px] text-theme-hint px-0.5 flex items-center gap-1">
          <Sparkles size={10} className="text-[var(--accent)]" />
          <span>按钮模板 #{templateId}</span>
        </div>
      )}
    </div>
  )
}

export default KeyboardElement
