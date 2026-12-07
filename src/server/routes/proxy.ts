import { randomUUID } from 'node:crypto'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { isIP } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Hono } from 'hono'
import type { Context } from 'cordis'
import { decodeSilkToWav, isFFmpegUnavailableError, isSilkBuffer, isWavBuffer } from '../media.js'
import { isInsideDirectory } from '../normalize.js'

const SAFE_LOCAL_NAME = /^[a-zA-Z0-9._-]+$/
const MAX_PROXY_BYTES = 25 * 1024 * 1024 // 25 MB
const MAX_REDIRECTS = 3

const ALLOWED_HOST_SUFFIXES = [
  'q.qlogo.cn',
  'q1.qlogo.cn',
  'q2.qlogo.cn',
  'q3.qlogo.cn',
  'q4.qlogo.cn',
  'p.qlogo.cn',
  'thirdqq.qlogo.cn',
  '.qlogo.cn',
  '.qpic.cn',
  '.gtimg.cn',
  '.qq.com',
  '.qq.com.cn',
  '.myqcloud.com',
  '.qcloud.com',
  '.tencentcs.com',
]

const EXT_CONTENT_TYPE: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.silk': 'audio/silk',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
}

export function isAllowedMediaUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return { ok: false, reason: '无效的 URL' }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, reason: '仅支持 http/https 协议' }
  }
  if (url.username || url.password) {
    return { ok: false, reason: '禁止带鉴权凭据的 URL' }
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, reason: '禁止访问本地或内网地址' }
  }
  if (isIP(host) !== 0) {
    return { ok: false, reason: '禁止直接访问 IP 地址' }
  }
  const allowed = ALLOWED_HOST_SUFFIXES.some(suffix =>
    suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix,
  )
  if (!allowed) {
    return { ok: false, reason: `不允许代理该域名: ${host}` }
  }
  return { ok: true, url }
}

function sniffMime(buf: Buffer, fallbackExt: string): string {
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png'
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.length >= 4 && buf.toString('ascii', 0, 4) === 'GIF8') return 'image/gif'
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (isWavBuffer(buf)) return 'audio/wav'
  if (isSilkBuffer(buf)) return 'audio/silk'
  return EXT_CONTENT_TYPE[fallbackExt.toLowerCase()] ?? 'application/octet-stream'
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Buffer> {
  const lenHeader = response.headers.get('content-length')
  if (lenHeader && Number(lenHeader) > maxBytes) {
    throw new Error('远端文件过大（超过 25 MB 限制）')
  }
  if (!response.body) return Buffer.alloc(0)
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new Error('远端文件过大（超过 25 MB 限制）')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

async function fetchWithAllowedRedirects(
  ctx: Context,
  initialUrl: URL,
): Promise<{ response: Response; finalUrl: URL }> {
  const httpSvc = ctx.get('http') as { fetch(u: string | URL, init?: RequestInit): Promise<Response> } | undefined
  const doFetch = httpSvc ? (u: URL, init: RequestInit) => httpSvc.fetch(u, init) : (u: URL, init: RequestInit) => fetch(u, init)

  let current = initialUrl
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await doFetch(current, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
      headers: { 'User-Agent': 'LuckyLillia-WebQQ-Official/1.0' },
    })
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (!loc) return { response: res, finalUrl: current }
      const nextUrl = new URL(loc, current)
      const check = isAllowedMediaUrl(nextUrl.href)
      if (!check.ok) {
        await res.body?.cancel().catch(() => {})
        throw new Error(`重定向目标被拦截: ${check.reason}`)
      }
      current = check.url
      continue
    }
    return { response: res, finalUrl: current }
  }
  throw new Error('远端重定向次数过多')
}

async function maybeTranscodeSilk(ctx: Context, data: Buffer, mime: string): Promise<{ data: Buffer; mime: string }> {
  if (!isSilkBuffer(data) || isWavBuffer(data)) return { data, mime }
  const tmpIn = path.join(tmpdir(), `webqq-official-in-${randomUUID()}.silk`)
  await writeFile(tmpIn, data)
  let tmpOut: string | undefined
  try {
    tmpOut = await decodeSilkToWav(ctx, tmpIn)
    const wav = await readFile(tmpOut)
    return { data: wav, mime: 'audio/wav' }
  } finally {
    await unlink(tmpIn).catch(() => {})
    if (tmpOut) await unlink(tmpOut).catch(() => {})
  }
}

export function createProxyRoutes(ctx: Context, uploadDir: string): Hono {
  const router = new Hono()

  router.get('/media-proxy', async (c) => {
    const local = c.req.query('local')?.trim()
    const rawUrl = c.req.query('url')?.trim()
    const wantWav = c.req.query('transcode') === 'wav'

    if (local) {
      if (!SAFE_LOCAL_NAME.test(local) || local.includes('..')) {
        return c.json({ success: false, message: '非法文件名' }, 400)
      }
      const target = path.resolve(uploadDir, local)
      if (!isInsideDirectory(uploadDir, target)) {
        return c.json({ success: false, message: '非法文件路径' }, 403)
      }
      let data: Buffer
      try {
        data = await readFile(target)
      } catch {
        return c.json({ success: false, message: '文件不存在' }, 404)
      }
      let mime = sniffMime(data, path.extname(target))
      if (wantWav) {
        try {
          const out = await maybeTranscodeSilk(ctx, data, mime)
          data = out.data
          mime = out.mime
        } catch (e) {
          return c.json({ success: false, message: (e as Error).message }, isFFmpegUnavailableError(e) ? 503 : 500)
        }
      }
      return new Response(new Uint8Array(data), {
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'private, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        },
      })
    }

    if (!rawUrl) {
      return c.json({ success: false, message: '缺少 url 或 local 参数' }, 400)
    }

    const check = isAllowedMediaUrl(rawUrl)
    if (!check.ok) {
      return c.json({ success: false, message: check.reason }, 403)
    }

    try {
      const { response, finalUrl } = await fetchWithAllowedRedirects(ctx, check.url)
      if (!response.ok) {
        return c.json({ success: false, message: `远端返回状态 ${response.status}` }, 502)
      }
      let data = await readBoundedBytes(response, MAX_PROXY_BYTES)
      const headerMime = response.headers.get('content-type')?.split(';')[0].trim() || ''
      let mime = headerMime && headerMime !== 'application/octet-stream'
        ? headerMime
        : sniffMime(data, path.extname(finalUrl.pathname))

      if (wantWav) {
        try {
          const out = await maybeTranscodeSilk(ctx, data, mime)
          data = out.data
          mime = out.mime
        } catch (e) {
          return c.json({ success: false, message: (e as Error).message }, isFFmpegUnavailableError(e) ? 503 : 500)
        }
      }

      return new Response(new Uint8Array(data), {
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'private, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        },
      })
    } catch (e) {
      const msg = (e as Error).message || '代理请求失败'
      const status = msg.includes('拦截') ? 403 : 502
      return c.json({ success: false, message: msg }, status)
    }
  })

  return router
}
