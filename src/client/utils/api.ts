import {
  API_PREFIX,
  type ApiResponse,
  type ChatInfoResponse,
  type ChatMembersResponse,
  type ChatsListResponse,
  type ClearMessagesRequest,
  type CreateChatRequest,
  type KickMemberRequest,
  type KickMemberResponse,
  type MessagesListResponse,
  type MuteMemberRequest,
  type MuteMemberResponse,
  type NotificationsClearRequest,
  type NotificationsListResponse,
  type NotificationsReadRequest,
  type OfficialBotInfo,
  type OfficialConversation,
  type OfficialSSEEvent,
  type PatchChatRequest,
  type ReactionMessageRequest,
  type RecallMessageRequest,
  type SendMessageRequest,
  type SendMessageResponse,
  type UpdateContactAliasRequest,
  type UploadedMedia,
} from '../../shared/types'
import { webui } from '../context'

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await webui().fetch(path, init)
  let parsed: ApiResponse<T> | null = null
  try {
    parsed = (await response.json()) as ApiResponse<T>
  } catch {
    // non-JSON response
  }
  const errorMsg = parsed && 'message' in parsed && typeof parsed.message === 'string'
    ? parsed.message
    : undefined
  if (!response.ok) {
    throw new Error(errorMsg || `请求失败 (HTTP ${response.status})`)
  }
  if (!parsed || !parsed.success) {
    throw new Error(errorMsg || '请求失败')
  }
  return parsed.data
}

function jsonInit(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

export function fetchBots(signal?: AbortSignal): Promise<OfficialBotInfo[]> {
  return requestJson<OfficialBotInfo[]>(`${API_PREFIX}/bots`, { signal })
}

export function fetchChats(botSid: string, signal?: AbortSignal): Promise<ChatsListResponse> {
  const params = new URLSearchParams({ botSid })
  return requestJson<ChatsListResponse>(`${API_PREFIX}/chats?${params}`, { signal })
}

export function createChat(req: CreateChatRequest): Promise<OfficialConversation> {
  return requestJson<OfficialConversation>(`${API_PREFIX}/chats`, jsonInit('POST', req))
}

export function syncGuilds(botSid: string): Promise<ChatsListResponse> {
  return requestJson<ChatsListResponse>(`${API_PREFIX}/chats/sync-guilds`, jsonInit('POST', { botSid }))
}

export function patchChat(req: PatchChatRequest): Promise<OfficialConversation> {
  return requestJson<OfficialConversation>(`${API_PREFIX}/chats`, jsonInit('PATCH', req))
}

export function deleteChat(botSid: string, channelId: string): Promise<{ deleted: boolean }> {
  const params = new URLSearchParams({ botSid, channelId })
  return requestJson<{ deleted: boolean }>(`${API_PREFIX}/chats?${params}`, { method: 'DELETE' })
}

export function fetchChatInfo(botSid: string, channelId: string, signal?: AbortSignal): Promise<ChatInfoResponse> {
  const params = new URLSearchParams({ botSid, channelId })
  return requestJson<ChatInfoResponse>(`${API_PREFIX}/chats/info?${params}`, { signal })
}

export function fetchChatMembers(botSid: string, channelId: string, signal?: AbortSignal): Promise<ChatMembersResponse> {
  const params = new URLSearchParams({ botSid, channelId })
  return requestJson<ChatMembersResponse>(`${API_PREFIX}/chats/members?${params}`, { signal })
}

export function updateContactAlias(req: UpdateContactAliasRequest): Promise<{ userId: string; remark: string }> {
  return requestJson<{ userId: string; remark: string }>(`${API_PREFIX}/contacts/alias`, jsonInit('PATCH', req))
}

export function muteMember(req: MuteMemberRequest): Promise<MuteMemberResponse> {
  return requestJson<MuteMemberResponse>(`${API_PREFIX}/chats/mute`, jsonInit('POST', req))
}

export function kickMember(req: KickMemberRequest): Promise<KickMemberResponse> {
  return requestJson<KickMemberResponse>(`${API_PREFIX}/chats/kick`, jsonInit('POST', req))
}

export function fetchMessages(
  botSid: string,
  channelId: string,
  options?: { beforeTs?: number; limit?: number; signal?: AbortSignal },
): Promise<MessagesListResponse> {
  const params = new URLSearchParams({
    botSid,
    channelId,
    limit: String(options?.limit ?? 50),
  })
  if (options?.beforeTs && options.beforeTs > 0) {
    params.set('beforeTs', String(options.beforeTs))
  }
  return requestJson<MessagesListResponse>(`${API_PREFIX}/messages?${params}`, { signal: options?.signal })
}

export function sendMessage(req: SendMessageRequest): Promise<SendMessageResponse> {
  return requestJson<SendMessageResponse>(`${API_PREFIX}/messages`, jsonInit('POST', req))
}

export function recallMessage(req: RecallMessageRequest): Promise<{ recalled: boolean }> {
  return requestJson<{ recalled: boolean }>(`${API_PREFIX}/messages/recall`, jsonInit('POST', req))
}

export function reactMessage(req: ReactionMessageRequest): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`${API_PREFIX}/messages/reaction`, jsonInit('POST', req))
}

export function clearMessages(req: ClearMessagesRequest): Promise<{ cleared: boolean }> {
  return requestJson<{ cleared: boolean }>(`${API_PREFIX}/messages/clear`, jsonInit('POST', req))
}

export function uploadMedia(file: File, kind?: UploadedMedia['kind']): Promise<UploadedMedia> {
  const formData = new FormData()
  formData.append('file', file)
  if (kind) formData.append('kind', kind)
  return requestJson<UploadedMedia>(`${API_PREFIX}/upload`, {
    method: 'POST',
    body: formData,
  })
}

export function mediaProxyUrl(
  url: string,
  opts?: { local?: string; transcode?: 'wav' },
): string {
  if (opts?.local) {
    const params = new URLSearchParams({ local: opts.local })
    if (opts.transcode) params.set('transcode', opts.transcode)
    return webui().authUrl(`${API_PREFIX}/media-proxy?${params}`)
  }
  if (!url) return ''
  if (url.startsWith('blob:') || url.startsWith('data:')) return url

  const proxyPrefix = `${API_PREFIX}/media-proxy`
  if (url.startsWith(proxyPrefix)) {
    const parsed = new URL(url, 'http://localhost')
    if (opts?.transcode && !parsed.searchParams.has('transcode')) {
      parsed.searchParams.set('transcode', opts.transcode)
    }
    return webui().authUrl(`${parsed.pathname}${parsed.search}`)
  }

  const params = new URLSearchParams({ url })
  if (opts?.transcode) params.set('transcode', opts.transcode)
  return webui().authUrl(`${proxyPrefix}?${params}`)
}

export function fetchNotifications(
  botSid: string,
  limit = 100,
  signal?: AbortSignal,
): Promise<NotificationsListResponse> {
  const params = new URLSearchParams({ botSid, limit: String(limit) })
  return requestJson<NotificationsListResponse>(`${API_PREFIX}/notifications?${params}`, { signal })
}

export function markNotificationsRead(req: NotificationsReadRequest): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`${API_PREFIX}/notifications/read`, jsonInit('POST', req))
}

export function clearNotifications(req: NotificationsClearRequest): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`${API_PREFIX}/notifications/clear`, jsonInit('POST', req))
}

export interface OfficialSSEHandlers {
  onEvent: (event: OfficialSSEEvent) => void
  onOpen?: () => void
  onReconnect?: () => void
  onDisconnect?: () => void
}

export interface OfficialSSEHandle {
  close: () => void
}

const NAMED_SSE_EVENTS: readonly OfficialSSEEvent['type'][] = [
  'connected',
  'bots-changed',
  'message',
  'message-recalled',
  'message-reaction',
  'conversation-updated',
  'conversation-removed',
  'notification',
  'passive-updated',
]

/** Opens an authenticated SSE stream with exponential backoff reconnect (1s -> 30s). */
export function openOfficialSSE(handlers: OfficialSSEHandlers): OfficialSSEHandle {
  let source: EventSource | null = null
  let reconnectAttempts = 0
  let hasConnectedOnce = false
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let closed = false

  const dispatchParsed = (eventName: string, raw: string) => {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string' && 'data' in parsed) {
        handlers.onEvent(parsed as unknown as OfficialSSEEvent)
        return
      }
      handlers.onEvent({ type: eventName, data: parsed } as OfficialSSEEvent)
    } catch {
      // ignore malformed SSE payloads
    }
  }

  const connect = () => {
    if (closed) return
    const url = webui().authUrl(`${API_PREFIX}/events`)
    source = new EventSource(url)

    source.onopen = () => {
      const isReconnect = hasConnectedOnce
      hasConnectedOnce = true
      reconnectAttempts = 0
      handlers.onOpen?.()
      if (isReconnect) handlers.onReconnect?.()
    }

    for (const eventName of NAMED_SSE_EVENTS) {
      source.addEventListener(eventName, (ev) => {
        const msgEvent = ev as MessageEvent<string>
        if (eventName === 'connected') {
          reconnectAttempts = 0
        }
        dispatchParsed(eventName, msgEvent.data)
      })
    }

    source.onerror = () => {
      if (closed) return
      source?.close()
      source = null
      handlers.onDisconnect?.()

      const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30_000)
      reconnectAttempts++
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null
        connect()
      }, delay)
    }
  }

  connect()

  return {
    close() {
      closed = true
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      if (source) {
        source.close()
        source = null
      }
    },
  }
}
