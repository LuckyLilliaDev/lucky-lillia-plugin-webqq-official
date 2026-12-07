import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import {
  formatChatTime,
  formatCountdown,
  formatFileSize,
  formatMsgTime,
  recvSettingLabel,
  scopeLabel,
  shortId,
} from '../../src/client/utils/format'

describe('client/utils/format', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 5, 15, 14, 30, 0))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('formats message and chat timestamps for today, yesterday, and older dates', () => {
    const today = new Date(2026, 5, 15, 9, 5, 0).getTime()
    const yesterday = new Date(2026, 5, 14, 21, 15, 0).getTime()
    const earlier = new Date(2026, 2, 3, 8, 0, 0).getTime()
    const lastYear = new Date(2025, 11, 25, 18, 45, 0).getTime()

    expect(formatMsgTime(today)).toBe('09:05')
    expect(formatMsgTime(Math.floor(today / 1000))).toBe('09:05')
    expect(formatMsgTime(yesterday)).toBe('昨天 21:15')
    expect(formatMsgTime(earlier)).toContain('03/03')
    expect(formatMsgTime(lastYear)).toContain('2025')
    expect(formatMsgTime(0)).toBe('')

    expect(formatChatTime(today)).toBe('09:05')
    expect(formatChatTime(yesterday)).toBe('昨天')
    expect(formatChatTime(earlier)).toBe('03/03')
    expect(formatChatTime(lastYear)).toContain('2025')
    expect(formatChatTime(-1)).toBe('')
  })

  it('formats countdowns accurately across seconds, minutes, and hours', () => {
    expect(formatCountdown(0)).toBe('已过期')
    expect(formatCountdown(-5000)).toBe('已过期')
    expect(formatCountdown(4500)).toBe('5秒')
    expect(formatCountdown(59_000)).toBe('59秒')
    expect(formatCountdown(65_000)).toBe('1分05秒')
    expect(formatCountdown(299_000)).toBe('4分59秒')
    expect(formatCountdown(3_600_000)).toBe('1小时')
    expect(formatCountdown(3_720_000)).toBe('1小时2分')
  })

  it('formats file sizes cleanly', () => {
    expect(formatFileSize(-1)).toBe('大小未知')
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(1536)).toBe('1.50 KB')
    expect(formatFileSize(12.5 * 1024 * 1024)).toBe('12.5 MB')
    expect(formatFileSize(150 * 1024 * 1024)).toBe('150 MB')
  })

  it('abbreviates long openids while preserving short ids', () => {
    expect(shortId('')).toBe('')
    expect(shortId('1234567890')).toBe('1234567890')
    expect(shortId('8F4A2C9E7D1B6A0F3E2C4D5B6A7F8E9D')).toBe('8F4A2C...8E9D')
    expect(shortId('ABCDEFGHIJKLMNOP', 4, 4)).toBe('ABCD...MNOP')
  })

  it('maps scopes and receive settings to Chinese labels', () => {
    expect(scopeLabel('group')).toBe('群聊')
    expect(scopeLabel('c2c')).toBe('私聊')
    expect(scopeLabel('guild_channel')).toBe('频道')
    expect(scopeLabel('guild_dm')).toBe('频道私信')
    expect(scopeLabel('custom')).toBe('custom')

    expect(recvSettingLabel('all')).toBe('全部消息')
    expect(recvSettingLabel('only_mention')).toBe('仅@机器人')
    expect(recvSettingLabel('mention_and_context')).toBe('@与上下文')
    expect(recvSettingLabel(undefined)).toBe('未知')
  })
})
