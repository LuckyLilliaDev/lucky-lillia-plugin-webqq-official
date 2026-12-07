import { describe, expect, it } from 'vitest'
import { PassiveTracker } from '../../src/server/passive.js'
import type { OfficialMessage } from '../../src/shared/types.js'

describe('PassiveTracker', () => {
  it('tracks group 5-minute / 5-reply passive window and falls back when exhausted', () => {
    let now = 1_000_000
    const tracker = new PassiveTracker(() => now)

    tracker.recordInbound('qq:100', 'grp1', 'group', {
      msgId: 'm1',
      receivedAt: now,
      preview: 'hello 1',
      senderName: 'Alice',
    })
    now += 10_000
    tracker.recordInbound('qq:100', 'grp1', 'group', {
      msgId: 'm2',
      receivedAt: now,
      preview: 'hello 2',
      senderName: 'Bob',
    })

    let state = tracker.getState('qq:100', 'grp1', 'group')
    expect(state.available).toBe(true)
    expect(state.mode).toBe('passive')
    expect(state.lastMsgId).toBe('m2')
    expect(state.maxCount).toBe(5)
    expect(state.remainingCount).toBe(5)
    expect(state.recentTargets.map(t => t.msgId)).toEqual(['m2', 'm1'])

    // Consume all 5 replies on m2 -> falls back to m1
    for (let i = 0; i < 5; i++) {
      state = tracker.recordReply('qq:100', 'grp1', 'group', 'm2')
    }
    expect(state.available).toBe(true)
    expect(state.lastMsgId).toBe('m1')
    expect(state.remainingCount).toBe(5)

    // Advance past 5 minutes -> expires both -> proactive mode
    now += 5 * 60_000
    state = tracker.getState('qq:100', 'grp1', 'group')
    expect(state.available).toBe(false)
    expect(state.mode).toBe('proactive')
    expect(state.remainingCount).toBe(0)
    expect(state.recentTargets).toHaveLength(0)
  })

  it('tracks C2C 60-minute / 4-reply window accurately', () => {
    let now = 2_000_000
    const tracker = new PassiveTracker(() => now)

    tracker.recordInbound('qq:100', 'private:u1', 'c2c', {
      msgId: 'c1',
      receivedAt: now,
      preview: 'hi',
      senderName: 'User1',
    })

    now += 55 * 60_000 // still valid within 60m
    expect(tracker.getState('qq:100', 'private:u1', 'c2c').available).toBe(true)

    for (let i = 0; i < 4; i++) {
      tracker.recordReply('qq:100', 'private:u1', 'c2c', 'c1')
    }
    const exhausted = tracker.getState('qq:100', 'private:u1', 'c2c')
    expect(exhausted.available).toBe(false)
    expect(exhausted.mode).toBe('proactive')
  })

  it('tracks guild channels with unlimited replies inside 5-minute window', () => {
    let now = 3_000_000
    const tracker = new PassiveTracker(() => now)

    tracker.recordInbound('qq:100', 'qqguild:ch1', 'guild_channel', {
      msgId: 'qqguild:gm1',
      receivedAt: now,
      preview: 'guild ping',
      senderName: 'Member',
    })

    for (let i = 0; i < 12; i++) {
      tracker.recordReply('qq:100', 'qqguild:ch1', 'guild_channel', 'qqguild:gm1')
    }
    const state = tracker.getState('qq:100', 'qqguild:ch1', 'guild_channel')
    expect(state.available).toBe(true)
    expect(state.maxCount).toBeNull()
    expect(state.remainingCount).toBeNull()
    expect(state.usedCount).toBe(12)
  })

  it('seeds from persisted inbound messages ignoring self, recalled, and expired messages', () => {
    const now = 5_000_000
    const tracker = new PassiveTracker(() => now)
    const mk = (overrides: Partial<OfficialMessage>): OfficialMessage => ({
      id: 'id',
      msgId: 'm',
      botSid: 'qq:100',
      channelId: 'grp1',
      scope: 'group',
      senderId: 'u1',
      senderName: 'U1',
      senderAvatar: '',
      isSelf: false,
      timestamp: now - 30_000,
      content: 'ok',
      elements: [],
      recalled: false,
      ...overrides,
    })

    const state = tracker.seedFromMessages('qq:100', 'grp1', 'group', [
      mk({ msgId: 'old', timestamp: now - 10 * 60_000 }),
      mk({ msgId: 'self-msg', isSelf: true }),
      mk({ msgId: 'recalled-msg', recalled: true }),
      mk({ msgId: 'valid-msg', content: 'still fresh' }),
    ])
    expect(state.available).toBe(true)
    expect(state.lastMsgId).toBe('valid-msg')
    expect(state.recentTargets).toHaveLength(1)
  })
})
