import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web'
import { Hono } from 'hono'
import { API_PREFIX, type UploadedMedia } from '../../shared/types.js'

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/wav': '.wav',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/silk': '.silk',
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'text/plain': '.txt',
}

function sanitizeExtension(filename: string, mime: string): string {
  const rawExt = path.extname(filename).toLowerCase()
  if (/^\.[a-z0-9]{1,10}$/.test(rawExt)) return rawExt
  const byMime = MIME_EXT[mime.toLowerCase().split(';')[0].trim()]
  return byMime ?? '.bin'
}

function classifyKind(mime: string, ext: string): UploadedMedia['kind'] {
  const lower = mime.toLowerCase()
  if (lower.startsWith('image/') || ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'].includes(ext)) return 'image'
  if (lower.startsWith('video/') || ['.mp4', '.webm', '.mov', '.mkv'].includes(ext)) return 'video'
  if (lower.startsWith('audio/') || ['.wav', '.mp3', '.ogg', '.m4a', '.silk', '.amr', '.aac', '.flac'].includes(ext)) return 'audio'
  return 'file'
}

function sanitizeDisplayName(name: string): string {
  const base = path.basename(name || 'file').replace(/[\r\n\0/\\]+/g, '_').trim()
  return base || 'file'
}

async function saveUploadedFile(entry: File, targetPath: string): Promise<number> {
  if (typeof entry.stream === 'function') {
    try {
      const webStream = entry.stream() as unknown as NodeWebReadableStream<Uint8Array>
      await pipeline(Readable.fromWeb(webStream), createWriteStream(targetPath))
      const info = await stat(targetPath)
      return info.size
    } catch {
      await unlink(targetPath).catch(() => {})
    }
  }
  const bytes = Buffer.from(await entry.arrayBuffer())
  await writeFile(targetPath, bytes)
  return bytes.length
}

export function createUploadRoutes(uploadDir: string): Hono {
  const router = new Hono()

  router.post('/upload', async (c) => {
    const contentType = c.req.header('content-type') || ''
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return c.json({ success: false, message: '请使用 multipart/form-data 上传文件' }, 400)
    }

    let formData: FormData
    try {
      formData = await c.req.formData()
    } catch {
      return c.json({ success: false, message: '解析上传表单失败' }, 400)
    }

    const entry = formData.get('file')
    if (!(entry instanceof File)) {
      return c.json({ success: false, message: '缺少 file 字段' }, 400)
    }
    if (entry.size <= 0) {
      return c.json({ success: false, message: '上传文件为空' }, 400)
    }

    const mime = entry.type || 'application/octet-stream'
    const displayName = sanitizeDisplayName(entry.name)
    const ext = sanitizeExtension(displayName, mime)
    const storedName = `${Date.now()}-${randomUUID()}${ext}`
    const targetPath = path.join(uploadDir, storedName)

    await mkdir(uploadDir, { recursive: true })
    let size: number
    try {
      size = await saveUploadedFile(entry, targetPath)
    } catch (e) {
      await unlink(targetPath).catch(() => {})
      return c.json({ success: false, message: `保存上传文件失败: ${(e as Error).message}` }, 500)
    }

    const kind = classifyKind(mime, ext)
    const data: UploadedMedia = {
      filePath: storedName,
      filename: displayName,
      mime,
      size,
      kind,
      previewUrl: `${API_PREFIX}/media-proxy?local=${encodeURIComponent(storedName)}`,
    }
    return c.json({ success: true, data })
  })

  return router
}
