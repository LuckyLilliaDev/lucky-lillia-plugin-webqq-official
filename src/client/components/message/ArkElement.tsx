import React, { useMemo, useState } from 'react'
import { ExternalLink, FileText, Hash, Play } from 'lucide-react'
import { parseArkCard } from '../../utils/arkCard'

function CardImage({
  src,
  icon = false,
  video = false,
}: {
  src: string
  icon?: boolean
  video?: boolean
}) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  const image = (
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className={icon ? 'w-4 h-4 rounded shrink-0 object-cover' : 'block w-full max-h-48 object-cover'}
      onError={() => setFailed(true)}
    />
  )
  if (icon) return image
  return (
    <span className="block relative overflow-hidden">
      {image}
      {video && (
        <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="r-capsule glass glass-clear glass-dim p-2 text-white">
            <Play size={20} fill="currentColor" aria-hidden="true" />
          </span>
        </span>
      )}
    </span>
  )
}

const formatCount = (value: number) =>
  value >= 10000 ? `${Number((value / 10000).toFixed(1))}万` : String(value)

export interface ArkElementProps {
  raw?: Record<string, unknown>
  content?: string
  templateId?: number
  mediaProxyUrl?: (url: string) => string
}

export const ArkElement: React.FC<ArkElementProps> = ({
  raw,
  content,
  templateId,
  mediaProxyUrl,
}) => {
  const serialized = useMemo(() => {
    if (typeof content === 'string') return content
    if (!raw) return ''
    try {
      return JSON.stringify(raw)
    } catch {
      return ''
    }
  }, [raw, content])

  const card = useMemo(() => parseArkCard(serialized), [serialized])

  if (!card) {
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 r-inner bg-theme-input border border-theme-divider text-xs text-theme-secondary">
        <FileText size={13} className="shrink-0 opacity-70" />
        <span>[Ark 卡片{templateId ? ` #${templateId}` : ''}]</span>
      </div>
    )
  }

  const coverSrc = card.cover ? (mediaProxyUrl ? mediaProxyUrl(card.cover) : card.cover) : undefined
  const iconSrc = card.icon ? (mediaProxyUrl ? mediaProxyUrl(card.icon) : card.icon) : undefined
  const hasInlineLinks = Boolean(card.links && card.links.length > 0)

  const body = (
    <>
      {coverSrc && <CardImage key={coverSrc} src={coverSrc} video={card.video} />}
      <span className="block px-3 py-2.5">
        <span className="block text-sm font-medium text-theme leading-snug break-words line-clamp-3">
          {card.title}
        </span>
        {card.description && (
          <span className="block mt-1 text-xs text-theme-secondary whitespace-pre-wrap break-words line-clamp-4">
            {card.description}
          </span>
        )}
        {card.lines?.map((line, index) => (
          <span key={`line-${index}`} className="block mt-1 text-xs text-theme-secondary break-words line-clamp-2">
            {line}
          </span>
        ))}
        {hasInlineLinks && (
          <span className="block mt-2 space-y-1 hairline-t pt-2">
            {card.links!.map((item, index) =>
              item.url ? (
                <a
                  key={`link-${index}`}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center justify-between gap-2 text-xs text-[var(--accent)] hover:underline py-0.5"
                >
                  <span className="truncate">{item.label}</span>
                  <ExternalLink size={11} className="shrink-0 opacity-75" />
                </a>
              ) : (
                <span key={`link-${index}`} className="block text-xs text-theme-secondary truncate py-0.5">
                  {item.label}
                </span>
              ),
            )}
          </span>
        )}
        {card.author && <span className="block mt-2 text-xs text-theme-muted">{card.author}</span>}
        {!!card.stats?.length && (
          <span className="flex flex-wrap gap-3 mt-1 text-xs text-theme-hint">
            {card.stats.map((item) => (
              <span key={item.label}>
                {formatCount(item.value)} {item.label}
              </span>
            ))}
          </span>
        )}
        <span
          className={
            'flex items-center justify-between gap-1.5 mt-2 text-xs text-theme-muted' +
            (card.kind === 'forum' ? '' : ' hairline-t pt-2')
          }
        >
          <span className="flex items-center gap-1.5 min-w-0">
            {iconSrc ? (
              <CardImage key={iconSrc} src={iconSrc} icon />
            ) : (
              <FileText size={13} className="shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 truncate">{card.source || card.label}</span>
          </span>
          {card.url && !hasInlineLinks && (
            <ExternalLink size={11} className="shrink-0 opacity-75" aria-hidden="true" />
          )}
        </span>
        {card.kind === 'forum' && (
          <span className="flex items-center gap-1.5 hairline-t mt-2 pt-2 text-xs">
            <Hash size={14} strokeWidth={2.5} className="shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <span className="text-theme-secondary">腾讯频道</span>
          </span>
        )}
      </span>
    </>
  )

  const className =
    'block max-w-full r-control border border-theme-divider bg-theme-input overflow-hidden text-inherit no-underline whitespace-normal'

  if (card.url && !hasInlineLinks) {
    return (
      <a
        href={card.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`打开${card.label}：${card.title}`}
        className={`${className} hover:bg-theme-item-hover transition-colors`}
        style={{ width: 'min(280px, 100%)' }}
        onClick={(event) => event.stopPropagation()}
      >
        {body}
      </a>
    )
  }

  return (
    <div className={className} style={{ width: 'min(280px, 100%)' }}>
      {body}
    </div>
  )
}

export default ArkElement
