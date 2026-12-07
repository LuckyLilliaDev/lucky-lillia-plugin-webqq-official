import { Hono } from 'hono'
import { listOfficialBotInfos, type OfficialRuntime } from '../bots.js'

export function createBotsRoutes(runtime: OfficialRuntime): Hono {
  const router = new Hono()

  router.get('/bots', (c) => {
    return c.json({
      success: true,
      data: listOfficialBotInfos(runtime.ctx),
    })
  })

  return router
}
