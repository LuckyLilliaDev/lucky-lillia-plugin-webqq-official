import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { Hono } from 'hono'

const SAFE_FACE_FILE = /^[a-z0-9-]+\.png$/i

function defaultFaceDir(): string {
  // When bundled to lib/index.js: ../assets/face -> <pkg>/assets/face
  const bundled = path.resolve(import.meta.dirname, '../assets/face')
  if (existsSync(bundled)) return bundled
  // When running unbundled from src/server/routes/face.ts
  return path.resolve(import.meta.dirname, '../../../assets/face')
}

export function createFaceRoutes(faceDir = defaultFaceDir()): Hono {
  const router = new Hono()

  router.on(['GET', 'HEAD'], '/:file', async (c) => {
    const file = c.req.param('file')
    if (!SAFE_FACE_FILE.test(file)) return c.notFound()
    let data: Buffer
    try {
      data = await readFile(path.join(faceDir, file))
    } catch {
      return c.notFound()
    }
    return new Response(c.req.method === 'HEAD' ? null : new Uint8Array(data), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })

  return router
}
