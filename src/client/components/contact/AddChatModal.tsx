import React, { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, Users, User, Info, Loader2 } from 'lucide-react'
import type { CreateChatRequest } from '../../../shared/types'

export interface AddChatModalProps {
  open: boolean
  onClose: () => void
  onSubmit: (req: Omit<CreateChatRequest, 'botSid'>) => Promise<void>
}

export const AddChatModal: React.FC<AddChatModalProps> = ({ open, onClose, onSubmit }) => {
  const [scope, setScope] = useState<'group' | 'c2c'>('group')
  const [peerId, setPeerId] = useState('')
  const [name, setName] = useState('')
  const [remark, setRemark] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setPeerId('')
    setName('')
    setRemark('')
    setError(null)
    setSubmitting(false)
  }, [open])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, submitting, onClose])

  if (!open) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedId = peerId.trim()
    if (!trimmedId) {
      setError(scope === 'group' ? '请输入群 group_openid' : '请输入用户 openid')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await onSubmit({
        scope,
        peerId: trimmedId,
        name: name.trim() || undefined,
        remark: remark.trim() || undefined,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加会话失败')
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <>
      <div className="fixed inset-0 z-[70] scrim" onClick={submitting ? undefined : onClose} />
      <div
        className="fixed z-[75] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 glass glass-thick glass-dense r-panel glass-pop w-[420px] max-w-[92vw] overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="添加官方 QQ 会话"
      >
        <div className="flex items-center justify-between px-5 py-3.5 hairline-b">
          <h3 className="text-base font-semibold text-theme">手动添加会话</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 text-theme-hint hover:text-theme hover:bg-theme-item rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-theme-item border border-theme-divider text-xs text-theme-secondary leading-relaxed">
            <Info size={15} className="text-[var(--accent)] flex-shrink-0 mt-0.5" />
            <span>
              QQ 开放平台暂不提供群列表 / 好友列表拉取接口：收到消息或入群事件时会自动发现会话；如需主动发起或提前配置备注，可在此填入 OpenID 手动添加。
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-theme-secondary mb-1.5">会话类型</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setScope('group')}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                  scope === 'group'
                    ? 'border-[var(--accent)] fill-selected text-[var(--accent)]'
                    : 'border-theme-divider bg-theme-item text-theme-secondary hover:bg-theme-item-hover hover:text-theme'
                }`}
              >
                <Users size={15} />
                QQ 群聊
              </button>
              <button
                type="button"
                onClick={() => setScope('c2c')}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                  scope === 'c2c'
                    ? 'border-[var(--accent)] fill-selected text-[var(--accent)]'
                    : 'border-theme-divider bg-theme-item text-theme-secondary hover:bg-theme-item-hover hover:text-theme'
                }`}
              >
                <User size={15} />
                私聊 (C2C)
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-theme-secondary mb-1.5">
              {scope === 'group' ? '群 group_openid *' : '用户 openid *'}
            </label>
            <input
              type="text"
              autoFocus
              value={peerId}
              onChange={(e) => setPeerId(e.target.value)}
              placeholder={scope === 'group' ? '例如：8F4A2C9E...（32位群 OpenID）' : '例如：3B9E1F0C...（用户 OpenID）'}
              className="w-full px-3 py-2 text-sm bg-theme-input border border-theme-input rounded-xl text-theme placeholder:text-theme-hint focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)] focus:border-[var(--accent)] font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-theme-secondary mb-1.5">显示名称（可选）</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={scope === 'group' ? '留空自动查询群名' : '留空使用缩写 ID'}
                className="w-full px-3 py-2 text-sm bg-theme-input border border-theme-input rounded-xl text-theme placeholder:text-theme-hint focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)] focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-theme-secondary mb-1.5">本地备注（可选）</label>
              <input
                type="text"
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="便于辨识的备注名"
                className="w-full px-3 py-2 text-sm bg-theme-input border border-theme-input rounded-xl text-theme placeholder:text-theme-hint focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)] focus:border-[var(--accent)]"
              />
            </div>
          </div>

          {error && (
            <div className="text-xs text-red-500 bg-theme-item border border-theme-divider rounded-lg px-3 py-2" role="alert">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-sm text-theme-secondary hover:text-theme hover:bg-theme-item rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting || !peerId.trim()}
              className="px-4 py-2 text-sm btn-primary inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 size={14} className="animate-spin" />}
              添加并打开
            </button>
          </div>
        </form>
      </div>
    </>,
    document.body,
  )
}

export default AddChatModal
