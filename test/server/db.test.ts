import { describe, expect, it } from 'vitest'
import { OfficialStore } from '../../src/server/db.js'
import { MemoryDatabase } from './mockDb.js'

describe('OfficialStore', () => {
  it('orders conversations by pinned desc then lastMsgTime desc and cascades delete', async () => {
    const db = new MemoryDatabase()
    const store = new OfficialStore(db)

    await store.upsertConversation({
      key: 'qq:1::g1',
      botSid: 'qq:1',
      channelId: 'g1',
      scope: 'group',
      peerId: 'g1',
      name: 'Group 1',
      remark: '',
      avatar: '',
      pinned: false,
      unreadCount: 2,
      lastMsgTime: 200,
      lastMsgPreview: 'newest unpinned',
      source: 'event',
    })
    await store.upsertConversation({
      key: 'qq:1::g2',
      botSid: 'qq:1',
      channelId: 'g2',
      scope: 'group',
      peerId: 'g2',
      name: 'Group 2',
      remark: '',
      avatar: '',
      pinned: true,
      unreadCount: 0,
      lastMsgTime: 100,
      lastMsgPreview: 'older pinned',
      source: 'event',
    })

    const list = await store.listConversations('qq:1')
    expect(list.map(c => c.channelId)).toEqual(['g2', 'g1'])

    await store.saveMessage({
      id: 'qq:1::g1::m1',
      msgId: 'm1',
      botSid: 'qq:1',
      channelId: 'g1',
      scope: 'group',
      senderId: 'u1',
      senderName: 'Alice',
      senderAvatar: '',
      isSelf: false,
      timestamp: 200,
      content: 'hi',
      elements: [{ type: 'text', text: 'hi' }],
      recalled: false,
    })

    expect(await store.deleteConversation('qq:1', 'g1')).toBe(true)
    expect((await store.listMessages('qq:1', 'g1')).messages).toHaveLength(0)
  })

  it('prunes old messages beyond maxHistoryPerChat and paginates with beforeTs', async () => {
    const db = new MemoryDatabase()
    const store = new OfficialStore(db)

    for (let i = 1; i <= 7; i++) {
      await store.saveMessage({
        id: `qq:1::g1::m${i}`,
        msgId: `m${i}`,
        botSid: 'qq:1',
        channelId: 'g1',
        scope: 'group',
        senderId: 'u1',
        senderName: 'Alice',
        senderAvatar: '',
        isSelf: false,
        timestamp: i * 1000,
        content: `msg ${i}`,
        elements: [{ type: 'text', text: `msg ${i}` }],
        recalled: false,
      }, 5)
    }

    const page1 = await store.listMessages('qq:1', 'g1', { limit: 3 })
    expect(page1.hasMore).toBe(true)
    expect(page1.messages.map(m => m.msgId)).toEqual(['m5', 'm6', 'm7'])

    const page2 = await store.listMessages('qq:1', 'g1', { beforeTs: page1.messages[0].timestamp, limit: 3 })
    expect(page2.hasMore).toBe(false)
    expect(page2.messages.map(m => m.msgId)).toEqual(['m3', 'm4'])
  })

  it('persists notifications, unread counts, and aliases cleanly', async () => {
    const db = new MemoryDatabase()
    const store = new OfficialStore(db)

    await store.saveNotification({
      id: 'n1',
      botSid: 'qq:1',
      eventType: 'friend-added',
      title: '新增好友',
      description: 'u1 added bot',
      timestamp: 1000,
      read: false,
    })
    await store.saveNotification({
      id: 'n2',
      botSid: 'qq:1',
      eventType: 'guild-added',
      title: '加入群聊',
      description: 'g1 added bot',
      timestamp: 2000,
      read: false,
    })

    expect(await store.countUnreadNotifications('qq:1')).toBe(2)
    await store.markNotificationsRead('qq:1', 'n1')
    expect(await store.countUnreadNotifications('qq:1')).toBe(1)
    await store.markNotificationsRead('qq:1')
    expect(await store.countUnreadNotifications('qq:1')).toBe(0)

    await store.setAlias('qq:1', 'openid-1', '小明')
    expect(await store.getAlias('qq:1', 'openid-1')).toBe('小明')
    await store.setAlias('qq:1', 'openid-1', '   ')
    expect(await store.getAlias('qq:1', 'openid-1')).toBeUndefined()
  })
})
