import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Bot, Plus, RefreshCw } from 'lucide-react'
import { usePageView, usePluginConfig, useSidebar } from '@luckylillia-dev/plugin-sdk/webui'
import {
  PAGE_ID,
  conversationKey,
  type OfficialConversation,
  type SendMessageRequest,
  type UploadedMedia,
} from '../../shared/types'
import { showToast, webui } from '../context'
import { mediaProxyUrl, uploadMedia } from '../utils/api'
import { useOfficialSSE } from '../hooks/useSSE'
import { useWebQQOfficialStore } from '../stores/webqqOfficialStore'
import { ContactList } from './contact/ContactList'
import { AddChatModal } from './contact/AddChatModal'
import { ChatInfoPanel } from './info/ChatInfoPanel'
import { ChatWindow } from './chat/ChatWindow'
import { ImagePreviewModal, VideoPreviewModal } from './common/PreviewModals'

interface ClientSettings {
  autoHideSidebar?: boolean
  fullscreenButton?: boolean
}

export const WebQQOfficialPage: React.FC = () => {
  const { fullscreen } = usePageView()
  const { setCollapsed } = useSidebar()
  const { value: settings } = usePluginConfig<ClientSettings>()
  const autoHideSidebar = settings?.autoHideSidebar ?? false
  const fullscreenButton = settings?.fullscreenButton ?? true

  useOfficialSSE(true)

  const {
    bots,
    activeBotSid,
    conversations,
    guilds,
    chatsLoading,
    syncingGuilds,
    activeTab,
    searchQuery,
    selectedChannelId,
    showInfoPanel,
    messagesByChannel,
    hasMoreByChannel,
    loadingMessages,
    sending,
    membersByChannel,
    membersMetaByChannel,
    notifications,
    unreadNotifications,
    notificationsLoading,
    sseConnected,
    setActiveTab,
    setSearchQuery,
    setShowInfoPanel,
    setActiveBot,
    syncGuilds,
    selectConversation,
    addConversation,
    updateConversation,
    removeConversation,
    refreshChatInfo,
    loadMembers,
    updateMemberAlias,
    muteMember,
    kickMember,
    loadMessages,
    sendMessage,
    recallMessage,
    toggleReaction,
    clearChatHistory,
    loadNotifications,
    markNotificationRead,
    clearNotifications,
  } = useWebQQOfficialStore()

  const [showAddModal, setShowAddModal] = useState(false)
  const [showChatOnMobile, setShowChatOnMobile] = useState(false)
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null)
  const [previewVideoUrl, setPreviewVideoUrl] = useState<string | null>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const [drawerInfoPanel, setDrawerInfoPanel] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1280 : false,
  )

  useEffect(() => {
    const el = shellRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = (width: number) => setDrawerInfoPanel(width < 1100)
    update(el.getBoundingClientRect().width)
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) update(entry.contentRect.width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (autoHideSidebar && !fullscreen) {
      setCollapsed(true)
    }
  }, [autoHideSidebar, fullscreen, setCollapsed])

  const activeBot = useMemo(
    () => bots.find(b => b.sid === activeBotSid) ?? bots[0] ?? null,
    [bots, activeBotSid],
  )

  const selectedConversation = useMemo(
    () => conversations.find(c => c.channelId === selectedChannelId) ?? null,
    [conversations, selectedChannelId],
  )

  const activeKey = activeBot && selectedConversation
    ? conversationKey(activeBot.sid, selectedConversation.channelId)
    : ''

  const currentMessages = activeKey ? (messagesByChannel[activeKey] ?? []) : []
  const currentHasMore = activeKey ? (hasMoreByChannel[activeKey] ?? false) : false
  const currentMembers = activeKey ? (membersByChannel[activeKey] ?? []) : []
  const currentMembersMeta = activeKey ? membersMetaByChannel[activeKey] : undefined

  // Fetch members when opening info panel or switching to a group/guild conversation
  useEffect(() => {
    if (!activeBot || !selectedConversation) return
    if (showInfoPanel || selectedConversation.scope === 'group' || selectedConversation.scope === 'guild_channel') {
      const key = conversationKey(activeBot.sid, selectedConversation.channelId)
      if (!membersByChannel[key] && !membersMetaByChannel[key]?.loading) {
        void loadMembers(selectedConversation.channelId)
      }
    }
  }, [activeBot, selectedConversation, showInfoPanel, membersByChannel, membersMetaByChannel, loadMembers])

  const handleCopyText = useCallback((text: string, label?: string) => {
    if (!text) return
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(
        () => showToast(`已复制${label ? ` ${label}` : ''}`, 'success'),
        () => showToast('复制失败，请手动复制', 'error'),
      )
    } else {
      showToast('当前环境不支持剪贴板写入', 'warning')
    }
  }, [])

  const handleOpenFullscreen = useCallback(() => {
    window.open(webui().pageHref(PAGE_ID, { fullscreen: true }), '_blank')
  }, [])

  const handleSelectConversation = useCallback((channelId: string) => {
    setShowChatOnMobile(true)
    void selectConversation(channelId).catch((err) => {
      showToast(err instanceof Error ? err.message : '加载消息失败', 'error')
    })
  }, [selectConversation])

  const handleSyncGuilds = useCallback(() => {
    void syncGuilds().then(
      () => showToast('频道列表已同步', 'success'),
      (err) => showToast(err instanceof Error ? err.message : '同步频道失败', 'error'),
    )
  }, [syncGuilds])

  const handleTogglePin = useCallback(async (conv: OfficialConversation) => {
    try {
      await updateConversation({ channelId: conv.channelId, pinned: !conv.pinned })
      showToast(conv.pinned ? '已取消置顶' : '已置顶', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : '置顶操作失败', 'error')
    }
  }, [updateConversation])

  const handleSaveRemark = useCallback(async (conv: OfficialConversation, remark: string) => {
    try {
      await updateConversation({ channelId: conv.channelId, remark })
      showToast(remark ? '备注已更新' : '已清除备注', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : '修改备注失败', 'error')
      throw err
    }
  }, [updateConversation])

  const handleClearHistory = useCallback(async (conv: OfficialConversation) => {
    try {
      await clearChatHistory(conv.channelId)
      showToast('已清空本地消息记录', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : '清空失败', 'error')
    }
  }, [clearChatHistory])

  const handleRemoveConversation = useCallback(async (conv: OfficialConversation) => {
    try {
      await removeConversation(conv.channelId)
      if (selectedChannelId === conv.channelId) setShowChatOnMobile(false)
      showToast('已移除会话', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : '移除会话失败', 'error')
    }
  }, [removeConversation, selectedChannelId])

  const handleLoadMore = useCallback(async () => {
    if (!selectedConversation) return
    try {
      await loadMessages(selectedConversation.channelId, { loadMore: true })
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载更多消息失败', 'error')
    }
  }, [selectedConversation, loadMessages])

  const handleSend = useCallback(async (req: Omit<SendMessageRequest, 'botSid' | 'channelId'>) => {
    try {
      await sendMessage(req)
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发送失败', 'error')
      throw err
    }
  }, [sendMessage])

  const handleUpload = useCallback(async (file: File, kind?: UploadedMedia['kind']) => {
    try {
      return await uploadMedia(file, kind)
    } catch (err) {
      showToast(err instanceof Error ? err.message : '上传文件失败', 'error')
      throw err
    }
  }, [])

  const handleRecall = useCallback(async (msg: Parameters<typeof recallMessage>[0]) => {
    try {
      await recallMessage(msg)
      showToast('消息已撤回', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : '撤回失败', 'error')
    }
  }, [recallMessage])

  const handleReaction = useCallback(async (
    msg: Parameters<typeof toggleReaction>[0],
    emojiType: number,
    emojiId: string,
    add: boolean,
  ) => {
    try {
      await toggleReaction(msg, emojiType, emojiId, add)
    } catch (err) {
      showToast(err instanceof Error ? err.message : '表情回应失败', 'error')
    }
  }, [toggleReaction])

  const handleRefreshInfo = useCallback(async () => {
    if (!selectedConversation) return
    try {
      await refreshChatInfo(selectedConversation.channelId)
      showToast('会话状态已更新', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : '刷新会话状态失败', 'error')
    }
  }, [selectedConversation, refreshChatInfo])

  const handleMuteMember = useCallback(async (userId: string, _userName: string, durationSeconds: number) => {
    if (!selectedConversation) return
    await muteMember(selectedConversation.channelId, userId, durationSeconds)
  }, [selectedConversation, muteMember])

  const handleKickMember = useCallback(async (userId: string, _userName: string, permanent: boolean) => {
    if (!selectedConversation) return
    await kickMember(selectedConversation.channelId, userId, permanent)
  }, [selectedConversation, kickMember])

  const containerHeightClass = fullscreen
    ? 'webqq-official-shell-fullscreen'
    : 'webqq-official-shell-normal'

  return (
    <>
      <div ref={shellRef} className={`webqq-official-shell relative flex ${containerHeightClass} glass glass-regular rounded-none md:rounded-[var(--r-panel)] -m-4 md:m-0 overflow-hidden`}>
        {/* 左侧联系人 / 会话侧边栏 */}
        <div
          className={`w-full md:w-72 md:border-r md:border-[var(--hairline)] flex-shrink-0 flex-col h-full min-h-0 ${
            showChatOnMobile ? 'hidden md:flex' : 'flex'
          }`}
        >
          <ContactList
            bots={bots}
            activeBotSid={activeBot?.sid ?? null}
            sseConnected={sseConnected}
            conversations={conversations}
            guilds={guilds}
            notifications={notifications}
            unreadNotifications={unreadNotifications}
            notificationsLoading={notificationsLoading}
            chatsLoading={chatsLoading}
            syncingGuilds={syncingGuilds}
            activeTab={activeTab}
            searchQuery={searchQuery}
            selectedChannelId={selectedChannelId}
            isFullscreen={fullscreen}
            fullscreenButton={fullscreenButton}
            onSelectBot={(sid) => {
              setShowChatOnMobile(false)
              void setActiveBot(sid)
            }}
            onTabChange={setActiveTab}
            onSearchChange={setSearchQuery}
            onSelectConversation={handleSelectConversation}
            onOpenAddChat={() => setShowAddModal(true)}
            onSyncGuilds={handleSyncGuilds}
            onOpenFullscreen={handleOpenFullscreen}
            onTogglePin={(conv) => void handleTogglePin(conv)}
            onSaveRemark={handleSaveRemark}
            onCopyId={(conv) => handleCopyText(conv.peerId, 'ID')}
            onMarkRead={(conv) => {
              void updateConversation({ channelId: conv.channelId, unreadCount: 0 }).catch(() => { /* ignore */ })
            }}
            onClearHistory={(conv) => void handleClearHistory(conv)}
            onRemoveConversation={(conv) => void handleRemoveConversation(conv)}
            onRefreshNotifications={() => void loadNotifications()}
            onMarkNotificationRead={(id) => void markNotificationRead(id)}
            onClearNotifications={() => {
              void clearNotifications().then(
                () => showToast('已清空通知', 'success'),
                (err) => showToast(err instanceof Error ? err.message : '清空失败', 'error'),
              )
            }}
          />
        </div>

        {/* 中央聊天窗口 */}
        <div
          className={`flex-1 flex-col min-w-0 h-full min-h-0 ${
            showChatOnMobile ? 'flex' : 'hidden md:flex'
          }`}
        >
          {activeBot && selectedConversation ? (
            <ChatWindow
              bot={activeBot}
              conversation={selectedConversation}
              messages={currentMessages}
              hasMore={currentHasMore}
              loading={loadingMessages}
              sending={sending}
              passiveWindow={selectedConversation.passiveWindow}
              members={currentMembers}
              showInfoPanel={showInfoPanel}
              isMobile={showChatOnMobile}
              isFullscreen={fullscreen}
              fullscreenButton={fullscreenButton}
              onBack={() => setShowChatOnMobile(false)}
              onToggleInfoPanel={() => setShowInfoPanel(!showInfoPanel)}
              onToggleFullscreen={handleOpenFullscreen}
              onLoadMore={handleLoadMore}
              onSend={handleSend}
              onUpload={handleUpload}
              onRecall={handleRecall}
              onReaction={handleReaction}
              onRefreshInfo={handleRefreshInfo}
              onMuteMember={handleMuteMember}
              onKickMember={handleKickMember}
              onPreviewImage={(url) => setPreviewImageUrl(url)}
              onPreviewVideo={(url) => setPreviewVideoUrl(url)}
              onCopyText={handleCopyText}
              mediaProxyUrl={mediaProxyUrl}
            />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
              <div className="w-16 h-16 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center mb-4">
                <Bot size={32} />
              </div>
              <h3 className="text-base font-semibold text-theme">WebQQ 官机版</h3>
              <p className="text-xs text-theme-hint max-w-sm mt-1.5 leading-relaxed">
                在左侧选择一个群聊、私聊或频道开始收发消息；支持原生 Markdown、交互按钮、富媒体与被动回复窗口实时提示。
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
                <button
                  type="button"
                  onClick={() => setShowAddModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium btn-primary cursor-pointer"
                >
                  <Plus size={14} /> 手动添加会话
                </button>
                <button
                  type="button"
                  onClick={handleSyncGuilds}
                  disabled={syncingGuilds}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium btn-glass transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={13} className={syncingGuilds ? 'animate-spin' : ''} /> 同步 QQ 频道
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 右侧会话详情 / 被动窗口 / 成员面板：宽屏内联三栏，窄容器（<1100px）转为右侧滑出抽屉避免挤压聊天窗 */}
        {showInfoPanel && selectedConversation && (
          drawerInfoPanel ? (
            <div className="fixed inset-0 h-[100dvh] z-50 md:absolute md:inset-0 md:h-auto md:z-40 flex justify-end">
              <div
                className="flex-1 scrim"
                onClick={() => setShowInfoPanel(false)}
                aria-hidden="true"
              />
              <div className="w-full sm:w-80 max-w-[90vw] h-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:pt-0 md:pb-0 glass glass-thick glass-dense rounded-none hairline-l flex-shrink-0">
                <ChatInfoPanel
                  conversation={selectedConversation}
                  passiveWindow={selectedConversation.passiveWindow}
                  members={currentMembers}
                  membersMeta={currentMembersMeta}
                  botAppId={activeBot?.appId}
                  onClose={() => setShowInfoPanel(false)}
                  onCopyText={handleCopyText}
                  onUpdateRemark={(remark) => handleSaveRemark(selectedConversation, remark)}
                  onRefreshInfo={handleRefreshInfo}
                  onRefreshMembers={() => loadMembers(selectedConversation.channelId)}
                  onUpdateMemberAlias={async (userId, remark) => {
                    try {
                      await updateMemberAlias(userId, remark, selectedConversation.channelId)
                      showToast(remark ? '成员备注已保存' : '已清除成员备注', 'success')
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : '保存成员备注失败', 'error')
                    }
                  }}
                  onMuteMember={handleMuteMember}
                  onKickMember={handleKickMember}
                  onTogglePin={() => handleTogglePin(selectedConversation)}
                  onClearHistory={() => handleClearHistory(selectedConversation)}
                  onRemoveConversation={() => handleRemoveConversation(selectedConversation)}
                />
              </div>
            </div>
          ) : (
            <div className="w-80 hairline-l flex-shrink-0">
              <ChatInfoPanel
                conversation={selectedConversation}
                passiveWindow={selectedConversation.passiveWindow}
                members={currentMembers}
                membersMeta={currentMembersMeta}
                botAppId={activeBot?.appId}
                onClose={() => setShowInfoPanel(false)}
                onCopyText={handleCopyText}
                onUpdateRemark={(remark) => handleSaveRemark(selectedConversation, remark)}
                onRefreshInfo={handleRefreshInfo}
                onRefreshMembers={() => loadMembers(selectedConversation.channelId)}
                onUpdateMemberAlias={async (userId, remark) => {
                  try {
                    await updateMemberAlias(userId, remark, selectedConversation.channelId)
                    showToast(remark ? '成员备注已保存' : '已清除成员备注', 'success')
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : '保存成员备注失败', 'error')
                  }
                }}
                onMuteMember={handleMuteMember}
                onKickMember={handleKickMember}
                onTogglePin={() => handleTogglePin(selectedConversation)}
                onClearHistory={() => handleClearHistory(selectedConversation)}
                onRemoveConversation={() => handleRemoveConversation(selectedConversation)}
              />
            </div>
          )
        )}
      </div>

      <AddChatModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        onSubmit={async (req) => {
          const created = await addConversation(req)
          showToast('会话已添加', 'success')
          handleSelectConversation(created.channelId)
        }}
      />

      <ImagePreviewModal
        url={previewImageUrl}
        onClose={() => setPreviewImageUrl(null)}
      />

      <VideoPreviewModal
        url={previewVideoUrl}
        onClose={() => setPreviewVideoUrl(null)}
      />
    </>
  )
}

export default WebQQOfficialPage
