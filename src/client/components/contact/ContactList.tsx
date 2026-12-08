import React, { useState, useMemo } from 'react'
import {
  Clock,
  Users,
  User,
  Hash,
  Bell,
  Search,
  Plus,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Maximize2,
  Loader2,
  X,
} from 'lucide-react'
import type {
  OfficialBotInfo,
  OfficialConversation,
  OfficialGuildSummary,
  OfficialNotification,
} from '../../../shared/types'
import type { SidebarTab } from '../../stores/webqqOfficialStore'
import { BotSwitcher } from './BotSwitcher'
import { ConversationListItem, RemarkDialog } from './ListItems'
import { NotificationPanel } from './NotificationPanel'
import { markScrolling } from '../../utils/scrollbar'

export interface ContactListProps {
  bots: OfficialBotInfo[]
  activeBotSid: string | null
  sseConnected: boolean
  conversations: OfficialConversation[]
  guilds: OfficialGuildSummary[]
  notifications: OfficialNotification[]
  unreadNotifications: number
  notificationsLoading: boolean
  chatsLoading: boolean
  syncingGuilds: boolean
  activeTab: SidebarTab
  searchQuery: string
  selectedChannelId: string | null
  isFullscreen?: boolean
  fullscreenButton?: boolean
  onSelectBot: (sid: string) => void
  onTabChange: (tab: SidebarTab) => void
  onSearchChange: (q: string) => void
  onSelectConversation: (channelId: string) => void
  onOpenAddChat: () => void
  onSyncGuilds: () => void
  onOpenFullscreen?: () => void
  onTogglePin: (conv: OfficialConversation) => void
  onSaveRemark: (conv: OfficialConversation, remark: string) => Promise<void>
  onCopyId: (conv: OfficialConversation) => void
  onMarkRead: (conv: OfficialConversation) => void
  onClearHistory: (conv: OfficialConversation) => void
  onRemoveConversation: (conv: OfficialConversation) => void
  onRefreshNotifications: () => void
  onMarkNotificationRead: (id?: string) => void
  onClearNotifications: () => void
}

const TABS: { id: SidebarTab; icon: React.ComponentType<{ size?: number }>; label: string }[] = [
  { id: 'recent', icon: Clock, label: '最近' },
  { id: 'group', icon: Users, label: '群聊' },
  { id: 'c2c', icon: User, label: '私聊' },
  { id: 'guild', icon: Hash, label: '频道' },
  { id: 'notifications', icon: Bell, label: '通知' },
]

export const ContactList: React.FC<ContactListProps> = ({
  bots,
  activeBotSid,
  sseConnected,
  conversations,
  guilds,
  notifications,
  unreadNotifications,
  notificationsLoading,
  chatsLoading,
  syncingGuilds,
  activeTab,
  searchQuery,
  selectedChannelId,
  isFullscreen = false,
  fullscreenButton = true,
  onSelectBot,
  onTabChange,
  onSearchChange,
  onSelectConversation,
  onOpenAddChat,
  onSyncGuilds,
  onOpenFullscreen,
  onTogglePin,
  onSaveRemark,
  onCopyId,
  onMarkRead,
  onClearHistory,
  onRemoveConversation,
  onRefreshNotifications,
  onMarkNotificationRead,
  onClearNotifications,
}) => {
  const [collapsedGuilds, setCollapsedGuilds] = useState<Record<string, boolean>>({})
  const [editingRemark, setEditingRemark] = useState<OfficialConversation | null>(null)

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return conversations
    return conversations.filter(c =>
      (c.remark && c.remark.toLowerCase().includes(q))
      || (c.name && c.name.toLowerCase().includes(q))
      || c.peerId.toLowerCase().includes(q)
      || c.channelId.toLowerCase().includes(q)
      || (c.guildName && c.guildName.toLowerCase().includes(q)),
    )
  }, [conversations, searchQuery])

  const groupChats = useMemo(
    () => filteredConversations.filter(c => c.scope === 'group'),
    [filteredConversations],
  )

  const c2cChats = useMemo(
    () => filteredConversations.filter(c => c.scope === 'c2c'),
    [filteredConversations],
  )

  const guildSections = useMemo(() => {
    const channelItems = filteredConversations.filter(c => c.scope === 'guild_channel')
    const dmItems = filteredConversations.filter(c => c.scope === 'guild_dm')

    const guildMeta = new Map<string, { guildId: string; name: string; icon: string; memberCount?: number }>()
    for (const g of guilds) {
      guildMeta.set(g.guildId, { guildId: g.guildId, name: g.name, icon: g.icon, memberCount: g.memberCount })
    }
    for (const ch of channelItems) {
      const gid = ch.guildId || 'unknown'
      if (!guildMeta.has(gid)) {
        guildMeta.set(gid, {
          guildId: gid,
          name: ch.guildName || gid,
          icon: ch.guildIcon || '',
        })
      }
    }

    const grouped = Array.from(guildMeta.values())
      .map((meta) => ({
        ...meta,
        channels: channelItems.filter(ch => (ch.guildId || 'unknown') === meta.guildId),
      }))
      .filter(section => section.channels.length > 0 || !searchQuery.trim())

    return { grouped, dmItems }
  }, [filteredConversations, guilds, searchQuery])

  const renderItem = (conv: OfficialConversation, compact = false) => (
    <ConversationListItem
      key={conv.key}
      conversation={conv}
      isSelected={selectedChannelId === conv.channelId}
      compact={compact}
      onSelect={() => onSelectConversation(conv.channelId)}
      onTogglePin={() => onTogglePin(conv)}
      onEditRemark={() => setEditingRemark(conv)}
      onCopyId={() => onCopyId(conv)}
      onMarkRead={() => onMarkRead(conv)}
      onClearHistory={() => onClearHistory(conv)}
      onRemove={() => onRemoveConversation(conv)}
    />
  )

  const toggleGuild = (guildId: string) => {
    setCollapsedGuilds(prev => ({ ...prev, [guildId]: !prev[guildId] }))
  }

  return (
    <div className="flex flex-col h-full">
      {/* 顶部 Bot 切换器 + 快捷按钮 */}
      <div className="flex items-center gap-2 px-3 py-2.5 hairline-b">
        <BotSwitcher
          bots={bots}
          activeBotSid={activeBotSid}
          sseConnected={sseConnected}
          onSelectBot={onSelectBot}
        />
        <div className="flex items-center gap-0.5 flex-shrink-0">
          <button
            type="button"
            onClick={onOpenAddChat}
            title="手动添加群聊 / 私聊会话"
            className="p-1.5 text-theme-muted hover:text-[var(--accent)] hover:bg-theme-item rounded-lg transition-colors cursor-pointer"
          >
            <Plus size={16} />
          </button>
          <button
            type="button"
            onClick={onSyncGuilds}
            disabled={syncingGuilds}
            title="同步 QQ 频道列表"
            className="p-1.5 text-theme-muted hover:text-[var(--accent)] hover:bg-theme-item rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={15} className={syncingGuilds ? 'animate-spin' : ''} />
          </button>
          {!isFullscreen && fullscreenButton && onOpenFullscreen && (
            <button
              type="button"
              onClick={onOpenFullscreen}
              title="在新窗口中全屏打开"
              className="p-1.5 text-theme-muted hover:text-[var(--accent)] hover:bg-theme-item rounded-lg transition-colors cursor-pointer"
            >
              <Maximize2 size={15} />
            </button>
          )}
        </div>
      </div>

      {/* 导航 Tabs */}
      <div className="grid grid-cols-5 hairline-b px-1 pt-1.5 gap-0.5">
        {TABS.map((tab) => {
          const Icon = tab.icon
          const active = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-medium rounded-t-lg transition-colors cursor-pointer ${
                active
                  ? 'text-[var(--accent)] fill-selected'
                  : 'text-theme-muted hover:text-theme hover:bg-theme-item'
              }`}
            >
              <Icon size={15} />
              <span>{tab.label}</span>
              {tab.id === 'notifications' && unreadNotifications > 0 && (
                <span className="absolute top-0.5 right-1.5 min-w-[14px] h-[14px] px-0.5 bg-[var(--sys-red)] text-white text-[9px] font-semibold rounded-full flex items-center justify-center">
                  {unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* 通知面板或会话列表 */}
      {activeTab === 'notifications' ? (
        <div className="flex-1 min-h-0">
          <NotificationPanel
            notifications={notifications}
            unreadCount={unreadNotifications}
            loading={notificationsLoading}
            onRefresh={onRefreshNotifications}
            onMarkRead={onMarkNotificationRead}
            onClearAll={onClearNotifications}
            onJumpToChat={(channelId) => {
              onTabChange('recent')
              onSelectConversation(channelId)
            }}
          />
        </div>
      ) : (
        <>
          {/* 搜索框 */}
          <div className="p-2.5 hairline-b">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-theme-hint" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="搜索名称、备注或 OpenID..."
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-theme-input border border-theme-input rounded-lg text-theme placeholder:text-theme-hint focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)] focus:border-[var(--accent)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-theme-hint hover:text-theme cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto webqq-official-scroll" onScroll={(e) => markScrolling(e.currentTarget)}>
            {chatsLoading && conversations.length === 0 ? (
              <div className="flex items-center justify-center h-32">
                <Loader2 size={22} className="animate-spin text-[var(--accent)]" />
              </div>
            ) : activeTab === 'recent' ? (
              filteredConversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-44 px-5 text-center text-theme-hint text-xs gap-2">
                  <Clock size={24} className="opacity-40" />
                  <span>{searchQuery ? '未找到匹配的会话' : '暂无会话记录'}</span>
                  {!searchQuery && (
                    <span className="opacity-80 leading-relaxed">
                      在群内 @ 机器人、给官机发私信，或点右上角 + 输入 OpenID / 同步频道即可开始聊天
                    </span>
                  )}
                </div>
              ) : (
                <div className="py-1">{filteredConversations.map(c => renderItem(c))}</div>
              )
            ) : activeTab === 'group' ? (
              groupChats.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-44 px-5 text-center text-theme-hint text-xs gap-2">
                  <Users size={24} className="opacity-40" />
                  <span>{searchQuery ? '未找到匹配的群聊' : '暂无已发现的群聊'}</span>
                  {!searchQuery && (
                    <button
                      type="button"
                      onClick={onOpenAddChat}
                      className="mt-1 px-3 py-1.5 text-xs rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      + 添加群 OpenID
                    </button>
                  )}
                </div>
              ) : (
                <div className="py-1">{groupChats.map(c => renderItem(c))}</div>
              )
            ) : activeTab === 'c2c' ? (
              c2cChats.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-44 px-5 text-center text-theme-hint text-xs gap-2">
                  <User size={24} className="opacity-40" />
                  <span>{searchQuery ? '未找到匹配的私聊' : '暂无已发现的私聊会话'}</span>
                  {!searchQuery && (
                    <button
                      type="button"
                      onClick={onOpenAddChat}
                      className="mt-1 px-3 py-1.5 text-xs rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      + 添加用户 OpenID
                    </button>
                  )}
                </div>
              ) : (
                <div className="py-1">{c2cChats.map(c => renderItem(c))}</div>
              )
            ) : (
              /* guild tab */
              guildSections.grouped.length === 0 && guildSections.dmItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-44 px-5 text-center text-theme-hint text-xs gap-2">
                  <Hash size={24} className="opacity-40" />
                  <span>{searchQuery ? '未找到匹配的频道' : '暂无频道数据'}</span>
                  {!searchQuery && (
                    <button
                      type="button"
                      onClick={onSyncGuilds}
                      disabled={syncingGuilds}
                      className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw size={12} className={syncingGuilds ? 'animate-spin' : ''} />
                      同步已加入的 QQ 频道
                    </button>
                  )}
                </div>
              ) : (
                <div className="py-1">
                  {guildSections.grouped.map((section) => {
                    const collapsed = !!collapsedGuilds[section.guildId]
                    return (
                      <div key={section.guildId} className="mb-1">
                        <button
                          type="button"
                          onClick={() => toggleGuild(section.guildId)}
                          className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-theme-item-hover text-theme-secondary transition-colors cursor-pointer"
                        >
                          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                          {section.icon ? (
                            <img
                              src={section.icon}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-5 h-5 rounded-md object-cover flex-shrink-0"
                            />
                          ) : (
                            <Hash size={14} className="text-theme-muted flex-shrink-0" />
                          )}
                          <span className="text-xs font-semibold truncate flex-1">{section.name}</span>
                          <span className="text-[11px] text-theme-hint flex-shrink-0">{section.channels.length}</span>
                        </button>
                        {!collapsed && (
                          <div className="pl-2">
                            {section.channels.length === 0 ? (
                              <div className="px-4 py-1.5 text-[11px] text-theme-hint">暂无子频道</div>
                            ) : (
                              section.channels.map(ch => renderItem(ch, true))
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}

                  {guildSections.dmItems.length > 0 && (
                    <div className="mt-2 pt-2 hairline-t">
                      <div className="px-3 py-1 text-[11px] font-medium text-theme-hint">
                        频道私信 ({guildSections.dmItems.length})
                      </div>
                      {guildSections.dmItems.map(dm => renderItem(dm, true))}
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        </>
      )}

      <RemarkDialog
        conversation={editingRemark}
        onClose={() => setEditingRemark(null)}
        onSave={async (remark) => {
          if (editingRemark) await onSaveRemark(editingRemark, remark)
        }}
      />
    </div>
  )
}

export default ContactList
