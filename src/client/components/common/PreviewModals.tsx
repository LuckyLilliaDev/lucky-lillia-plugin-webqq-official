import React, { useState, useEffect } from 'react'
import { X, Download, ZoomIn, ZoomOut, ExternalLink, Loader2 } from 'lucide-react'
import { showToast, webui } from '../../context'
import { markScrolling } from '../../utils/scrollbar'
import { Portal } from './Portal'

export interface ImagePreviewModalProps {
  url: string | null
  title?: string
  onClose: () => void
  onDownload?: (url: string) => void | Promise<void>
}

export const ImagePreviewModal: React.FC<ImagePreviewModalProps> = ({
  url,
  title,
  onClose,
  onDownload,
}) => {
  const [zoomed, setZoomed] = useState(false)
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    setZoomed(false)
  }, [url])

  useEffect(() => {
    if (!url) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [url, onClose])

  if (!url) return null

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (downloading) return
    setDownloading(true)
    try {
      if (onDownload) {
        await onDownload(url)
        return
      }
      const isLocal = url.startsWith('blob:') || url.startsWith('data:')
      const isSameOrigin = url.startsWith('/') || url.startsWith(location.origin)
      const response = isLocal
        ? await fetch(url)
        : isSameOrigin
          ? await webui().fetch(url)
          : await webui().fetch(`/api/webqq-official/media-proxy?url=${encodeURIComponent(url)}`)
      if (!response.ok) throw new Error('下载图片失败')
      const blob = await response.blob()
      let name = title || new URL(url, location.origin).pathname.split('/').pop() || 'image'
      if (!/\.[a-z0-9]{1,5}$/i.test(name)) {
        const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')
        name = `${name}.${ext}`
      }
      const objUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = objUrl
      a.download = name
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(objUrl)
    } catch (err) {
      showToast(err instanceof Error ? err.message : '下载失败', 'error')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[10000] flex items-center justify-center scrim"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={title || '图片预览'}
      >
        <div
          className="absolute right-4 flex items-center gap-2 z-10"
          style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
          onClick={(e) => e.stopPropagation()}
        >
        <button
          type="button"
          onClick={() => setZoomed(z => !z)}
          title={zoomed ? '适应窗口' : '放大查看'}
          className="p-2 glass glass-chrome glass-interactive r-capsule text-theme cursor-pointer"
        >
          {zoomed ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
        </button>
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          title="下载图片"
          className="p-2 glass glass-chrome glass-interactive r-capsule text-theme cursor-pointer disabled:opacity-50"
        >
          {downloading ? <Loader2 size={20} className="animate-spin" /> : <Download size={20} />}
        </button>
        <button
          type="button"
          onClick={onClose}
          title="关闭"
          className="p-2 glass glass-chrome glass-interactive r-capsule text-theme cursor-pointer"
        >
          <X size={20} />
        </button>
      </div>

      <div
        className="max-w-[94vw] max-h-[92dvh] overflow-auto flex items-center justify-center webqq-official-scroll"
        onScroll={(e) => markScrolling(e.currentTarget)}
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={url}
          alt={title || '预览'}
          referrerPolicy="no-referrer"
          onClick={() => setZoomed(z => !z)}
          className={zoomed
            ? 'max-w-none max-h-none cursor-zoom-out rounded-lg shadow-2xl'
            : 'max-w-[90vw] max-h-[90dvh] object-contain cursor-zoom-in rounded-lg shadow-2xl'}
        />
      </div>
      </div>
    </Portal>
  )
}

export interface VideoPreviewModalProps {
  url: string | null
  title?: string
  poster?: string
  onClose: () => void
}

export const VideoPreviewModal: React.FC<VideoPreviewModalProps> = ({
  url,
  title,
  poster,
  onClose,
}) => {
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setError(null)
  }, [url])

  useEffect(() => {
    if (!url) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [url, onClose])

  if (!url) return null

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[10000] flex flex-col items-center justify-center scrim p-4"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={title || '视频预览'}
      >
        <div
          className="absolute right-4 flex items-center gap-2 z-10"
          style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
          onClick={(e) => e.stopPropagation()}
        >
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          title="在新标签页打开"
          className="p-2 glass glass-chrome glass-interactive r-capsule text-theme"
        >
          <ExternalLink size={20} />
        </a>
        <button
          type="button"
          onClick={onClose}
          title="关闭"
          className="p-2 glass glass-chrome glass-interactive r-capsule text-theme cursor-pointer"
        >
          <X size={20} />
        </button>
      </div>

      {title && (
        <div className="mb-3 max-w-[85vw] truncate text-sm text-theme glass glass-thick r-capsule px-3 py-1">
          {title}
        </div>
      )}

      {error ? (
        <div
          className="glass glass-thick glass-dense r-card px-6 py-5 text-center space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-sm text-red-500">{error}</div>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-[var(--accent)] hover:underline"
          >
            <ExternalLink size={14} /> 尝试直接打开视频链接
          </a>
        </div>
      ) : (
        <video
          src={url}
          poster={poster}
          controls
          autoPlay
          playsInline
          className="max-w-[90vw] max-h-[85dvh] rounded-lg shadow-2xl"
          onClick={(e) => e.stopPropagation()}
          onError={() => setError('视频加载失败，浏览器可能不支持该编码或链接已失效')}
        />
      )}
      </div>
    </Portal>
  )
}
