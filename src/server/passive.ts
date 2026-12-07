import {
  conversationKey,
  type OfficialMessage,
  type OfficialScope,
  type PassiveTargetItem,
  type PassiveWindowState,
} from '../shared/types.js'

const WINDOW_MS: Record<OfficialScope, number> = {
  group: 5 * 60_000,
  c2c: 60 * 60_000,
  guild_channel: 5 * 60_000,
  guild_dm: 5 * 60_000,
}

const MAX_REPLIES: Record<OfficialScope, number | null> = {
  group: 5,
  c2c: 4,
  guild_channel: null,
  guild_dm: null,
}

/** Safety margin matching builtin:qq-official/passive.ts so requests reach Tencent before expiry. */
const EXPIRY_MARGIN_MS = 5_000
const MAX_RECENT_TARGETS = 10

export interface RecordInboundTarget {
  msgId?: string
  eventId?: string
  receivedAt: number
  preview: string
  senderName: string
}

export class PassiveTracker {
  private readonly channels = new Map<string, PassiveTargetItem[]>()

  constructor(private readonly now: () => number = Date.now) {}

  static windowMs(scope: OfficialScope): number {
    return WINDOW_MS[scope]
  }

  static maxReplies(scope: OfficialScope): number | null {
    return MAX_REPLIES[scope]
  }

  recordInbound(botSid: string, channelId: string, scope: OfficialScope, target: RecordInboundTarget): PassiveWindowState {
    const key = conversationKey(botSid, channelId)
    const id = target.msgId || target.eventId
    if (!id) return this.getState(botSid, channelId, scope)

    const now = this.now()
    const windowMs = WINDOW_MS[scope]
    const maxCount = MAX_REPLIES[scope]
    const receivedAt = Number.isFinite(target.receivedAt) && target.receivedAt > 0 ? target.receivedAt : now
    const expiresAt = receivedAt + windowMs

    const list = this.prune(this.channels.get(key) ?? [], now)
    const existingIdx = list.findIndex(item => item.msgId === id || (target.eventId && item.eventId === target.eventId))
    if (existingIdx >= 0) {
      const existing = list[existingIdx]
      list[existingIdx] = {
        ...existing,
        preview: target.preview || existing.preview,
        senderName: target.senderName || existing.senderName,
      }
    } else if (expiresAt > now) {
      list.push({
        msgId: target.msgId || target.eventId || id,
        eventId: target.msgId ? undefined : target.eventId,
        receivedAt,
        expiresAt,
        usedCount: 0,
        maxCount,
        preview: target.preview.slice(0, 80),
        senderName: target.senderName,
      })
    }

    list.sort((a, b) => a.receivedAt - b.receivedAt)
    while (list.length > MAX_RECENT_TARGETS) list.shift()
    if (list.length > 0) this.channels.set(key, list)
    else this.channels.delete(key)

    return this.buildState(list, scope, now)
  }

  seedFromMessages(botSid: string, channelId: string, scope: OfficialScope, messages: OfficialMessage[]): PassiveWindowState {
    const now = this.now()
    const windowMs = WINDOW_MS[scope]
    for (const msg of messages) {
      if (msg.isSelf || msg.recalled || !msg.msgId) continue
      if (msg.timestamp + windowMs <= now) continue
      this.recordInbound(botSid, channelId, scope, {
        msgId: msg.msgId,
        receivedAt: msg.timestamp,
        preview: msg.content,
        senderName: msg.senderName,
      })
    }
    return this.getState(botSid, channelId, scope)
  }

  pickTarget(
    botSid: string,
    channelId: string,
    scope: OfficialScope,
    preferredMsgId?: string,
  ): PassiveTargetItem | undefined {
    const key = conversationKey(botSid, channelId)
    const now = this.now()
    const list = this.prune(this.channels.get(key) ?? [], now)
    if (list.length > 0) this.channels.set(key, list)
    else this.channels.delete(key)

    const isUsable = (item: PassiveTargetItem) =>
      now < item.expiresAt - EXPIRY_MARGIN_MS && (item.maxCount === null || item.usedCount < item.maxCount)

    if (preferredMsgId) {
      const wanted = list.find(item => item.msgId === preferredMsgId || item.eventId === preferredMsgId)
      if (wanted && isUsable(wanted)) return { ...wanted }
    }
    for (let i = list.length - 1; i >= 0; i--) {
      if (isUsable(list[i])) return { ...list[i] }
    }
    return undefined
  }

  recordReply(
    botSid: string,
    channelId: string,
    scope: OfficialScope,
    targetId?: string,
  ): PassiveWindowState {
    const key = conversationKey(botSid, channelId)
    const now = this.now()
    const list = this.prune(this.channels.get(key) ?? [], now)
    if (list.length > 0) {
      let target: PassiveTargetItem | undefined
      if (targetId) {
        target = list.find(item => item.msgId === targetId || item.eventId === targetId)
      }
      if (!target) {
        for (let i = list.length - 1; i >= 0; i--) {
          const item = list[i]
          if (now < item.expiresAt - EXPIRY_MARGIN_MS && (item.maxCount === null || item.usedCount < item.maxCount)) {
            target = item
            break
          }
        }
      }
      if (target) target.usedCount += 1
      this.channels.set(key, list)
    } else {
      this.channels.delete(key)
    }
    return this.buildState(list, scope, now)
  }

  getState(botSid: string, channelId: string, scope: OfficialScope): PassiveWindowState {
    const key = conversationKey(botSid, channelId)
    const now = this.now()
    const list = this.prune(this.channels.get(key) ?? [], now)
    if (list.length > 0) this.channels.set(key, list)
    else this.channels.delete(key)
    return this.buildState(list, scope, now)
  }

  clear(botSid: string, channelId: string): void {
    this.channels.delete(conversationKey(botSid, channelId))
  }

  clearBot(botSid: string): void {
    const prefix = `${botSid}::`
    for (const key of this.channels.keys()) {
      if (key.startsWith(prefix)) this.channels.delete(key)
    }
  }

  private prune(list: PassiveTargetItem[], now: number): PassiveTargetItem[] {
    return list.filter(item => item.expiresAt > now)
  }

  private buildState(list: PassiveTargetItem[], scope: OfficialScope, now: number): PassiveWindowState {
    const maxCount = MAX_REPLIES[scope]
    let active: PassiveTargetItem | undefined
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i]
      if (now < item.expiresAt - EXPIRY_MARGIN_MS && (item.maxCount === null || item.usedCount < item.maxCount)) {
        active = item
        break
      }
    }
    // Newest first for UI selector
    const recentTargets = list
      .filter(item => now < item.expiresAt - EXPIRY_MARGIN_MS)
      .slice()
      .reverse()
      .map(item => ({ ...item }))

    if (!active) {
      return {
        available: false,
        mode: 'proactive',
        usedCount: 0,
        maxCount,
        remainingCount: maxCount === null ? null : 0,
        recentTargets,
      }
    }

    const remainingCount = active.maxCount === null ? null : Math.max(0, active.maxCount - active.usedCount)
    return {
      available: true,
      mode: 'passive',
      lastMsgId: active.eventId ? undefined : active.msgId,
      lastEventId: active.eventId,
      receivedAt: active.receivedAt,
      expiresAt: active.expiresAt,
      usedCount: active.usedCount,
      maxCount: active.maxCount,
      remainingCount,
      recentTargets,
    }
  }
}
