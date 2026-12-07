import { describe, expect, it } from 'vitest'
import { parseArkCard } from '../../src/client/utils/arkCard'

describe('client/utils/arkCard', () => {
  it('parses Official QQ Bot Ark template 23 (link list)', () => {
    const raw = JSON.stringify({
      template_id: 23,
      kv: [
        { key: '#DESC#', value: '每日推送' },
        { key: '#PROMPT#', value: '查看今日摘要' },
        {
          key: '#LIST#',
          obj: [
            { obj_kv: [{ key: 'desc', value: '开源项目更新' }, { key: 'link', value: 'https://github.com/LuckyLilliaDev' }] },
            { obj_kv: [{ key: 'desc', value: '纯文本条目' }] },
          ],
        },
      ],
    })

    const card = parseArkCard(raw)
    expect(card).toMatchObject({
      kind: 'template',
      label: 'Ark 23 列表卡片',
      title: '每日推送',
      description: '查看今日摘要',
      lines: ['纯文本条目'],
      links: [{ label: '开源项目更新', url: 'https://github.com/LuckyLilliaDev' }],
    })
  })

  it('parses Official QQ Bot Ark template 24 and 37', () => {
    const t24 = parseArkCard(JSON.stringify({
      template_id: 24,
      kv: [
        { key: '#TITLE#', value: '版本发布' },
        { key: '#SUBTITLE#', value: 'v1.0.0' },
        { key: '#METADESC#', value: '支持 WebQQ 官机版' },
        { key: '#IMG#', value: 'https://example.com/thumb.png' },
        { key: '#LINK#', value: 'https://example.com/release' },
      ],
    }))
    expect(t24).toMatchObject({
      kind: 'template',
      label: 'Ark 24 图文卡片',
      title: '版本发布',
      cover: 'https://example.com/thumb.png',
      url: 'https://example.com/release',
    })

    const t37 = parseArkCard(JSON.stringify({
      template_id: 37,
      kv: [
        { key: '#METATITLE#', value: '系统公告' },
        { key: '#METASUBTITLE#', value: '维护通知' },
        { key: '#METACOVER#', value: 'https://example.com/cover.jpg' },
        { key: '#METAURL#', value: 'https://example.com/notice' },
      ],
    }))
    expect(t37).toMatchObject({
      kind: 'template',
      label: 'Ark 37 大图卡片',
      title: '系统公告',
      description: '维护通知',
      cover: 'https://example.com/cover.jpg',
      url: 'https://example.com/notice',
    })
  })

  it('parses standard QQ Ark JSON cards and rejects invalid input', () => {
    const miniapp = parseArkCard(JSON.stringify({
      app: 'com.tencent.miniapp_01',
      prompt: '[QQ小程序] 测试卡片',
      meta: {
        detail_1: {
          title: '哔哩哔哩',
          desc: '精彩视频',
          preview: 'i0.hdslb.com/bfs/test.jpg',
          qqdocurl: 'https://www.bilibili.com/video/BV1xx411c7mD',
        },
      },
    }))
    expect(miniapp).toMatchObject({
      kind: 'miniapp',
      label: '小程序',
      title: '哔哩哔哩',
      description: '精彩视频',
      cover: 'https://i0.hdslb.com/bfs/test.jpg',
      url: 'https://www.bilibili.com/video/BV1xx411c7mD',
    })

    expect(parseArkCard('not-json')).toBeNull()
    expect(parseArkCard('')).toBeNull()
  })
})
