import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { Context } from 'cordis'
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import type {} from '@luckylillia-dev/plugin-sdk'
import type {} from '@cordisjs/plugin-database'
import { API_PREFIX, FACE_PREFIX } from './shared/types.js'
import { WebQQOfficialSchema, type WebQQOfficialSettings } from './settings.js'
import { createOwnSendTracker, type OfficialRuntime } from './server/bots.js'
import { initOfficialTables, OfficialStore, type DatabaseLike } from './server/db.js'
import { registerOfficialEvents } from './server/events.js'
import { RawPayloadCache } from './server/normalize.js'
import { PassiveTracker } from './server/passive.js'
import { createBotsRoutes } from './server/routes/bots.js'
import { createChatsRoutes } from './server/routes/chats.js'
import { createFaceRoutes } from './server/routes/face.js'
import { createMessagesRoutes } from './server/routes/messages.js'
import { createNotificationRoutes } from './server/routes/notifications.js'
import { createProxyRoutes } from './server/routes/proxy.js'
import { createUploadRoutes } from './server/routes/upload.js'
import { SSEHub } from './server/sse.js'

export { WebQQOfficialSchema, type WebQQOfficialSettings } from './settings.js'
export * from './shared/types.js'

export function createOfficialRoutes(runtime: OfficialRuntime): Hono {
  const router = new Hono()

  router.route('/', createBotsRoutes(runtime))
  router.route('/', createChatsRoutes(runtime))
  router.route('/', createMessagesRoutes(runtime))
  router.route('/', createUploadRoutes(runtime.uploadDir))
  router.route('/', createProxyRoutes(runtime.ctx, runtime.uploadDir))
  router.route('/', createNotificationRoutes(runtime))

  router.get('/events', (c) => {
    return streamSSE(c, async (stream) => {
      runtime.sse.add(stream)
      await new Promise<void>(resolve => stream.onAbort(resolve))
    })
  })

  return router
}

function normalizeSettings(input?: Partial<WebQQOfficialSettings>): WebQQOfficialSettings {
  return {
    autoHideSidebar: Boolean(input?.autoHideSidebar ?? false),
    fullscreenButton: Boolean(input?.fullscreenButton ?? true),
    captureOtherPluginMessages: Boolean(input?.captureOtherPluginMessages ?? true),
    maxHistoryPerChat: Math.max(50, Math.min(5000, Number(input?.maxHistoryPerChat ?? 500) || 500)),
  }
}

export const name = '@luckylillia-dev/plugin-webqq-official'
export const inject = ['bots', 'webuiServer', 'database']
export const Config = WebQQOfficialSchema
export type Config = WebQQOfficialSettings

export async function apply(ctx: Context, config?: WebQQOfficialSettings) {
  let currentSettings = normalizeSettings(config)

  // Keep SSE connections alive across settings edits while applying backend settings in place
  ctx.on('internal/update', (nextConfig?: unknown) => {
    if (nextConfig && typeof nextConfig === 'object') {
      currentSettings = normalizeSettings(nextConfig as Partial<WebQQOfficialSettings>)
    }
  })

  initOfficialTables(ctx)

  const uploadDir = path.join(await ctx.storage.dir(), 'uploads')
  mkdirSync(uploadDir, { recursive: true })

  const store = new OfficialStore(ctx.database as unknown as DatabaseLike)
  const passive = new PassiveTracker()
  const sse = new SSEHub()
  const rawCache = new RawPayloadCache()
  const ownSend = createOwnSendTracker()

  const runtime: OfficialRuntime = {
    ctx,
    store,
    passive,
    sse,
    rawCache,
    uploadDir,
    getSettings: () => currentSettings,
    beginOwnSend: ownSend.beginOwnSend,
    isOwnSend: ownSend.isOwnSend,
    guildsByBot: new Map(),
  }

  const apiApp = new Hono().route(API_PREFIX, createOfficialRoutes(runtime))
  ctx.webuiServer.route(API_PREFIX, apiApp)

  const faceApp = new Hono().route(FACE_PREFIX, createFaceRoutes())
  ctx.webuiServer.route(FACE_PREFIX, faceApp, { public: true })

  registerOfficialEvents(runtime)

  ctx.effect(() => () => {
    sse.dispose()
    rawCache.clear()
  })
}
