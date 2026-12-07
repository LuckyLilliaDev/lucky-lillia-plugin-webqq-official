import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { h } from '@luckylillia-dev/plugin-sdk'
import {
  buildOutgoingElements,
  elementsPreview,
  normalizeIncomingElements,
  RawPayloadCache,
} from '../../src/server/normalize.js'

describe('RawPayloadCache & normalizeIncomingElements', () => {
  it('correlates raw Tencent attachment fields (voice_wav_url, asr_refer_text, size, filename)', () => {
    let now = 10_000
    const cache = new RawPayloadCache(() => now)
    cache.set('qq:100', 'gm-1', {
      id: 'gm-1',
      attachments: [
        {
          url: '//multimedia.nt.qq.com.cn/voice.silk',
          voice_wav_url: 'https://multimedia.nt.qq.com.cn/voice.wav',
          asr_refer_text: '你好世界',
          content_type: 'voice',
          filename: 'record.silk',
          size: 4096,
        },
        {
          url: 'https://multimedia.nt.qq.com.cn/pic.png',
          content_type: 'image/png',
          width: 800,
          height: 600,
          filename: 'pic.png',
          size: 12345,
        },
      ],
    })

    // Works with qqguild: prefix stripped as well
    const raw = cache.take('qq:100', 'qqguild:gm-1')
    expect(raw).toBeDefined()
    expect(cache.take('qq:100', 'qqguild:gm-1')).toBeUndefined()

    const elements = normalizeIncomingElements(
      [
        h('quote', { id: 'q-1' }, [h.text('原消息')]),
        h.at('u123', { name: 'Alice' }),
        h.text(' 看看这个 '),
        h('audio', { src: 'https://multimedia.nt.qq.com.cn/voice.wav' }),
        h('img', { src: 'https://multimedia.nt.qq.com.cn/pic.png' }),
      ],
      raw,
    )

    expect(elements).toMatchObject([
      { type: 'quote', msgId: 'q-1', content: '原消息' },
      { type: 'at', userId: 'u123', name: 'Alice' },
      { type: 'text', text: ' 看看这个 ' },
      {
        type: 'audio',
        url: 'https://multimedia.nt.qq.com.cn/voice.silk',
        wavUrl: 'https://multimedia.nt.qq.com.cn/voice.wav',
        asrText: '你好世界',
        filename: 'record.silk',
        size: 4096,
      },
      {
        type: 'image',
        url: 'https://multimedia.nt.qq.com.cn/pic.png',
        width: 800,
        height: 600,
        filename: 'pic.png',
        size: 12345,
      },
    ])
    expect(elementsPreview(elements)).toContain('你好世界')
    expect(elementsPreview(elements)).toContain('[图片]')

    now += 120_000
    cache.set('qq:100', 'gm-2', { id: 'gm-2' })
    now += 61_000
    expect(cache.take('qq:100', 'gm-2')).toBeUndefined()
  })

  it('normalizes markdown, keyboard buttons, ark, card, face, and sharp elements', () => {
    const elements = normalizeIncomingElements([
      h('markdown', { content: '# 标题\n**粗体**' }),
      h('button-group', {}, [
        h('button', { type: 'link', href: 'https://qq.com' }, '打开'),
        h('button', { type: 'action', id: 'btn-1', data: 'do-it' }, '执行'),
      ]),
      h('card', { title: '新闻', url: 'https://example.com', desc: '摘要' }),
      h('face', { id: '13', name: '呲牙' }),
      h('sharp', { id: 'qqguild:ch9' }),
    ])

    expect(elements.map(e => e.type)).toEqual(['markdown', 'keyboard', 'card', 'face', 'sharp'])
    const kb = elements[1]
    expect(kb.type === 'keyboard' && kb.rows[0].buttons[0]).toMatchObject({ label: '打开', actionType: 0, data: 'https://qq.com' })
    expect(kb.type === 'keyboard' && kb.rows[0].buttons[1]).toMatchObject({ label: '执行', actionType: 1, id: 'btn-1' })
    // parseButtonElement must not fabricate enter: true when actionObj.enter is absent
    expect(kb.type === 'keyboard' && kb.rows[0].buttons[1].enter).toBeUndefined()

    // camelCase attrs produced by @satorijs/element (render_data -> renderData, custom_template_id -> customTemplateId)
    const camelElements = normalizeIncomingElements([
      h('qq:markdown', { custom_template_id: 'tpl_999' }),
      h('button-group', {}, [
        h('button', {
          render_data: { label: '立即确认', visited_label: '已确认', style: 4 },
          action: { type: 1, data: 'ok_cb', unsupport_tips: '请升级 QQ' },
        }),
      ]),
    ])
    expect(camelElements[0]).toMatchObject({ type: 'markdown', templateId: 'tpl_999' })
    expect(camelElements[1]).toMatchObject({
      type: 'keyboard',
      rows: [{
        buttons: [{
          label: '立即确认',
          visitedLabel: '已确认',
          style: 4,
          actionType: 1,
          data: 'ok_cb',
          unsupportTips: '请升级 QQ',
        }],
      }],
    })
  })
})

describe('buildOutgoingElements', () => {
  const uploadDir = path.resolve('/tmp/webqq-official-uploads')

  it('builds normal segments with quote, passive pin, mention, and uploaded image', () => {
    const built = buildOutgoingElements(
      {
        botSid: 'qq:100',
        channelId: 'grp1',
        mode: 'normal',
        quoteMsgId: 'm-ref',
        passiveMsgId: 'm-in',
        segments: [
          { type: 'at', userId: 'u1', name: 'Tom' },
          { type: 'text', text: ' 你好' },
          { type: 'image', filePath: '1234-test.png', filename: 'photo.png' },
        ],
      },
      'group',
      { uploadDir },
    )

    expect(built.elements.map(e => e.type)).toEqual(['quote', 'passive', 'at', 'text', 'img'])
    expect(built.elements[1].attrs).toEqual({ messageId: 'm-in' })
    expect(built.elements[4].attrs.src).toBe(path.join(uploadDir, '1234-test.png'))
    expect(built.previewElements[3]).toMatchObject({
      type: 'image',
      localFile: '1234-test.png',
      url: '/api/webqq-official/media-proxy?local=1234-test.png',
    })
  })

  it('builds markdown + buttons and directProactiveBody for forceProactive', () => {
    const built = buildOutgoingElements(
      {
        botSid: 'qq:100',
        channelId: 'private:u1',
        mode: 'markdown',
        markdown: '**Hello**',
        buttons: [{ buttons: [{ label: 'Ping', actionType: 2, data: '/ping', style: 1 }] }],
        forceProactive: true,
      },
      'c2c',
      { uploadDir },
    )

    expect(built.elements.map(e => e.type)).toEqual(['markdown', 'button-group'])
    expect(built.directProactiveBody).toMatchObject({
      msg_type: 2,
      markdown: { content: '**Hello**' },
      keyboard: { content: { rows: [{ buttons: [{ render_data: { label: 'Ping' } }] }] } },
    })

    // Outgoing keyboard buttons (actionType 2 & 1, even if enter: true is passed) must NEVER emit enter: true
    const noEnterBuilt = buildOutgoingElements(
      {
        botSid: 'qq:100',
        channelId: 'grp1',
        mode: 'markdown',
        markdown: 'Buttons',
        buttons: [{
          buttons: [
            { label: 'Cmd', actionType: 2, data: '/help', enter: true, style: 1 },
            { label: 'Cb', actionType: 1, data: 'cb_1', enter: true, style: 1 },
            { label: 'Link', actionType: 0, data: 'https://qq.com', enter: true, style: 0 },
          ],
        }],
      },
      'group',
      { uploadDir },
    )
    const btnGroup = noEnterBuilt.elements.find(e => e.type === 'button-group')!
    expect(btnGroup.children[0].attrs.action.enter).toBe(false)
    expect(btnGroup.children[1].attrs.action.enter).toBe(false)
    expect(btnGroup.children[2].attrs.action.enter).toBeUndefined()
    const directRows = (noEnterBuilt.directProactiveBody as { keyboard: { content: { rows: Array<{ buttons: Array<{ action: Record<string, unknown> }> }> } } }).keyboard.content.rows
    for (const btn of directRows[0].buttons) {
      expect(btn.action.enter).not.toBe(true)
      expect('enter' in btn.action).toBe(false)
    }
    const previewKb = noEnterBuilt.previewElements.find(e => e.type === 'keyboard')
    expect(previewKb?.type === 'keyboard' && previewKb.rows[0].buttons.every(b => b.enter === undefined)).toBe(true)

    // Guild markdown + buttons includes bot_appid
    const guildBuilt = buildOutgoingElements(
      {
        botSid: 'qq:100',
        channelId: 'qqguild:CH1',
        mode: 'markdown',
        markdown: 'Guild MD',
        buttons: [{ buttons: [{ label: 'Go', actionType: 0, data: 'https://qq.com' }] }],
        forceProactive: true,
      },
      'guild_channel',
      { uploadDir, botAppId: '100' },
    )
    expect(guildBuilt.directProactiveBody).toMatchObject({
      msg_type: 2,
      bot_appid: '100',
    })

    // Group @user builds markdown directProactiveBody; @all builds text directProactiveBody
    const grpAtUser = buildOutgoingElements(
      {
        botSid: 'qq:100',
        channelId: 'grp1',
        mode: 'normal',
        segments: [{ type: 'at', userId: 'OPENID_1', name: 'Tom' }, { type: 'text', text: ' 你好' }],
      },
      'group',
      { uploadDir },
    )
    expect(grpAtUser.directProactiveBody).toEqual({
      msg_type: 2,
      markdown: { content: '<qqbot-at-user id="OPENID_1" /> 你好' },
    })

    const grpAtAll = buildOutgoingElements(
      {
        botSid: 'qq:100',
        channelId: 'grp1',
        mode: 'normal',
        segments: [{ type: 'at', all: true }, { type: 'text', text: ' 通知' }],
      },
      'group',
      { uploadDir },
    )
    expect(grpAtAll.directProactiveBody).toEqual({
      msg_type: 0,
      content: '<qqbot-at-everyone /> 通知',
    })

    // Stale passiveMsgId is NOT emitted when passiveTarget is explicitly undefined; hydrated target IS emitted
    const noPassive = buildOutgoingElements(
      { botSid: 'qq:100', channelId: 'grp1', mode: 'normal', text: 'hi', passiveMsgId: 'EXPIRED_1' },
      'group',
      { uploadDir, passiveTarget: undefined },
    )
    expect(noPassive.elements.some(e => e.type === 'passive')).toBe(false)

    const hydratedPassive = buildOutgoingElements(
      { botSid: 'qq:100', channelId: 'grp1', mode: 'normal', text: 'hi' },
      'group',
      {
        uploadDir,
        passiveTarget: {
          msgId: 'HYDRATED_1',
          receivedAt: 1000,
          expiresAt: 301_000,
          usedCount: 0,
          maxCount: 5,
          preview: 'p',
          senderName: 'u',
        },
      },
    )
    expect(hydratedPassive.elements.find(e => e.type === 'passive')?.attrs).toEqual({ messageId: 'HYDRATED_1' })
  })

  it('validates Ark JSON and blocks path traversal / non-image guild media', () => {
    expect(() =>
      buildOutgoingElements(
        { botSid: 'qq:100', channelId: 'grp1', mode: 'ark', arkJson: '{"bad":1}' },
        'group',
        { uploadDir },
      ),
    ).toThrow(/template_id/)

    expect(() =>
      buildOutgoingElements(
        {
          botSid: 'qq:100',
          channelId: 'grp1',
          mode: 'normal',
          segments: [{ type: 'image', filePath: '../../etc/passwd' }],
        },
        'group',
        { uploadDir },
      ),
    ).toThrow(/超出上传目录/)

    expect(() =>
      buildOutgoingElements(
        {
          botSid: 'qq:100',
          channelId: 'qqguild:ch1',
          mode: 'normal',
          segments: [{ type: 'file', filePath: 'a.pdf' }],
        },
        'guild_channel',
        { uploadDir },
      ),
    ).toThrow(/仅支持发送图片/)
  })
})
