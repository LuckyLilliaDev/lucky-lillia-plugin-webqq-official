import { Hono } from 'hono'
import type {
  NotificationsClearRequest,
  NotificationsListResponse,
  NotificationsReadRequest,
} from '../../shared/types.js'
import type { OfficialRuntime } from '../bots.js'

export function createNotificationRoutes(runtime: OfficialRuntime): Hono {
  const router = new Hono()

  router.get('/notifications', async (c) => {
    const botSid = c.req.query('botSid')?.trim()
    if (!botSid) return c.json({ success: false, message: '缺少 botSid 参数' }, 400)
    const limitRaw = c.req.query('limit')
    const limit = limitRaw && Number.isFinite(Number(limitRaw)) ? Number(limitRaw) : 100
    const data: NotificationsListResponse = await runtime.store.listNotifications(botSid, limit)
    return c.json({ success: true, data })
  })

  router.post('/notifications/read', async (c) => {
    let body: NotificationsReadRequest
    try {
      body = await c.req.json<NotificationsReadRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }
    const botSid = body.botSid?.trim()
    if (!botSid) return c.json({ success: false, message: '缺少 botSid' }, 400)
    await runtime.store.markNotificationsRead(botSid, body.id?.trim() || undefined)
    return c.json({ success: true, data: { ok: true } })
  })

  router.post('/notifications/clear', async (c) => {
    let body: NotificationsClearRequest
    try {
      body = await c.req.json<NotificationsClearRequest>()
    } catch {
      return c.json({ success: false, message: '请求体必须为有效 JSON' }, 400)
    }
    const botSid = body.botSid?.trim()
    if (!botSid) return c.json({ success: false, message: '缺少 botSid' }, 400)
    await runtime.store.clearNotifications(botSid)
    return c.json({ success: true, data: { ok: true } })
  })

  return router
}
