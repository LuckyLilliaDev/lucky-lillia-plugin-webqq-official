import React, { createContext, memo, useContext, useMemo, useState } from 'react'
import {
  Download,
  ExternalLink,
  FileText,
  Hash,
  ImageOff,
  Loader2,
  Mic,
  Play,
  Reply,
  Volume2,
} from 'lucide-react'
import type {
  OfficialMessage,
  OfficialMessageElement,
} from '../../../shared/types'
import { getFaceImageUrl, getFaceName } from '../../utils/faceData'
import { formatFileSize, shortId } from '../../utils/format'
import { safeWebUrl } from '../../utils/qqMarkdown'
import { ArkElement } from './ArkElement'
import { KeyboardElement } from './KeyboardElement'
import { MarkdownElement } from './MarkdownElement'

export const WEBQQ_OFFICIAL_FACE_MIME = 'application/x-webqq-official-face'
export const WEBQQ_OFFICIAL_IMAGE_MIME = 'application/x-webqq-official-image'

export interface MessageRenderContextValue {
  mediaProxyUrl: (url: string, opts?: { local?: string; transcode?: 'wav' }) => string
  onPreviewImage: (url: string, allUrls?: string[]) => void
  onPreviewVideo: (url: string) => void
  onCopyText: (text: string, label?: string) => void
  onScrollToMessage: (msgId: string) => void
  onMentionUser?: (userId: string, name: string) => void
  resolveMemberName: (userId: string, fallback?: string) => string
  onKeyboardInput?: (text: string, replyMessage?: OfficialMessage) => void
  onKeyboardSend?: (text: string, replyMessage?: OfficialMessage) => Promise<void> | void
  allImageUrls: string[]
}

export const MessageRenderContext = createContext<MessageRenderContextValue | null>(null)

export function isSystemOnlyMessage(message: OfficialMessage): boolean {
  if (!message.elements || message.elements.length === 0) return false
  return message.elements.every((el) => el.type === 'system')
}

export function extractPlainText(message: OfficialMessage): string {
  if (message.elements && message.elements.length > 0) {
    const parts: string[] = []
    for (const el of message.elements) {
      switch (el.type) {
        case 'text':
          parts.push(el.text)
          break
        case 'at':
          parts.push(el.all ? '@全体成员' : `@${el.name || el.userId || ''}`)
          break
        case 'face':
          parts.push(`[${el.name || getFaceName(el.id)}]`)
          break
        case 'sharp':
          parts.push(`#${el.name || el.channelId}`)
          break
        case 'image':
          parts.push('[图片]')
          break
        case 'video':
          parts.push(el.filename ? `[视频: ${el.filename}]` : '[视频]')
          break
        case 'audio':
          parts.push(el.asrText ? `[语音] ${el.asrText}` : '[语音]')
          break
        case 'file':
          parts.push(el.filename ? `[文件: ${el.filename}]` : '[文件]')
          break
        case 'markdown':
          parts.push(el.content || `[Markdown 模板 #${el.templateId || ''}]`)
          break
        case 'ark':
          parts.push(`[Ark 卡片${el.templateId ? ` #${el.templateId}` : ''}]`)
          break
        case 'card':
          parts.push([el.title, el.desc, el.url].filter(Boolean).join(' ') || '[卡片]')
          break
        case 'system':
          parts.push(el.text)
          break
        case 'quote':
        case 'keyboard':
          break
      }
    }
    const joined = parts.join('').trim()
    if (joined) return joined
  }
  return message.content || ''
}

export function getQuotePreviewText(message: OfficialMessage): string {
  const plain = extractPlainText(message).replace(/\s+/g, ' ').trim()
  if (!plain) return '[消息]'
  return plain.length > 90 ? `${plain.slice(0, 90)}…` : plain
}

const URL_SPLIT_RE = /(https?:\/\/[^\s<>"'`\u3000]+)/g

const TextSegment = memo<{ text: string }>(({ text }) => {
  const parts = useMemo(() => text.split(URL_SPLIT_RE), [text])
  if (parts.length === 1) {
    return (
      <span className="whitespace-pre-wrap break-words" style={{ overflowWrap: 'anywhere' }}>
        {text}
      </span>
    )
  }
  return (
    <span className="whitespace-pre-wrap break-words" style={{ overflowWrap: 'anywhere' }}>
      {parts.map((part, idx) => {
        if (idx % 2 === 1) {
          const match = /^(.+?)([),.;!?，。！？；：）】》]+)?$/.exec(part)
          const rawUrl = match ? match[1] : part
          const trailing = match?.[2] || ''
          const safe = safeWebUrl(rawUrl)
          if (safe) {
            return (
              <React.Fragment key={idx}>
                <a
                  href={safe}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="text-[var(--accent)] underline hover:opacity-80 break-all"
                >
                  {rawUrl}
                </a>
                {trailing}
              </React.Fragment>
            )
          }
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>
      })}
    </span>
  )
})

const FaceSegment = memo<{ id: string; name?: string }>(({ id, name }) => {
  const [failed, setFailed] = useState(false)
  const label = name || getFaceName(id)

  if (failed) {
    return <span className="text-sm text-theme-secondary">[{label}]</span>
  }

  return (
    <img
      src={getFaceImageUrl(id)}
      alt={`[${label}]`}
      title={label}
      loading="lazy"
      className="inline-block w-6 h-6 align-text-bottom mx-0.5 select-none"
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'copy'
        e.dataTransfer.setData(WEBQQ_OFFICIAL_FACE_MIME, String(id))
      }}
      onError={() => setFailed(true)}
    />
  )
})

const ImageSegment = memo<{
  element: Extract<OfficialMessageElement, { type: 'image' }>
}>(({ element }) => {
  const ctx = useContext(MessageRenderContext)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)

  const resolvedUrl = useMemo(() => {
    if (!ctx) return element.url
    return ctx.mediaProxyUrl(element.url, element.localFile ? { local: element.localFile } : undefined)
  }, [ctx, element.url, element.localFile])

  const dimensions = useMemo(() => {
    if (!element.width || !element.height) return undefined
    const maxW = 300
    const maxH = 220
    let w = element.width
    let h = element.height
    if (h > maxH) {
      w = (w * maxH) / h
      h = maxH
    }
    if (w > maxW) {
      h = (h * maxW) / w
      w = maxW
    }
    return { width: Math.max(64, Math.round(w)), height: Math.max(64, Math.round(h)) }
  }, [element.width, element.height])

  if (!resolvedUrl || failed) {
    return (
      <div className="inline-flex items-center gap-2 px-3 py-2 my-1 r-inner bg-theme-input border border-theme-divider text-xs text-theme-hint">
        <ImageOff size={15} className="shrink-0" />
        <span>图片加载失败{element.filename ? ` (${element.filename})` : ''}</span>
      </div>
    )
  }

  return (
    <div
      className="relative my-1 r-control overflow-hidden bg-theme-input cursor-zoom-in block w-fit max-w-full group"
      style={dimensions ? { width: dimensions.width, maxWidth: '100%', aspectRatio: `${dimensions.width} / ${dimensions.height}` } : undefined}
      onClick={(e) => {
        e.stopPropagation()
        ctx?.onPreviewImage(resolvedUrl, ctx.allImageUrls.length > 0 ? ctx.allImageUrls : [resolvedUrl])
      }}
    >
      {!loaded && (
        <div className="flex items-center justify-center min-w-[140px] min-h-[100px] text-theme-hint">
          <Loader2 size={20} className="animate-spin" />
        </div>
      )}
      <img
        src={resolvedUrl}
        alt={element.filename || '图片'}
        loading="lazy"
        referrerPolicy="no-referrer"
        className={`block max-w-full sm:max-w-[300px] max-h-[220px] w-auto h-auto object-cover transition-opacity ${
          loaded ? 'opacity-100' : 'opacity-0 absolute inset-0'
        }`}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'copy'
          e.dataTransfer.setData(WEBQQ_OFFICIAL_IMAGE_MIME, resolvedUrl)
          e.dataTransfer.setData('text/uri-list', resolvedUrl)
        }}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    </div>
  )
})

const VideoSegment = memo<{
  element: Extract<OfficialMessageElement, { type: 'video' }>
}>(({ element }) => {
  const ctx = useContext(MessageRenderContext)
  const [thumbFailed, setThumbFailed] = useState(false)

  const resolvedUrl = useMemo(() => {
    if (!ctx) return element.url
    return ctx.mediaProxyUrl(element.url, element.localFile ? { local: element.localFile } : undefined)
  }, [ctx, element.url, element.localFile])

  return (
    <div
      className="relative my-1 r-control overflow-hidden bg-theme-input border border-theme-divider w-[240px] h-[148px] max-w-full cursor-pointer group select-none"
      onClick={(e) => {
        e.stopPropagation()
        if (resolvedUrl) ctx?.onPreviewVideo(resolvedUrl)
      }}
      title="点击播放视频"
    >
      {resolvedUrl && !thumbFailed ? (
        <video
          src={resolvedUrl}
          preload="metadata"
          muted
          playsInline
          className="w-full h-full object-cover opacity-85 group-hover:opacity-100 transition-opacity pointer-events-none"
          onError={() => setThumbFailed(true)}
        />
      ) : (
        <div className="absolute inset-0 fill-quiet" />
      )}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="w-11 h-11 r-capsule glass glass-clear glass-dim flex items-center justify-center group-hover:scale-105 transition-transform">
          <Play size={18} fill="currentColor" className="text-white ml-0.5" />
        </div>
      </div>
      <div className="absolute bottom-0 inset-x-0 px-2.5 py-1.5 glass-bar flex items-center justify-between gap-2 text-[11px] text-theme">
        <span className="truncate">{element.filename || '视频'}</span>
        {element.size !== undefined && element.size > 0 && (
          <span className="shrink-0 text-theme-secondary">{formatFileSize(element.size)}</span>
        )}
      </div>
    </div>
  )
})

const AudioSegment = memo<{
  element: Extract<OfficialMessageElement, { type: 'audio' }>
}>(({ element }) => {
  const ctx = useContext(MessageRenderContext)
  const [audioError, setAudioError] = useState(false)

  const audioSrc = useMemo(() => {
    if (element.wavUrl) {
      return ctx ? ctx.mediaProxyUrl(element.wavUrl) : element.wavUrl
    }
    if (!ctx) return element.url
    return ctx.mediaProxyUrl(element.url, {
      ...(element.localFile ? { local: element.localFile } : {}),
      transcode: 'wav',
    })
  }, [ctx, element.wavUrl, element.url, element.localFile])

  const rawDownloadUrl = useMemo(() => {
    if (!ctx) return element.url
    return ctx.mediaProxyUrl(element.url, element.localFile ? { local: element.localFile } : undefined)
  }, [ctx, element.url, element.localFile])

  return (
    <div className="my-1 flex flex-col gap-1.5 max-w-full sm:max-w-[300px]" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-2 px-2.5 py-1.5 r-control bg-theme-input border border-theme-divider">
        <Volume2 size={15} className="text-[var(--accent)] shrink-0" />
        {audioSrc && !audioError ? (
          <audio
            controls
            preload="none"
            src={audioSrc}
            className="h-8 min-w-0 w-[200px] max-w-full sm:w-full sm:min-w-[180px] sm:max-w-[240px]"
            onError={() => setAudioError(true)}
          />
        ) : (
          <div className="flex items-center justify-between gap-2 flex-1 min-w-0 text-xs text-theme-secondary">
            <span className="truncate">语音暂无法直接播放</span>
            {rawDownloadUrl && (
              <a
                href={rawDownloadUrl}
                download={element.filename || 'voice.amr'}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--accent)] hover:underline shrink-0"
              >
                下载
              </a>
            )}
          </div>
        )}
      </div>
      {element.asrText && (
        <div className="flex items-start gap-1.5 px-2.5 py-1.5 r-inner bg-theme-input border border-theme-divider text-xs text-theme-secondary leading-relaxed">
          <Mic size={12} className="text-[var(--accent)] mt-0.5 shrink-0" />
          <span className="whitespace-pre-wrap break-words">{element.asrText}</span>
        </div>
      )}
    </div>
  )
})

const FileSegment = memo<{
  element: Extract<OfficialMessageElement, { type: 'file' }>
}>(({ element }) => {
  const ctx = useContext(MessageRenderContext)
  const downloadUrl = useMemo(() => {
    if (!ctx) return element.url
    return ctx.mediaProxyUrl(element.url, element.localFile ? { local: element.localFile } : undefined)
  }, [ctx, element.url, element.localFile])

  const filename = element.filename || '未命名文件'
  const meta = [
    element.size !== undefined && element.size > 0 ? formatFileSize(element.size) : '',
    element.contentType || '',
  ]
    .filter(Boolean)
    .join(' · ')

  const content = (
    <>
      <div className="shrink-0 w-10 h-10 r-inner bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
        <FileText size={20} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-theme leading-snug line-clamp-2 break-all">
          {filename}
        </div>
        <div className="text-xs text-theme-hint mt-0.5 truncate">{meta || '点击下载文件'}</div>
      </div>
      {downloadUrl && <Download size={16} className="text-theme-muted shrink-0" />}
    </>
  )

  if (!downloadUrl) {
    return (
      <div className="my-1 flex items-center gap-3 px-3 py-2.5 r-control bg-theme-input border border-theme-divider min-w-0 w-[220px] max-w-full sm:w-auto sm:min-w-[210px] sm:max-w-[290px]">
        {content}
      </div>
    )
  }

  return (
    <a
      href={downloadUrl}
      download={filename}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="my-1 flex items-center gap-3 px-3 py-2.5 r-control bg-theme-input hover:bg-theme-item-hover border border-theme-divider min-w-0 w-[220px] max-w-full sm:w-auto sm:min-w-[210px] sm:max-w-[290px] transition-colors no-underline text-inherit"
      title={`下载 ${filename}`}
    >
      {content}
    </a>
  )
})

const CardSegment = memo<{
  element: Extract<OfficialMessageElement, { type: 'card' }>
}>(({ element }) => {
  const ctx = useContext(MessageRenderContext)
  const [imgFailed, setImgFailed] = useState(false)
  const safeHref = element.url ? safeWebUrl(element.url) : undefined
  const imgSrc = element.image
    ? ctx
      ? ctx.mediaProxyUrl(element.image)
      : element.image
    : undefined

  const inner = (
    <div className="flex items-start gap-3 p-3">
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-theme leading-snug line-clamp-2 break-words">
          {element.title || element.prompt || '分享链接'}
        </div>
        {element.desc && (
          <div className="text-xs text-theme-secondary mt-1 line-clamp-3 break-words">
            {element.desc}
          </div>
        )}
        {safeHref && (
          <div className="flex items-center gap-1 mt-2 text-[11px] text-[var(--accent)] truncate">
            <ExternalLink size={11} className="shrink-0" />
            <span className="truncate">{safeHref}</span>
          </div>
        )}
      </div>
      {imgSrc && !imgFailed && (
        <img
          src={imgSrc}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="w-14 h-14 r-inner object-cover shrink-0 bg-theme-item"
          onError={() => setImgFailed(true)}
        />
      )}
    </div>
  )

  const baseClass =
    'block my-1 w-[280px] max-w-full r-control border border-theme-divider bg-theme-input overflow-hidden text-inherit no-underline'

  if (safeHref) {
    return (
      <a
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={`${baseClass} hover:bg-theme-item-hover transition-colors`}
      >
        {inner}
      </a>
    )
  }

  return <div className={baseClass}>{inner}</div>
})

export interface MessageElementRendererProps {
  element: OfficialMessageElement
  message?: OfficialMessage
  compact?: boolean
}

export const MessageElementRenderer = memo<MessageElementRendererProps>(
  ({ element, message, compact = false }) => {
    const ctx = useContext(MessageRenderContext)

    switch (element.type) {
      case 'text':
        return <TextSegment text={element.text} />

      case 'at': {
        const displayName = element.all
          ? '全体成员'
          : element.userId && ctx
            ? ctx.resolveMemberName(element.userId, element.name || shortId(element.userId))
            : element.name || (element.userId ? shortId(element.userId) : '用户')
        const clickable = !compact && !element.all && Boolean(element.userId && ctx?.onMentionUser)
        if (clickable) {
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                ctx?.onMentionUser?.(element.userId!, displayName)
              }}
              className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[0.92em] font-medium hover:brightness-110 transition-all cursor-pointer align-baseline"
              title={`点击 @${displayName}`}
            >
              @{displayName}
            </button>
          )
        }
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[0.92em] font-medium align-baseline">
            @{displayName}
          </span>
        )
      }

      case 'face':
        return <FaceSegment id={element.id} name={element.name} />

      case 'sharp':
        return (
          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 mx-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[0.92em] font-medium align-baseline">
            <Hash size={12} className="shrink-0" />
            <span>{element.name || element.channelId}</span>
          </span>
        )

      case 'quote':
        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              ctx?.onScrollToMessage(element.msgId)
            }}
            className="flex items-center gap-1.5 px-2 py-1 my-1 r-inner bg-theme-input hover:bg-theme-item-hover text-xs text-theme-secondary max-w-full cursor-pointer transition-colors"
            title="跳转到引用消息"
          >
            <Reply size={12} className="text-[var(--accent)] shrink-0" />
            <span className="truncate">
              {element.senderName ? `${element.senderName}: ` : ''}
              {element.content || `消息 ${shortId(element.msgId)}`}
            </span>
          </button>
        )

      case 'image':
        return compact ? (
          <span className="text-theme-hint">[图片]</span>
        ) : (
          <ImageSegment element={element} />
        )

      case 'video':
        return compact ? (
          <span className="text-theme-hint">[视频]</span>
        ) : (
          <VideoSegment element={element} />
        )

      case 'audio':
        return compact ? (
          <span className="text-theme-hint">
            [语音]{element.asrText ? ` ${element.asrText}` : ''}
          </span>
        ) : (
          <AudioSegment element={element} />
        )

      case 'file':
        return compact ? (
          <span className="text-theme-hint">[文件: {element.filename || '未命名'}]</span>
        ) : (
          <FileSegment element={element} />
        )

      case 'markdown':
        return compact ? (
          <span className="text-theme-hint">[Markdown]</span>
        ) : (
          <MarkdownElement
            content={element.content}
            templateId={element.templateId}
            params={element.params}
            message={message}
          />
        )

      case 'keyboard':
        return compact ? (
          <span className="text-theme-hint">[交互按钮]</span>
        ) : (
          <KeyboardElement
            rows={element.rows}
            templateId={element.templateId}
            message={message}
            onInputCommand={ctx?.onKeyboardInput}
            onSendCommand={ctx?.onKeyboardSend}
            onCopyText={ctx?.onCopyText}
          />
        )

      case 'ark':
        return compact ? (
          <span className="text-theme-hint">[Ark 卡片]</span>
        ) : (
          <ArkElement
            raw={element.raw}
            templateId={element.templateId}
            mediaProxyUrl={ctx ? (url) => ctx.mediaProxyUrl(url) : undefined}
          />
        )

      case 'card':
        return compact ? (
          <span className="text-theme-hint">[卡片: {element.title || '分享'}]</span>
        ) : (
          <CardSegment element={element} />
        )

      case 'system':
        return <span className="text-xs text-theme-hint">{element.text}</span>

      default:
        return null
    }
  },
)

MessageElementRenderer.displayName = 'MessageElementRenderer'
export default MessageElementRenderer
