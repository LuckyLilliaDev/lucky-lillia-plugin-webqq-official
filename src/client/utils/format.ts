function normalizeMs(timestamp: number): number {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 0
  return timestamp < 1e12 ? timestamp * 1000 : timestamp
}

/** Formats a message bubble timestamp (today HH:mm, yesterday 昨天 HH:mm, otherwise MM/DD HH:mm). */
export function formatMsgTime(timestamp: number): string {
  const ms = normalizeMs(timestamp)
  if (!ms) return ''
  const date = new Date(ms)
  const now = new Date()

  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  }

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) {
    return `昨天 ${date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`
  }

  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  }

  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

/** Formats a compact conversation list timestamp. */
export function formatChatTime(timestamp: number): string {
  const ms = normalizeMs(timestamp)
  if (!ms) return ''
  const date = new Date(ms)
  const now = new Date()

  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  }

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) {
    return '昨天'
  }

  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
  }

  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

/** Formats remaining passive-reply duration in milliseconds. */
export function formatCountdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '已过期'
  const totalSeconds = Math.ceil(ms / 1000)
  if (totalSeconds < 60) return `${totalSeconds}秒`
  const totalMinutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (totalMinutes < 60) {
    return `${totalMinutes}分${seconds.toString().padStart(2, '0')}秒`
  }
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes > 0 ? `${hours}小时${minutes}分` : `${hours}小时`
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '大小未知'
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let n = bytes
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n.toFixed(n >= 100 || i === 0 ? 0 : n >= 10 ? 1 : 2)} ${units[i]}`
}

/** Abbreviates long OpenIDs for compact display while preserving both ends. */
export function shortId(id: string, head = 6, tail = 4): string {
  if (!id) return ''
  if (id.length <= head + tail + 3) return id
  return `${id.slice(0, head)}...${id.slice(-tail)}`
}

export function scopeLabel(scope: string): string {
  switch (scope) {
    case 'group':
      return '群聊'
    case 'c2c':
      return '私聊'
    case 'guild_channel':
      return '频道'
    case 'guild_dm':
      return '频道私信'
    default:
      return scope || '会话'
  }
}

export function recvSettingLabel(setting?: string | null): string {
  switch (setting) {
    case 'all':
      return '全部消息'
    case 'only_mention':
      return '仅@机器人'
    case 'mention_and_context':
      return '@与上下文'
    default:
      return '未知'
  }
}
