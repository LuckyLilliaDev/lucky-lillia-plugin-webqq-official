import type { WebUIContext } from '@luckylillia-dev/plugin-sdk/webui'

const FACE_BASE_PATH = '/webqq-official-face'

let current: WebUIContext | undefined

/** Bound once by the WebUI plugin entry apply() so non-React helpers can access the host context. */
export function bindContext(ctx: WebUIContext): void {
  current = ctx
}

export function webui(): WebUIContext {
  if (!current) {
    throw new Error('WebQQ官机版 client is used before its apply() ran')
  }
  return current
}

export function showToast(message: string, type?: 'success' | 'error' | 'warning'): void {
  webui().toast(message, type)
}

/** Resolves a public path (e.g. `/webqq-official-face/0.png`) under the gateway's `/i/<instance>` prefix when present. */
export function assetUrl(path: string): string {
  const ctx = current as (WebUIContext & { url?(p: string): string }) | undefined
  if (ctx?.url) return ctx.url(path)
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/i/')) return path
  const pathname = typeof location === 'undefined' ? '' : location.pathname
  const match = /^\/i\/([^/]+)(?:\/|$)/.exec(pathname)
  return match ? `/i/${match[1]}${path}` : path
}

/** Resolves a bundled face asset filename under `/webqq-official-face/<file>`. */
export function faceUrl(file: string): string {
  const clean = file.replace(/^\/+/, '')
  return assetUrl(`${FACE_BASE_PATH}/${clean}`)
}
