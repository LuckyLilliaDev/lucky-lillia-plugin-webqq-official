export const API_PREFIX = '/api/webqq-official'
export const FACE_PREFIX = '/webqq-official-face'
export const PAGE_ID = 'webqq-official'
export const PAGE_TITLE = 'WebQQ官机版'

export type OfficialScope = 'group' | 'c2c' | 'guild_channel' | 'guild_dm'

const PRIVATE_GUILD_PREFIX = 'private:qqguild:'
const PRIVATE_PREFIX = 'private:'
const GUILD_PREFIX = 'qqguild:'

export function detectScope(channelId: string): OfficialScope {
  if (channelId.startsWith(PRIVATE_GUILD_PREFIX)) return 'guild_dm'
  if (channelId.startsWith(PRIVATE_PREFIX)) return 'c2c'
  if (channelId.startsWith(GUILD_PREFIX)) return 'guild_channel'
  return 'group'
}

export function extractPeerId(channelId: string): string {
  if (channelId.startsWith(PRIVATE_GUILD_PREFIX)) return channelId.slice(PRIVATE_GUILD_PREFIX.length)
  if (channelId.startsWith(PRIVATE_PREFIX)) return channelId.slice(PRIVATE_PREFIX.length)
  if (channelId.startsWith(GUILD_PREFIX)) return channelId.slice(GUILD_PREFIX.length)
  return channelId
}

export function buildChannelId(scope: 'group' | 'c2c', peerId: string): string {
  const trimmed = peerId.trim()
  if (scope === 'c2c') {
    return trimmed.startsWith(PRIVATE_PREFIX) ? trimmed : `${PRIVATE_PREFIX}${trimmed}`
  }
  return trimmed
}

export function qqOfficialAvatarUrl(appId: string, openid: string, size: 100 | 640 = 100): string {
  if (!appId || !openid) return ''
  return `https://q.qlogo.cn/qqapp/${encodeURIComponent(appId)}/${encodeURIComponent(openid)}/${size}`
}

export function conversationKey(botSid: string, channelId: string): string {
  return `${botSid}::${channelId}`
}

export type ApiResponse<T> =
  | { success: true; data: T }
  | { success: false; message: string }

export interface OfficialBotInfo {
  sid: string
  appId: string
  name: string
  avatar: string
  status: number
  features: string[]
}

export interface PassiveTargetItem {
  msgId: string
  eventId?: string
  receivedAt: number
  expiresAt: number
  usedCount: number
  maxCount: number | null
  preview: string
  senderName: string
}

export interface PassiveWindowState {
  available: boolean
  mode: 'passive' | 'proactive'
  lastMsgId?: string
  lastEventId?: string
  receivedAt?: number
  expiresAt?: number
  usedCount: number
  maxCount: number | null
  remainingCount: number | null
  recentTargets: PassiveTargetItem[]
}

export interface GroupBotState {
  allowProactiveMsg?: boolean
  recvMsgSetting?: 'all' | 'only_mention' | 'mention_and_context' | string
  memberRole?: 'member' | 'owner' | 'admin' | string
  joinedAt?: string
  memberCount?: number
  updatedAt?: number
}

export interface OfficialGuildSummary {
  guildId: string
  name: string
  icon: string
  memberCount?: number
}

export interface OfficialConversation {
  key: string
  botSid: string
  channelId: string
  scope: OfficialScope
  peerId: string
  guildId?: string
  guildName?: string
  guildIcon?: string
  channelSubType?: number
  name: string
  remark: string
  avatar: string
  pinned: boolean
  unreadCount: number
  lastMsgTime: number
  lastMsgPreview: string
  lastMsgId?: string
  memberCount?: number
  passiveWindow?: PassiveWindowState
  botState?: GroupBotState
  hidden?: boolean
  source: 'event' | 'guild_sync' | 'manual'
}

export interface OfficialKeyboardButton {
  id?: string
  label: string
  visitedLabel?: string
  style?: 0 | 1 | 3 | 4
  actionType: 0 | 1 | 2
  data: string
  enter?: boolean
  reply?: boolean
  unsupportTips?: string
}

export interface OfficialKeyboardRow {
  buttons: OfficialKeyboardButton[]
}

export type OfficialMessageElement =
  | { type: 'text'; text: string }
  | { type: 'at'; userId?: string; name?: string; all?: boolean }
  | { type: 'face'; id: string; name?: string }
  | { type: 'sharp'; channelId: string; name?: string }
  | { type: 'quote'; msgId: string; content?: string; senderName?: string }
  | { type: 'image'; url: string; width?: number; height?: number; filename?: string; size?: number; localFile?: string }
  | { type: 'video'; url: string; filename?: string; size?: number; localFile?: string }
  | { type: 'audio'; url: string; wavUrl?: string; asrText?: string; filename?: string; size?: number; localFile?: string }
  | { type: 'file'; url: string; filename?: string; size?: number; contentType?: string; localFile?: string }
  | { type: 'markdown'; content: string; templateId?: string; params?: { key: string; values: string[] }[] }
  | { type: 'keyboard'; rows: OfficialKeyboardRow[]; templateId?: string }
  | { type: 'ark'; templateId?: number; raw: Record<string, unknown> }
  | { type: 'card'; title?: string; url?: string; desc?: string; image?: string; prompt?: string }
  | { type: 'system'; text: string }

export interface OfficialMessageReaction {
  emojiType: number
  emojiId: string
  count: number
  me?: boolean
}

export interface OfficialMessage {
  id: string
  msgId: string
  botSid: string
  channelId: string
  scope: OfficialScope
  senderId: string
  senderName: string
  senderAvatar: string
  senderRole?: string
  isSelf: boolean
  timestamp: number
  content: string
  elements: OfficialMessageElement[]
  quoteMsgId?: string
  recalled: boolean
  sendMode?: 'passive' | 'proactive' | 'other_plugin'
  passiveMsgId?: string
  reactions?: OfficialMessageReaction[]
  rawJson?: string
}

export interface OfficialNotification {
  id: string
  botSid: string
  eventType: string
  title: string
  description: string
  channelId?: string
  peerId?: string
  userId?: string
  userName?: string
  timestamp: number
  read: boolean
  rawJson?: string
}

export interface OfficialMember {
  userId: string
  name: string
  remark?: string
  avatar: string
  role?: string
  joinedAt?: number
  source: 'api' | 'observed'
}

export interface UploadedMedia {
  filePath: string
  filename: string
  mime: string
  size: number
  kind: 'image' | 'video' | 'audio' | 'file'
  previewUrl: string
}

export type SendMessageSegment =
  | { type: 'text'; text: string }
  | { type: 'at'; userId?: string; name?: string; all?: boolean }
  | { type: 'face'; id: string; name?: string }
  | { type: 'image'; filePath?: string; url?: string; filename?: string }
  | { type: 'video'; filePath?: string; url?: string; filename?: string }
  | { type: 'audio'; filePath?: string; url?: string; filename?: string }
  | { type: 'file'; filePath?: string; url?: string; filename?: string }

export interface SendMessageRequest {
  botSid: string
  channelId: string
  mode: 'normal' | 'markdown' | 'ark'
  text?: string
  segments?: SendMessageSegment[]
  markdown?: string
  buttons?: OfficialKeyboardRow[]
  arkJson?: string
  quoteMsgId?: string
  passiveMsgId?: string
  forceProactive?: boolean
}

export interface ChatsListResponse {
  conversations: OfficialConversation[]
  guilds: OfficialGuildSummary[]
}

export interface CreateChatRequest {
  botSid: string
  scope: 'group' | 'c2c' | 'guild_channel' | 'guild_dm'
  peerId?: string
  channelId?: string
  guildId?: string
  name?: string
  remark?: string
}

export interface PatchChatRequest {
  botSid: string
  channelId: string
  remark?: string
  pinned?: boolean
  unreadCount?: number
  hidden?: boolean
  name?: string
}

export interface ChatInfoResponse {
  conversation: OfficialConversation
  botState?: GroupBotState
  passiveWindow: PassiveWindowState
}

export interface ChatMembersResponse {
  members: OfficialMember[]
  source: 'api' | 'observed' | 'mixed'
  apiError?: string
}

export interface UpdateContactAliasRequest {
  botSid: string
  userId: string
  remark: string
}

export interface MuteMemberRequest {
  botSid: string
  channelId: string
  userId: string
  /** Mute duration in seconds; 0 lifts the mute. Max 30 days (2592000s). */
  durationSeconds: number
}

export interface MuteMemberResponse {
  ok: boolean
  muted: boolean
  durationSeconds: number
  userId: string
}

export interface KickMemberRequest {
  botSid: string
  channelId: string
  userId: string
  /** Group only: also add member to group blacklist (拒绝再次加群). */
  permanent?: boolean
}

export interface KickMemberResponse {
  ok: boolean
  userId: string
  permanent: boolean
}

export interface MessagesListResponse {
  messages: OfficialMessage[]
  hasMore: boolean
  passiveWindow: PassiveWindowState
}

export interface SendMessageResponse {
  messages: OfficialMessage[]
  conversation: OfficialConversation
  passiveWindow: PassiveWindowState
}

export interface RecallMessageRequest {
  botSid: string
  channelId: string
  msgId: string
}

export interface ReactionMessageRequest {
  botSid: string
  channelId: string
  msgId: string
  emojiType: number
  emojiId: string
  action: 'add' | 'remove'
}

export interface ClearMessagesRequest {
  botSid: string
  channelId: string
}

export interface NotificationsListResponse {
  notifications: OfficialNotification[]
  unreadCount: number
}

export interface NotificationsReadRequest {
  botSid: string
  id?: string
}

export interface NotificationsClearRequest {
  botSid: string
}

export type OfficialSSEEvent =
  | { type: 'connected'; data: { timestamp: number } }
  | { type: 'bots-changed'; data: { bots: OfficialBotInfo[] } }
  | { type: 'message'; data: { message: OfficialMessage; conversation: OfficialConversation; passiveWindow?: PassiveWindowState } }
  | { type: 'message-recalled'; data: { botSid: string; channelId: string; msgId: string } }
  | { type: 'message-reaction'; data: { botSid: string; channelId: string; msgId: string; reactions: OfficialMessageReaction[] } }
  | { type: 'conversation-updated'; data: { conversation: OfficialConversation } }
  | { type: 'conversation-removed'; data: { botSid: string; channelId: string } }
  | { type: 'notification'; data: { notification: OfficialNotification; unreadCount: number } }
  | { type: 'passive-updated'; data: { botSid: string; channelId: string; passiveWindow: PassiveWindowState } }
