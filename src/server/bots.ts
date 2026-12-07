import type { Bot, Context } from '@luckylillia-dev/plugin-sdk'
import type { OfficialBotInfo, OfficialGuildSummary } from '../shared/types.js'
import type { WebQQOfficialSettings } from '../settings.js'
import type { OfficialStore } from './db.js'
import type { PassiveTracker } from './passive.js'
import type { SSEHub } from './sse.js'
import type { RawPayloadCache } from './normalize.js'

export interface OfficialRuntime {
  ctx: Context
  store: OfficialStore
  passive: PassiveTracker
  sse: SSEHub
  rawCache: RawPayloadCache
  uploadDir: string
  getSettings(): WebQQOfficialSettings
  /** Tracks in-flight sends initiated by WebQQ官机版 so bot/before-send does not duplicate them. */
  beginOwnSend(botSid: string, channelId: string): () => void
  isOwnSend(botSid: string, channelId: string): boolean
  /** Cached guild summaries per botSid from recent sync-guilds calls. */
  guildsByBot: Map<string, OfficialGuildSummary[]>
}

export function listOfficialBots(ctx: Context): Bot[] {
  const bots = ctx.bots
  if (!bots) return []
  return [...bots].filter(bot => bot.platform === 'qq')
}

export function botToInfo(bot: Bot): OfficialBotInfo {
  const user = bot.user as { name?: string; avatar?: string } | undefined
  return {
    sid: bot.sid,
    appId: bot.selfId,
    name: user?.name || `QQ官方机器人 (${bot.selfId})`,
    avatar: user?.avatar || '',
    status: bot.status,
    features: [...(bot.features ?? [])],
  }
}

export function listOfficialBotInfos(ctx: Context): OfficialBotInfo[] {
  return listOfficialBots(ctx).map(botToInfo)
}

export function getOfficialBot(ctx: Context, botSid: string): Bot | undefined {
  if (!botSid) return undefined
  const direct = ctx.bots.get(botSid)
  if (direct && direct.platform === 'qq') return direct
  return listOfficialBots(ctx).find(b => b.sid === botSid || b.selfId === botSid)
}

export function createOwnSendTracker(): {
  beginOwnSend(botSid: string, channelId: string): () => void
  isOwnSend(botSid: string, channelId: string): boolean
} {
  const counts = new Map<string, number>()
  const keyOf = (botSid: string, channelId: string) => `${botSid}::${channelId}`
  return {
    beginOwnSend(botSid, channelId) {
      const key = keyOf(botSid, channelId)
      counts.set(key, (counts.get(key) ?? 0) + 1)
      let released = false
      return () => {
        if (released) return
        released = true
        const next = (counts.get(key) ?? 1) - 1
        if (next <= 0) counts.delete(key)
        else counts.set(key, next)
      }
    },
    isOwnSend(botSid, channelId) {
      return (counts.get(keyOf(botSid, channelId)) ?? 0) > 0
    },
  }
}
