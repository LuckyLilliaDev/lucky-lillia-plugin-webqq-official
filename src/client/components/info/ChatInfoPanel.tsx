import React, { useState, useEffect, useMemo } from 'react'
import {
  X,
  Pin,
  Copy,
  Pencil,
  Check,
  RefreshCw,
  Clock,
  ShieldCheck,
  ShieldAlert,
  Users,
  Eraser,
  Trash2,
  Search,
  Loader2,
  AlertCircle,
  VolumeX,
  UserX,
} from 'lucide-react'
import type {
  OfficialConversation,
  OfficialMember,
  PassiveWindowState,
} from '../../../shared/types'
import { showToast } from '../../context'
import type { MembersMeta } from '../../stores/webqqOfficialStore'
import { formatCountdown, recvSettingLabel, scopeLabel, shortId } from '../../utils/format'
import { KickDialog, MuteDialog, formatMuteDuration } from '../chat/ChatDialogs'
import { ConversationAvatar } from '../contact/ListItems'
import { markScrolling } from '../../utils/scrollbar'

const SOURCE_LABELS: Record<OfficialConversation['source'], string> = {
  event: '事件发现',
  guild_sync: '频道同步',
  manual: '手动添加',
}

const MEMBER_SOURCE_LABELS: Record<MembersMeta['source'], string> = {
  api: '官方接口',
  observed: '历史观察',
  mixed: '接口 + 观察',
}

const ROLE_LABELS: Record<string, string> = {
  owner: '群主',
  admin: '管理员',
  member: '普通成员',
}

function formatRoleLabel(role: string, scope: OfficialConversation['scope']): string {
  if (role === 'owner') return scope === 'guild_channel' ? '频道主' : '群主'
  return ROLE_LABELS[role] ?? role
}

export interface ChatInfoPanelProps {
  conversation: OfficialConversation
  passiveWindow?: PassiveWindowState
  members: OfficialMember[]
  membersMeta?: MembersMeta
  botAppId?: string
  onClose: () => void
  onCopyText: (text: string, label?: string) => void
  onUpdateRemark: (remark: string) => Promise<void>
  onRefreshInfo: () => Promise<void>
  onRefreshMembers: () => Promise<void>
  onUpdateMemberAlias: (userId: string, remark: string) => Promise<void>
  onMuteMember?: (userId: string, userName: string, durationSeconds: number) => Promise<void>
  onKickMember?: (userId: string, userName: string, permanent: boolean) => Promise<void>
  onTogglePin: () => Promise<void>
  onClearHistory: () => Promise<void>
  onRemoveConversation: () => Promise<void>
}

export const ChatInfoPanel: React.FC<ChatInfoPanelProps> = ({
  conversation,
  passiveWindow,
  members,
  membersMeta,
  botAppId,
  onClose,
  onCopyText,
  onUpdateRemark,
  onRefreshInfo,
  onRefreshMembers,
  onUpdateMemberAlias,
  onMuteMember,
  onKickMember,
  onTogglePin,
  onClearHistory,
  onRemoveConversation,
}) => {
  const [now, setNow] = useState(() => Date.now())
  const [editingRemark, setEditingRemark] = useState(false)
  const [remarkDraft, setRemarkDraft] = useState(conversation.remark || '')
  const [savingRemark, setSavingRemark] = useState(false)

  const [refreshingInfo, setRefreshingInfo] = useState(false)
  const [memberSearch, setMemberSearch] = useState('')
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null)
  const [memberRemarkDraft, setMemberRemarkDraft] = useState('')
  const [savingMemberAlias, setSavingMemberAlias] = useState(false)

  const [confirmAction, setConfirmAction] = useState<'clear' | 'remove' | null>(null)
  const [busyAction, setBusyAction] = useState(false)
  const [muteTarget, setMuteTarget] = useState<{ userId: string; name: string } | null>(null)
  const [muting, setMuting] = useState(false)
  const [kickTarget, setKickTarget] = useState<{ userId: string; name: string } | null>(null)
  const [kicking, setKicking] = useState(false)

  useEffect(() => {
    setRemarkDraft(conversation.remark || '')
    setEditingRemark(false)
    setConfirmAction(null)
    setMemberSearch('')
    setEditingMemberId(null)
    setMuteTarget(null)
    setKickTarget(null)
  }, [conversation.channelId, conversation.remark])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const pw = passiveWindow ?? conversation.passiveWindow
  const remainingMs = pw?.expiresAt ? pw.expiresAt - now : 0
  const passiveActive = Boolean(
    pw?.available
    && (!pw.expiresAt || remainingMs > 0)
    && (pw.remainingCount === null || pw.remainingCount > 0),
  )

  const activeTargets = useMemo(() => {
    if (!pw?.recentTargets) return []
    return pw.recentTargets.filter(t => t.expiresAt > now && (t.maxCount === null || t.usedCount < t.maxCount))
  }, [pw?.recentTargets, now])

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase()
    if (!q) return members
    return members.filter(m =>
      (m.remark && m.remark.toLowerCase().includes(q))
      || (m.name && m.name.toLowerCase().includes(q))
      || m.userId.toLowerCase().includes(q),
    )
  }, [members, memberSearch])

  const handleSaveRemark = async () => {
    if (savingRemark) return
    setSavingRemark(true)
    try {
      await onUpdateRemark(remarkDraft.trim())
      setEditingRemark(false)
    } finally {
      setSavingRemark(false)
    }
  }

  const handleRefreshInfo = async () => {
    if (refreshingInfo) return
    setRefreshingInfo(true)
    try {
      await onRefreshInfo()
    } finally {
      setRefreshingInfo(false)
    }
  }

  const handleSaveMemberAlias = async (userId: string) => {
    if (savingMemberAlias) return
    setSavingMemberAlias(true)
    try {
      await onUpdateMemberAlias(userId, memberRemarkDraft.trim())
      setEditingMemberId(null)
    } finally {
      setSavingMemberAlias(false)
    }
  }

  const handleConfirmAction = async () => {
    if (!confirmAction || busyAction) return
    setBusyAction(true)
    try {
      if (confirmAction === 'clear') await onClearHistory()
      else await onRemoveConversation()
      setConfirmAction(null)
    } finally {
      setBusyAction(false)
    }
  }

  const displayName = conversation.remark || conversation.name || shortId(conversation.peerId)
  const botState = conversation.botState
  const botRole = botState?.memberRole
  const botIsOwner = botRole === 'owner'
  const botIsAdmin = botRole === 'admin'
  const botCanModerate = (conversation.scope === 'group' || conversation.scope === 'guild_channel')
    && (botIsOwner || botIsAdmin)
  const botCanMute = Boolean(onMuteMember && botCanModerate)
  const botCanKick = Boolean(onKickMember && botCanModerate)

  return (
    <div className="flex flex-col h-full">
      {/* 标题栏 */}
      <div className="flex items-center justify-between px-4 py-3 hairline-b flex-shrink-0">
        <div className="font-medium text-sm text-theme">会话信息</div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 text-theme-hint hover:text-theme hover:bg-theme-item rounded-lg transition-colors cursor-pointer"
          title="关闭面板"
        >
          <X size={17} />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 webqq-official-scroll" onScroll={(e) => markScrolling(e.currentTarget)}>
        {/* 会话身份与备注 */}
        <section className="rounded-xl bg-theme-item border border-theme-divider p-3.5 space-y-3">
          <div className="flex items-center gap-3">
            <ConversationAvatar conversation={conversation} sizeClass="w-12 h-12" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-theme truncate">{displayName}</div>
              {conversation.remark && conversation.name && conversation.remark !== conversation.name && (
                <div className="text-xs text-theme-hint truncate">原名：{conversation.name}</div>
              )}
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <span className="text-[10px] px-1.5 py-0.5 rounded fill-quiet border border-theme-divider text-theme-secondary font-medium">
                  {scopeLabel(conversation.scope)}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-theme-item text-theme-hint">
                  {SOURCE_LABELS[conversation.source] ?? conversation.source}
                </span>
              </div>
            </div>
          </div>

          {/* 备注编辑 */}
          <div>
            <div className="flex items-center justify-between text-xs text-theme-hint mb-1">
              <span>本地备注</span>
              {!editingRemark && (
                <button
                  type="button"
                  onClick={() => {
                    setRemarkDraft(conversation.remark || '')
                    setEditingRemark(true)
                  }}
                  className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                >
                  <Pencil size={11} /> 编辑
                </button>
              )}
            </div>
            {editingRemark ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={remarkDraft}
                  onChange={(e) => setRemarkDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSaveRemark()
                    if (e.key === 'Escape') setEditingRemark(false)
                  }}
                  placeholder="留空则清除备注"
                  className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-theme-input border border-theme-input rounded-lg text-theme focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)] focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveRemark()}
                  disabled={savingRemark}
                  className="p-1.5 rounded-lg gradient-primary text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
                  title="保存"
                >
                  {savingRemark ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingRemark(false)}
                  className="p-1.5 rounded-lg text-theme-hint hover:text-theme hover:bg-theme-item cursor-pointer"
                  title="取消"
                >
                  <X size={12} />
                </button>
              </div>
            ) : (
              <div className="text-xs text-theme-secondary truncate">
                {conversation.remark || '未设置备注'}
              </div>
            )}
          </div>

          {/* 可复制 IDs */}
          <div className="space-y-1.5 pt-2 hairline-t text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-theme-hint flex-shrink-0">
                {conversation.scope === 'group' ? 'Group OpenID'
                  : conversation.scope === 'c2c' ? 'User OpenID'
                    : 'Channel ID'}
              </span>
              <button
                type="button"
                onClick={() => onCopyText(conversation.peerId, 'ID')}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-theme-secondary hover:text-[var(--accent)] truncate cursor-pointer"
                title={conversation.peerId}
              >
                <span className="truncate">{shortId(conversation.peerId, 8, 6)}</span>
                <Copy size={11} className="flex-shrink-0" />
              </button>
            </div>
            {conversation.guildId && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-theme-hint flex-shrink-0">Guild ID</span>
                <button
                  type="button"
                  onClick={() => onCopyText(conversation.guildId!, 'Guild ID')}
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-theme-secondary hover:text-[var(--accent)] truncate cursor-pointer"
                  title={conversation.guildId}
                >
                  <span className="truncate">{shortId(conversation.guildId, 8, 6)}</span>
                  <Copy size={11} className="flex-shrink-0" />
                </button>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-theme-hint flex-shrink-0">Satori Channel</span>
              <button
                type="button"
                onClick={() => onCopyText(conversation.channelId, 'Channel ID')}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-theme-secondary hover:text-[var(--accent)] truncate cursor-pointer"
                title={conversation.channelId}
              >
                <span className="truncate">{shortId(conversation.channelId, 8, 6)}</span>
                <Copy size={11} className="flex-shrink-0" />
              </button>
            </div>
          </div>
        </section>

        {/* 被动回复窗口状态卡 */}
        <section className="rounded-xl bg-theme-item border border-theme-divider p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-theme">
              <Clock size={14} className={passiveActive ? 'text-[var(--accent)]' : 'text-theme-muted'} />
              <span>被动回复窗口</span>
            </div>
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                passiveActive
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'fill-quiet text-theme-secondary'
              }`}
            >
              {passiveActive ? '被动可用' : '主动模式'}
            </span>
          </div>

          {passiveActive && pw ? (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-theme-item px-2.5 py-1.5">
                <div className="text-[10px] text-theme-hint">剩余有效时间</div>
                <div className="font-mono font-medium text-[var(--accent)] mt-0.5">
                  {pw.expiresAt ? formatCountdown(remainingMs) : '有效'}
                </div>
              </div>
              <div className="rounded-lg bg-theme-item px-2.5 py-1.5">
                <div className="text-[10px] text-theme-hint">剩余回复次数</div>
                <div className="font-mono font-medium text-theme mt-0.5">
                  {pw.maxCount === null
                    ? '不限次'
                    : `${pw.remainingCount ?? Math.max(0, pw.maxCount - pw.usedCount)} / ${pw.maxCount}`}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-theme-hint leading-relaxed">
              当前无有效被动回复凭证，发消息将尝试以主动推送模式发送（受官方配额与群主授权限制）。
            </div>
          )}

          {activeTargets.length > 0 && (
            <div className="pt-2 hairline-t space-y-1.5">
              <div className="text-[11px] text-theme-hint">最近可用被动目标 ({activeTargets.length})</div>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {activeTargets.map((target) => (
                  <div
                    key={target.msgId}
                    className="rounded-lg bg-theme-item px-2.5 py-1.5 text-[11px] space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-theme truncate">{target.senderName || '用户'}</span>
                      <span className="text-[10px] font-mono text-[var(--accent)] flex-shrink-0">
                        {formatCountdown(target.expiresAt - now)}
                        {target.maxCount !== null ? ` · 剩${Math.max(0, target.maxCount - target.usedCount)}次` : ''}
                      </span>
                    </div>
                    <div className="text-theme-hint truncate">{target.preview || shortId(target.msgId)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* 群 / 频道机器人状态卡 */}
        {(conversation.scope === 'group' || conversation.scope === 'guild_channel') && (
          <section className="rounded-xl bg-theme-item border border-theme-divider p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-theme">
                {(conversation.scope === 'group' ? botState?.allowProactiveMsg : (botIsOwner || botIsAdmin))
                  ? <ShieldCheck size={14} className="text-[var(--accent)]" />
                  : <ShieldAlert size={14} className="text-theme-muted" />}
                <span>{conversation.scope === 'guild_channel' ? '频道内机器人状态' : '群内机器人状态'}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleRefreshInfo()}
                disabled={refreshingInfo}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw size={11} className={refreshingInfo ? 'animate-spin' : ''} />
                刷新状态
              </button>
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              {conversation.scope === 'group' && (
                <>
                  <span className="text-theme-hint">主动发言权限</span>
                  <span className={botState?.allowProactiveMsg ? 'text-[var(--accent)] font-medium' : 'text-theme-secondary'}>
                    {botState?.allowProactiveMsg === true
                      ? '已开启允许主动'
                      : botState?.allowProactiveMsg === false
                        ? '未开启（仅被动）'
                        : '未查询'}
                  </span>

                  <span className="text-theme-hint">消息接收设置</span>
                  <span className="text-theme">{recvSettingLabel(botState?.recvMsgSetting)}</span>
                </>
              )}

              <span className="text-theme-hint">机器人角色</span>
              <span className={botIsOwner || botIsAdmin ? 'text-[var(--accent)] font-medium' : 'text-theme'}>
                {botState?.memberRole ? formatRoleLabel(botState.memberRole, conversation.scope) : '未知'}
              </span>

              {conversation.scope === 'guild_channel' && (
                <>
                  <span className="text-theme-hint">管理权限</span>
                  <span className={botIsOwner || botIsAdmin ? 'text-[var(--accent)] font-medium' : 'text-theme-secondary'}>
                    {botIsOwner || botIsAdmin ? '可禁言 / 踢出成员' : botRole ? '仅管理员可用' : '未查询'}
                  </span>
                </>
              )}

              {(botState?.memberCount ?? conversation.memberCount) !== undefined && (
                <>
                  <span className="text-theme-hint">{conversation.scope === 'guild_channel' ? '成员数' : '群人数'}</span>
                  <span className="text-theme">{botState?.memberCount ?? conversation.memberCount} 人</span>
                </>
              )}
            </div>
          </section>
        )}

        {/* 成员列表 */}
        {conversation.scope !== 'c2c' && (
          <section className="rounded-xl bg-theme-item border border-theme-divider p-3.5 space-y-2.5 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-theme min-w-0">
                <Users size={14} className="text-theme-secondary flex-shrink-0" />
                <span>成员 ({members.length})</span>
                {membersMeta?.source && (
                  <span className="text-[10px] px-1.5 py-0.25 rounded bg-theme-item text-theme-hint font-normal truncate">
                    {MEMBER_SOURCE_LABELS[membersMeta.source]}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => void onRefreshMembers()}
                disabled={membersMeta?.loading}
                className="p-1 text-theme-hint hover:text-[var(--accent)] rounded transition-colors cursor-pointer disabled:opacity-50"
                title="刷新成员列表"
              >
                <RefreshCw size={12} className={membersMeta?.loading ? 'animate-spin' : ''} />
              </button>
            </div>

            {membersMeta?.apiError && (
              <div className="flex items-start gap-1.5 text-[11px] text-theme-secondary fill-quiet border border-theme-divider rounded-lg px-2.5 py-1.5 leading-relaxed overflow-hidden">
                <AlertCircle size={13} className="flex-shrink-0 mt-0.5 text-theme-muted" />
                <span className="min-w-0 flex-1 break-all [overflow-wrap:anywhere]">
                  接口受限（{membersMeta.apiError}），已回退展示历史消息中观察到的发言成员。
                </span>
              </div>
            )}

            {members.length > 8 && (
              <div className="relative">
                <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-theme-hint" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="筛选成员昵称或 OpenID..."
                  className="w-full pl-7 pr-2.5 py-1 text-xs bg-theme-input border border-theme-input rounded-lg text-theme placeholder:text-theme-hint focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)] focus:border-[var(--accent)]"
                />
              </div>
            )}

            {membersMeta?.loading && members.length === 0 ? (
              <div className="flex items-center justify-center py-5">
                <Loader2 size={18} className="animate-spin text-[var(--accent)]" />
              </div>
            ) : filteredMembers.length === 0 ? (
              <div className="text-xs text-theme-hint text-center py-4">
                {memberSearch ? '无匹配成员' : '暂无成员记录'}
              </div>
            ) : (
              <div className="space-y-1 max-h-60 overflow-y-auto">
                {filteredMembers.map((member) => {
                  const isEditing = editingMemberId === member.userId
                  const label = member.remark || member.name || shortId(member.userId)
                  const isSelf = Boolean(
                    botAppId && (member.userId === botAppId || member.userId === `qqguild:${botAppId}`),
                  )
                  const canModerateTarget = !isSelf
                    && member.role !== 'owner'
                    && !(botIsAdmin && member.role === 'admin')
                  const canMuteMember = botCanMute && canModerateTarget
                  const canKickMember = botCanKick && canModerateTarget
                  return (
                    <div
                      key={member.userId}
                      className="group flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-theme-item-hover transition-colors"
                    >
                      {member.avatar ? (
                        <img
                          src={member.avatar}
                          alt={label}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded-full object-cover flex-shrink-0"
                        />
                      ) : (
                        <div className="w-7 h-7 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium flex items-center justify-center flex-shrink-0">
                          {Array.from(label)[0]?.toUpperCase() || '?'}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              autoFocus
                              value={memberRemarkDraft}
                              onChange={(e) => setMemberRemarkDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void handleSaveMemberAlias(member.userId)
                                if (e.key === 'Escape') setEditingMemberId(null)
                              }}
                              placeholder="本地备注名"
                              className="flex-1 min-w-0 px-2 py-0.5 text-xs bg-theme-input border border-theme-input rounded text-theme focus:outline-none focus:border-[var(--accent)]"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveMemberAlias(member.userId)}
                              disabled={savingMemberAlias}
                              className="p-1 text-[var(--accent)] hover:bg-theme-item rounded cursor-pointer"
                            >
                              <Check size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMemberId(null)}
                              className="p-1 text-theme-hint hover:text-theme rounded cursor-pointer"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-xs font-medium text-theme truncate">{label}</span>
                              {member.role && member.role !== 'member' && (
                                <span className="text-[10px] px-1 rounded bg-[var(--accent-soft)] text-[var(--accent)] flex-shrink-0">
                                  {formatRoleLabel(member.role, conversation.scope)}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-theme-hint font-mono truncate">
                              {shortId(member.userId)}
                            </div>
                          </>
                        )}
                      </div>
                      {!isEditing && (
                        <div className="flex items-center gap-0.5 flex-shrink-0">
                          {canMuteMember && (
                            <button
                              type="button"
                              onClick={() => setMuteTarget({ userId: member.userId, name: label })}
                              title="禁言成员"
                              className="p-1 text-theme-hint hover:text-red-500 rounded transition-colors cursor-pointer opacity-75 group-hover:opacity-100"
                            >
                              <VolumeX size={13} />
                            </button>
                          )}
                          {canKickMember && (
                            <button
                              type="button"
                              onClick={() => setKickTarget({ userId: member.userId, name: label })}
                              title={conversation.scope === 'group' ? '踢出群聊' : '踢出频道'}
                              className="p-1 text-theme-hint hover:text-red-500 rounded transition-colors cursor-pointer opacity-75 group-hover:opacity-100"
                            >
                              <UserX size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemberId(member.userId)
                              setMemberRemarkDraft(member.remark || '')
                            }}
                            title="设置本地备注名"
                            className="p-1 text-theme-hint hover:text-[var(--accent)] rounded transition-colors cursor-pointer"
                          >
                            <Pencil size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* 快捷操作 */}
        <section className="space-y-1.5">
          <button
            type="button"
            onClick={() => void onTogglePin()}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-xl bg-theme-item hover:bg-theme-item-hover text-theme transition-colors cursor-pointer"
          >
            <Pin size={14} className={conversation.pinned ? 'text-[var(--accent)]' : 'text-theme-hint'} />
            <span>{conversation.pinned ? '取消置顶会话' : '置顶会话'}</span>
          </button>

          {confirmAction ? (
            <div className="rounded-xl bg-theme-item border border-theme-divider p-3 space-y-2">
              <div className="text-xs text-theme leading-relaxed">
                {confirmAction === 'clear'
                  ? '确定清空该会话在本地保存的所有聊天记录吗？'
                  : '确定从会话列表移除该会话（含本地历史记录）吗？收到新消息时仍会自动恢复。'}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  disabled={busyAction}
                  className="px-2.5 py-1 text-xs text-theme-secondary hover:text-theme rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmAction()}
                  disabled={busyAction}
                  className="px-2.5 py-1 text-xs bg-red-500 hover:bg-red-600 text-white rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {busyAction && <Loader2 size={11} className="animate-spin" />}
                  确认
                </button>
              </div>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setConfirmAction('clear')}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-xl bg-theme-item hover:bg-theme-item-hover text-theme-secondary hover:text-theme transition-colors cursor-pointer"
              >
                <Eraser size={14} />
                <span>清空本地记录</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction('remove')}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-xl bg-theme-item hover:bg-theme-item-hover text-red-500 transition-colors cursor-pointer"
              >
                <Trash2 size={14} />
                <span>移除会话</span>
              </button>
            </>
          )}
        </section>
      </div>

      {onMuteMember && (
        <MuteDialog
          open={Boolean(muteTarget)}
          targetName={muteTarget?.name ?? ''}
          targetId={muteTarget?.userId ?? ''}
          submitting={muting}
          onClose={() => {
            if (!muting) setMuteTarget(null)
          }}
          onConfirm={async (durationSeconds) => {
            if (!muteTarget || muting) return
            setMuting(true)
            try {
              await onMuteMember(muteTarget.userId, muteTarget.name, durationSeconds)
              showToast(
                durationSeconds > 0
                  ? `已禁言 ${muteTarget.name}（${formatMuteDuration(durationSeconds)}）`
                  : `已解除 ${muteTarget.name} 的禁言`,
                'success',
              )
              setMuteTarget(null)
            } catch (err) {
              showToast(err instanceof Error ? err.message : '禁言操作失败', 'error')
            } finally {
              setMuting(false)
            }
          }}
        />
      )}

      {onKickMember && (
        <KickDialog
          open={Boolean(kickTarget)}
          targetName={kickTarget?.name ?? ''}
          targetId={kickTarget?.userId ?? ''}
          scope={conversation.scope}
          submitting={kicking}
          onClose={() => {
            if (!kicking) setKickTarget(null)
          }}
          onConfirm={async (permanent) => {
            if (!kickTarget || kicking) return
            setKicking(true)
            try {
              await onKickMember(kickTarget.userId, kickTarget.name, permanent)
              const scopeText = conversation.scope === 'group' ? '群聊' : '频道'
              const banSuffix = permanent && conversation.scope === 'group' ? '（并拒绝再次加群）' : ''
              showToast(`已将 ${kickTarget.name} 移出${scopeText}${banSuffix}`, 'success')
              setKickTarget(null)
            } catch (err) {
              showToast(err instanceof Error ? err.message : '踢出成员失败', 'error')
            } finally {
              setKicking(false)
            }
          }}
        />
      )}
    </div>
  )
}

export default ChatInfoPanel
