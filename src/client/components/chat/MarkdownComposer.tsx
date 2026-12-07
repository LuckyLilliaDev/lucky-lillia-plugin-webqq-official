import React, { useMemo, useRef, useState } from 'react'
import {
  AtSign,
  Bold,
  ChevronDown,
  ChevronUp,
  Code,
  Columns2,
  Eye,
  FileCode2,
  Image as ImageIcon,
  Link2,
  Pencil,
  Plus,
  Quote,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react'
import type {
  OfficialKeyboardButton,
  OfficialKeyboardRow,
  OfficialMember,
} from '../../../shared/types'
import { shortId } from '../../utils/format'
import { ArkElement } from '../message/ArkElement'
import { KeyboardElement } from '../message/KeyboardElement'
import { MarkdownElement } from '../message/MarkdownElement'

export const ARK_TEMPLATES: Record<'23' | '24' | '37', { label: string; json: string }> = {
  '23': {
    label: 'Ark 23 列表',
    json: JSON.stringify(
      {
        template_id: 23,
        kv: [
          { key: '#DESC#', value: '通知标题' },
          { key: '#PROMPT#', value: '你有一条新的列表通知' },
          {
            key: '#LIST#',
            obj: [
              {
                obj_kv: [
                  { key: 'desc', value: '查看 QQ 机器人文档' },
                  { key: 'link', value: 'https://bot.q.qq.com/wiki/' },
                ],
              },
              {
                obj_kv: [{ key: 'desc', value: '普通文本条目示例' }],
              },
            ],
          },
        ],
      },
      null,
      2,
    ),
  },
  '24': {
    label: 'Ark 24 图文',
    json: JSON.stringify(
      {
        template_id: 24,
        kv: [
          { key: '#DESC#', value: '图文消息摘要' },
          { key: '#PROMPT#', value: '图文消息提醒' },
          { key: '#TITLE#', value: '标题示例' },
          { key: '#METADESC#', value: '这里是正文描述内容，支持简短介绍。' },
          { key: '#IMG#', value: 'https://q.qlogo.cn/g?b=qq&nk=10001&s=640' },
          { key: '#LINK#', value: 'https://bot.q.qq.com/wiki/' },
          { key: '#SUBTITLE#', value: 'WebQQ官机版' },
        ],
      },
      null,
      2,
    ),
  },
  '37': {
    label: 'Ark 37 大图',
    json: JSON.stringify(
      {
        template_id: 37,
        kv: [
          { key: '#PROMPT#', value: '大图通知卡片' },
          { key: '#METATITLE#', value: '大图卡片标题' },
          { key: '#METASUBTITLE#', value: '副标题说明文字' },
          { key: '#METACOVER#', value: 'https://q.qlogo.cn/g?b=qq&nk=10001&s=640' },
          { key: '#METAURL#', value: 'https://bot.q.qq.com/wiki/' },
        ],
      },
      null,
      2,
    ),
  },
}

export function validateArkJson(raw: string): { valid: boolean; error?: string } {
  const trimmed = raw.trim()
  if (!trimmed) return { valid: false, error: '请输入 Ark JSON 内容' }
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { valid: false, error: '根节点必须为 JSON 对象' }
    }
    const obj = parsed as Record<string, unknown>
    if (typeof obj.template_id !== 'number' || !Array.isArray(obj.kv)) {
      return { valid: false, error: 'Ark 对象需包含数字 template_id 与数组 kv' }
    }
    return { valid: true }
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'JSON 语法错误',
    }
  }
}

function createDefaultButton(index: number): OfficialKeyboardButton {
  return {
    id: `btn_${Date.now()}_${index}`,
    label: `按钮 ${index + 1}`,
    style: 1,
    actionType: 2,
    data: '/help',
    reply: false,
  }
}

export interface MarkdownComposerProps {
  value: string
  onChange: (value: string) => void
  buttons: OfficialKeyboardRow[]
  onButtonsChange: (rows: OfficialKeyboardRow[]) => void
  members: OfficialMember[]
  allowMention?: boolean
  disabled?: boolean
  isMobile?: boolean
  onSubmit: () => void
}

export const MarkdownComposer: React.FC<MarkdownComposerProps> = ({
  value,
  onChange,
  buttons,
  onButtonsChange,
  members,
  allowMention = true,
  disabled = false,
  isMobile = false,
  onSubmit,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [viewMode, setViewMode] = useState<'edit' | 'split' | 'preview'>(
    isMobile ? 'edit' : 'split',
  )
  const [showAtMenu, setShowAtMenu] = useState(false)
  const [showBuilder, setShowBuilder] = useState(buttons.length > 0)
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null)

  const effectiveView = isMobile && viewMode === 'split' ? 'edit' : viewMode

  const insertSnippet = (before: string, after = '', placeholder = '') => {
    const el = textareaRef.current
    if (!el) {
      onChange(value + before + placeholder + after)
      return
    }
    const start = el.selectionStart ?? value.length
    const end = el.selectionEnd ?? value.length
    const selected = value.slice(start, end) || placeholder
    const next = value.slice(0, start) + before + selected + after + value.slice(end)
    onChange(next)
    requestAnimationFrame(() => {
      el.focus()
      const cursorStart = start + before.length
      const cursorEnd = cursorStart + selected.length
      el.setSelectionRange(cursorStart, cursorEnd)
    })
  }

  const totalButtons = useMemo(
    () => buttons.reduce((sum, row) => sum + row.buttons.length, 0),
    [buttons],
  )

  const handleAddRow = () => {
    if (buttons.length >= 5) return
    const next = [...buttons, { buttons: [createDefaultButton(0)] }]
    onButtonsChange(next)
    setShowBuilder(true)
    setEditingCell({ row: next.length - 1, col: 0 })
  }

  const handleAddButton = (rowIdx: number) => {
    const targetRow = buttons[rowIdx]
    if (!targetRow || targetRow.buttons.length >= 5) return
    const next = buttons.map((r, idx) =>
      idx === rowIdx
        ? { buttons: [...r.buttons, createDefaultButton(r.buttons.length)] }
        : r,
    )
    onButtonsChange(next)
    setEditingCell({ row: rowIdx, col: targetRow.buttons.length })
  }

  const handleUpdateButton = (
    rowIdx: number,
    colIdx: number,
    patch: Partial<OfficialKeyboardButton>,
  ) => {
    onButtonsChange(
      buttons.map((r, rIdx) =>
        rIdx !== rowIdx
          ? r
          : {
              buttons: r.buttons.map((b, cIdx) => (cIdx !== colIdx ? b : { ...b, ...patch })),
            },
      ),
    )
  }

  const handleRemoveButton = (rowIdx: number, colIdx: number) => {
    const next = buttons
      .map((r, rIdx) =>
        rIdx !== rowIdx ? r : { buttons: r.buttons.filter((_, cIdx) => cIdx !== colIdx) },
      )
      .filter((r) => r.buttons.length > 0)
    onButtonsChange(next)
    setEditingCell(null)
  }

  const handleRemoveRow = (rowIdx: number) => {
    onButtonsChange(buttons.filter((_, idx) => idx !== rowIdx))
    setEditingCell(null)
  }

  const activeButton =
    editingCell && buttons[editingCell.row]?.buttons[editingCell.col]
      ? buttons[editingCell.row]!.buttons[editingCell.col]!
      : null

  return (
    <div className="space-y-2">
      {/* Quick insert + view switcher toolbar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 flex-wrap relative">
          {allowMention && (
            <div className="relative">
              <button
                type="button"
                disabled={disabled}
                onClick={() => setShowAtMenu((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs r-inner bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="插入 @用户 标签"
              >
                <AtSign size={13} className="shrink-0" />
                <span>@用户</span>
              </button>
              {showAtMenu && (
                <div className="absolute bottom-full left-0 mb-1.5 z-40 bg-popup glass-dense r-control glass-pop py-1 min-w-[180px] max-h-[190px] overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => {
                      insertSnippet('<qqbot-at-everyone /> ')
                      setShowAtMenu(false)
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs text-theme hover:bg-theme-item-hover cursor-pointer"
                  >
                    @全体成员
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      insertSnippet('<qqbot-at-user id="', '" /> ', 'openid')
                      setShowAtMenu(false)
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs text-theme-secondary hover:bg-theme-item-hover cursor-pointer"
                  >
                    手动输入 openid…
                  </button>
                  {members.length > 0 && <div className="my-1 hairline-b" />}
                  {members.slice(0, 15).map((m) => (
                    <button
                      key={m.userId}
                      type="button"
                      onClick={() => {
                        insertSnippet(`<qqbot-at-user id="${m.userId}" /> `)
                        setShowAtMenu(false)
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs text-theme hover:bg-theme-item-hover truncate cursor-pointer"
                      title={m.userId}
                    >
                      @{m.remark || m.name || shortId(m.userId)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setShowAtMenu(false)
              insertSnippet('<qqbot-cmd-input text="/help" show="', '" reference="false" />', '查看帮助')
            }}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs r-inner bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="插入官机 Markdown 指令填入标签"
          >
            <Sparkles size={13} className="text-[var(--accent)] shrink-0" />
            <span>指令按钮</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => insertSnippet('**', '**', '加粗文本')}
            className="p-1.5 r-inner bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme transition-colors cursor-pointer shrink-0"
            title="粗体"
          >
            <Bold size={13} />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => insertSnippet('\n```\n', '\n```\n', 'code')}
            className="p-1.5 r-inner bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme transition-colors cursor-pointer shrink-0"
            title="代码块"
          >
            <Code size={13} />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => insertSnippet('[', '](https://example.com)', '链接标题')}
            className="p-1.5 r-inner bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme transition-colors cursor-pointer shrink-0"
            title="链接"
          >
            <Link2 size={13} />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => insertSnippet('![图片 #300px #200px](', ')', 'https://example.com/pic.png')}
            className="p-1.5 r-inner bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme transition-colors cursor-pointer shrink-0"
            title="图片（官方 Markdown 需指定 #宽px #高px）"
          >
            <ImageIcon size={13} />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => insertSnippet('> ', '', '引用文本')}
            className="p-1.5 r-inner bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme transition-colors cursor-pointer shrink-0"
            title="引用"
          >
            <Quote size={13} />
          </button>
        </div>

        {/* View mode toggle */}
        <div className="inline-flex items-center r-inner bg-theme-item border border-theme-divider p-0.5 text-xs shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('edit')}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              effectiveView === 'edit' ? 'gradient-primary text-white' : 'text-theme-secondary hover:text-theme'
            }`}
          >
            <Pencil size={11} className="shrink-0" />
            <span>编辑</span>
          </button>
          {!isMobile && (
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                effectiveView === 'split' ? 'gradient-primary text-white' : 'text-theme-secondary hover:text-theme'
              }`}
            >
              <Columns2 size={11} className="shrink-0" />
              <span>分栏</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode('preview')}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              effectiveView === 'preview' ? 'gradient-primary text-white' : 'text-theme-secondary hover:text-theme'
            }`}
          >
            <Eye size={11} className="shrink-0" />
            <span>预览</span>
          </button>
        </div>
      </div>

      {/* Editor & Live Preview */}
      <div
        className={`grid gap-2 ${
          effectiveView === 'split' ? 'grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {effectiveView !== 'preview' && (
          <textarea
            ref={textareaRef}
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault()
                onSubmit()
              }
            }}
            placeholder="输入官方 QQ Markdown 内容…（Ctrl+Enter 发送）"
            className="w-full h-[132px] resize-y min-h-[104px] max-h-[260px] px-3 py-2 text-xs font-mono bg-theme-input border border-theme-input r-control text-theme outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] placeholder:text-theme-hint"
          />
        )}

        {effectiveView !== 'edit' && (
          <div className="h-[132px] min-h-[104px] max-h-[260px] overflow-y-auto px-3 py-2 bg-theme-item border border-theme-divider r-control">
            {value.trim() || totalButtons > 0 ? (
              <div className="space-y-1">
                {value.trim() && <MarkdownElement content={value} interactive={false} />}
                {totalButtons > 0 && <KeyboardElement rows={buttons} previewOnly />}
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-theme-hint">
                实时预览区
              </div>
            )}
          </div>
        )}
      </div>

      {/* Interactive Button Row Builder */}
      <div className="r-control border border-theme-divider bg-theme-item overflow-hidden">
        <div className="flex items-center justify-between gap-2 flex-wrap px-3 py-1.5 text-xs">
          <button
            type="button"
            onClick={() => setShowBuilder((v) => !v)}
            className="inline-flex items-center gap-1.5 text-theme-secondary hover:text-theme font-medium cursor-pointer whitespace-nowrap shrink-0"
          >
            {showBuilder ? <ChevronUp size={14} className="shrink-0" /> : <ChevronDown size={14} className="shrink-0" />}
            <span>交互按钮构建器 (Keyboard)</span>
            {totalButtons > 0 && (
              <span className="px-1.5 py-0.5 r-capsule bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] whitespace-nowrap shrink-0">
                {buttons.length} 行 · {totalButtons} 个
              </span>
            )}
          </button>
          <button
            type="button"
            disabled={disabled || buttons.length >= 5}
            onClick={handleAddRow}
            className="inline-flex items-center gap-1 px-2 py-0.5 r-inner bg-[var(--accent-soft)] hover:brightness-110 text-[var(--accent)] disabled:opacity-40 transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={12} className="shrink-0" />
            <span>添加按钮行</span>
          </button>
        </div>

        {showBuilder && (
          <div className="px-3 pb-2.5 pt-1 hairline-t space-y-2">
            {buttons.length === 0 ? (
              <div className="text-[11px] text-theme-hint py-1">
                可附加最多 5 行 × 5 列官方交互按钮（跳转链接 / 回调动作 / 指令输入）。
              </div>
            ) : (
              <div className="space-y-1.5">
                {buttons.map((row, rowIdx) => (
                  <div key={rowIdx} className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-theme-hint w-8 shrink-0 whitespace-nowrap">
                      行 {rowIdx + 1}
                    </span>
                    <div className="flex items-center gap-1 flex-wrap flex-1 min-w-0">
                      {row.buttons.map((btn, colIdx) => {
                        const selected =
                          editingCell?.row === rowIdx && editingCell?.col === colIdx
                        return (
                          <button
                            key={btn.id || `${rowIdx}-${colIdx}`}
                            type="button"
                            onClick={() =>
                              setEditingCell(selected ? null : { row: rowIdx, col: colIdx })
                            }
                            className={`px-2 py-1 r-inner text-xs border transition-all cursor-pointer truncate max-w-[140px] ${
                              selected
                                ? 'border-[var(--accent)] fill-selected text-[var(--accent)] font-medium'
                                : 'border-theme-divider bg-theme-input text-theme hover:border-[var(--accent-ring)]'
                            }`}
                          >
                            {btn.label || '未命名按钮'}
                          </button>
                        )
                      })}
                      {row.buttons.length < 5 && (
                        <button
                          type="button"
                          onClick={() => handleAddButton(rowIdx)}
                          className="inline-flex items-center gap-0.5 px-1.5 py-1 r-inner text-[11px] border border-dashed border-theme-divider text-theme-muted hover:text-theme hover:border-[var(--accent-ring)] cursor-pointer whitespace-nowrap shrink-0"
                          title="在该行添加按钮"
                        >
                          <Plus size={11} className="shrink-0" />
                          <span>按钮</span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(rowIdx)}
                      className="p-1 text-theme-hint hover:text-red-500 rounded cursor-pointer shrink-0"
                      title="删除整行"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Inline button property editor */}
            {editingCell && activeButton && (
              <div className="p-2.5 r-inner bg-theme-input border border-theme-divider space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-medium text-theme-secondary">
                    编辑按钮（第 {editingCell.row + 1} 行 · 第 {editingCell.col + 1} 列）
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveButton(editingCell.row, editingCell.col)}
                    className="inline-flex items-center gap-1 text-[11px] text-red-500 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Trash2 size={11} className="shrink-0" />
                    <span>删除此按钮</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-theme-hint">按钮文案</span>
                    <input
                      type="text"
                      value={activeButton.label}
                      onChange={(e) =>
                        handleUpdateButton(editingCell.row, editingCell.col, {
                          label: e.target.value,
                        })
                      }
                      placeholder="显示文字"
                      className="px-2 py-1 r-inner bg-theme-item border border-theme-input text-theme outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-theme-hint">动作类型</span>
                    <select
                      value={activeButton.actionType}
                      onChange={(e) =>
                        handleUpdateButton(editingCell.row, editingCell.col, {
                          actionType: Number(e.target.value) as 0 | 1 | 2,
                        })
                      }
                      className="px-2 py-1 r-inner bg-theme-item border border-theme-input text-theme outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
                    >
                      <option value={2}>2 · 指令输入</option>
                      <option value={0}>0 · 跳转链接</option>
                      <option value={1}>1 · 回调动作</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-theme-hint">按钮样式</span>
                    <select
                      value={activeButton.style ?? 1}
                      onChange={(e) =>
                        handleUpdateButton(editingCell.row, editingCell.col, {
                          style: Number(e.target.value) as 0 | 1 | 3 | 4,
                        })
                      }
                      className="px-2 py-1 r-inner bg-theme-item border border-theme-input text-theme outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
                    >
                      <option value={1}>主题线框 (1)</option>
                      <option value={0}>中性线框 (0)</option>
                      <option value={4}>主题填充 (4)</option>
                      <option value={3}>红色警示 (3)</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-theme-hint">
                      {activeButton.actionType === 0
                        ? '跳转 URL'
                        : activeButton.actionType === 1
                          ? '回调数据 (data)'
                          : '指令内容 (data)'}
                    </span>
                    <input
                      type="text"
                      value={activeButton.data}
                      onChange={(e) =>
                        handleUpdateButton(editingCell.row, editingCell.col, {
                          data: e.target.value,
                        })
                      }
                      placeholder={
                        activeButton.actionType === 0
                          ? 'https://...'
                          : activeButton.actionType === 1
                            ? 'callback_payload'
                            : '/help'
                      }
                      className="px-2 py-1 r-inner bg-theme-item border border-theme-input text-theme font-mono outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-theme-hint">点击后文案（可选）</span>
                    <input
                      type="text"
                      value={activeButton.visitedLabel || ''}
                      onChange={(e) =>
                        handleUpdateButton(editingCell.row, editingCell.col, {
                          visitedLabel: e.target.value || undefined,
                        })
                      }
                      placeholder="留空则保持不变"
                      className="px-2 py-1 r-inner bg-theme-item border border-theme-input text-theme outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
                    />
                  </label>
                </div>

                {activeButton.actionType === 2 && (
                  <div className="flex items-center gap-4 flex-wrap pt-0.5">
                    <label className="inline-flex items-center gap-1.5 text-theme-secondary cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={Boolean(activeButton.reply)}
                        onChange={(e) =>
                          handleUpdateButton(editingCell.row, editingCell.col, {
                            reply: e.target.checked,
                          })
                        }
                        className="accent-[var(--accent)]"
                      />
                      <span>带引用回复 (reply)</span>
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export interface ArkComposerProps {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  isMobile?: boolean
  onSubmit: () => void
}

export const ArkComposer: React.FC<ArkComposerProps> = ({
  value,
  onChange,
  disabled = false,
  isMobile = false,
  onSubmit,
}) => {
  const [viewMode, setViewMode] = useState<'edit' | 'split' | 'preview'>(
    isMobile ? 'edit' : 'split',
  )
  const effectiveView = isMobile && viewMode === 'split' ? 'edit' : viewMode
  const validation = useMemo(() => validateArkJson(value), [value])

  const handleFormat = () => {
    try {
      const formatted = JSON.stringify(JSON.parse(value), null, 2)
      onChange(formatted)
    } catch {
      // ignore invalid JSON
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="inline-flex items-center gap-1 text-[11px] text-theme-hint mr-1 whitespace-nowrap shrink-0">
            <FileCode2 size={12} className="shrink-0" />
            <span>模板：</span>
          </span>
          {(['23', '24', '37'] as const).map((id) => (
            <button
              key={id}
              type="button"
              disabled={disabled}
              onClick={() => onChange(ARK_TEMPLATES[id].json)}
              className="px-2 py-0.5 text-xs r-inner bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {ARK_TEMPLATES[id].label}
            </button>
          ))}
          <button
            type="button"
            disabled={disabled || !validation.valid}
            onClick={handleFormat}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-xs r-inner bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="格式化 JSON"
          >
            <Wand2 size={11} className="shrink-0" />
            <span>格式化</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {value.trim() && (
            <span
              className={`text-[11px] px-2 py-0.5 r-capsule whitespace-nowrap shrink-0 ${
                validation.valid
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'bg-red-500/10 text-red-500'
              }`}
              title={validation.error}
            >
              {validation.valid ? 'JSON 有效' : 'JSON 语法错误'}
            </span>
          )}
          <div className="inline-flex items-center r-inner bg-theme-item border border-theme-divider p-0.5 text-xs shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('edit')}
              className={`px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                effectiveView === 'edit' ? 'gradient-primary text-white' : 'text-theme-secondary hover:text-theme'
              }`}
            >
              编辑
            </button>
            {!isMobile && (
              <button
                type="button"
                onClick={() => setViewMode('split')}
                className={`px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  effectiveView === 'split' ? 'gradient-primary text-white' : 'text-theme-secondary hover:text-theme'
                }`}
              >
                分栏
              </button>
            )}
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                effectiveView === 'preview' ? 'gradient-primary text-white' : 'text-theme-secondary hover:text-theme'
              }`}
            >
              预览
            </button>
          </div>
        </div>
      </div>

      <div className={`grid gap-2 ${effectiveView === 'split' ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {effectiveView !== 'preview' && (
          <div className="flex flex-col gap-1">
            <textarea
              value={value}
              disabled={disabled}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && validation.valid) {
                  e.preventDefault()
                  onSubmit()
                }
              }}
              placeholder="粘贴或选择官方 QQ Ark JSON（支持 template_id 23/24/37）…"
              className="w-full h-[144px] resize-y min-h-[108px] max-h-[260px] px-3 py-2 text-xs font-mono bg-theme-input border border-theme-input r-control text-theme outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] placeholder:text-theme-hint"
            />
            {value.trim() && !validation.valid && validation.error && (
              <div className="text-[11px] text-red-500 truncate px-1">{validation.error}</div>
            )}
          </div>
        )}

        {effectiveView !== 'edit' && (
          <div className="h-[144px] min-h-[108px] max-h-[260px] overflow-y-auto px-3 py-2 bg-theme-item border border-theme-divider r-control flex items-start justify-center">
            {validation.valid ? (
              <ArkElement content={value} />
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-theme-hint">
                {value.trim() ? '修正 JSON 语法后即可预览卡片' : '选择模板或输入 Ark JSON 以预览'}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default MarkdownComposer
