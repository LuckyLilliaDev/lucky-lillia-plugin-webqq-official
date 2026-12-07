import { describe, expect, it, vi } from 'vitest'
import {
  parseQQMarkdown,
  plainText,
  qqEmojiImageUrl,
  qqImage,
  safeWebUrl,
} from '../../src/client/utils/qqMarkdown'
import {
  commandUnavailable,
  executeQQCommand,
  messageInSession,
} from '../../src/client/utils/qqMarkdownActions'

describe('client/utils/qqMarkdown', () => {
  it('parses Official QQ Bot inline tags (mentions, commands, channels, emojis)', () => {
    const md = [
      'Hello <qqbot-at-user id="OPENID_123" /> and <qqbot-at-everyone />',
      'Click <qqbot-cmd-input text="/help" show="查看帮助" reference="true" />',
      'Run <qqbot-cmd-enter text="/ping" show="测试延迟" />',
      'See <#chan_01> <emoji:14>',
    ].join('\n')

    const nodes = parseQQMarkdown(md)
    const text = plainText(nodes)
    expect(text).toContain('@OPENID_123')
    expect(text).toContain('@全体成员')
    expect(text).toContain('查看帮助')
    expect(text).toContain('测试延迟')
    expect(text).toContain('#chan_01')
    expect(text).toContain('[表情 14]')

    expect(qqEmojiImageUrl('14')).toBe('/webqq-official-face/14.png')
  })

  it('keeps QQ tags literal inside inline code and fenced code blocks', () => {
    const nodes = parseQQMarkdown('`<qqbot-cmd-enter text="/hack" />`')
    const flat = JSON.stringify(nodes)
    expect(flat).not.toContain('"kind":"command"')
    expect(flat).toContain('/hack')
  })

  it('extracts QQ image dimensions and rejects unsafe link schemes', () => {
    const img = qqImage('Banner #640px #360px', 'https://example.com/banner.png')
    expect(img).toEqual({
      type: 'image',
      src: 'https://example.com/banner.png',
      alt: 'Banner',
      width: 640,
      height: 360,
    })

    expect(safeWebUrl('https://bot.q.qq.com/wiki')).toBe('https://bot.q.qq.com/wiki')
    expect(safeWebUrl('javascript:alert(1)')).toBeUndefined()
    expect(safeWebUrl('https://user:pass@example.com/a')).toBeUndefined()
  })

  it('validates and executes QQ markdown commands across official scopes', async () => {
    const msg = { msgId: 'm1', channelId: 'group_openid_1', scope: 'group' }
    const session = { channelId: 'group_openid_1', scope: 'group' }
    const otherSession = { channelId: 'private:user_1', scope: 'c2c' }

    expect(messageInSession(msg, session)).toBe(true)
    expect(messageInSession(msg, otherSession)).toBe(false)

    const inputCmd = { kind: 'command' as const, label: '帮助', text: '/help', action: 'input' as const, reference: true }
    const enterCmd = { kind: 'command' as const, label: '签到', text: '/sign', action: 'enter' as const }

    expect(commandUnavailable(inputCmd, msg, session)).toBeUndefined()
    expect(commandUnavailable(enterCmd, msg, session)).toBeUndefined()
    expect(commandUnavailable(enterCmd, msg, otherSession)).toBe('请在消息所属会话中使用')

    const insertText = vi.fn()
    const reply = vi.fn()
    const sendText = vi.fn(async () => true)

    await executeQQCommand(inputCmd, msg, { session, insertText, reply, sendText })
    expect(insertText).toHaveBeenCalledWith('/help')
    expect(reply).toHaveBeenCalledWith(msg)
    expect(sendText).not.toHaveBeenCalled()

    await executeQQCommand(enterCmd, msg, { session, insertText, reply, sendText })
    expect(sendText).toHaveBeenCalledWith('/sign')
  })
})
