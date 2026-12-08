import React, { createContext, useContext, useMemo, useRef, useState } from 'react'
import { CornerDownLeft, PencilLine, Sparkles } from 'lucide-react'
import type { OfficialMessage } from '../../../shared/types'
import {
  parseQQMarkdown,
  qqEmojiImageUrl,
  type QQCard,
  type QQInline,
  type QQMarkdownNode,
} from '../../utils/qqMarkdown'

export interface OfficialMarkdownActions {
  unavailable: (value: QQInline, message?: OfficialMessage) => string | undefined
  command: (value: QQInline, message: OfficialMessage) => Promise<void>
  previewImage: (url: string) => void
  mention: (id: string, message: OfficialMessage) => void
  mentionName: (id: string) => string | undefined
  mediaProxyUrl?: (url: string) => string
}

export const MarkdownActionsContext = createContext<OfficialMarkdownActions | null>(null)

function RichUiCard({ card }: { card: QQCard }) {
  return (
    <span
      className="inline-flex align-middle items-center gap-3 px-3 py-2.5 my-1 r-control bg-theme-input border border-theme-divider min-w-0 max-w-full"
      style={{ width: 'min(280px, 100%)' }}
    >
      <span className="flex-1 min-w-0">
        <span className="block text-xs text-theme-hint mb-1">{card.label}</span>
        <span className="block text-sm font-medium text-theme leading-snug break-all">
          {card.title}
        </span>
        {card.description && (
          <span className="block text-xs text-theme-secondary mt-1 break-all">
            {card.description}
          </span>
        )}
        {card.lines?.map((line, index) => (
          <span key={index} className="block text-sm text-theme mt-1 whitespace-pre-wrap break-all">
            {line}
          </span>
        ))}
      </span>
    </span>
  )
}

function MarkdownImage({
  node,
  preview = true,
  interactive = true,
}: {
  node: Extract<QQMarkdownNode, { type: 'image' }>
  preview?: boolean
  interactive?: boolean
}) {
  const [failed, setFailed] = useState(false)
  const actions = useContext(MarkdownActionsContext)

  if (!node.src || failed) {
    return <span className="text-xs text-theme-hint">[图片：{node.alt || '暂无法显示'}]</span>
  }

  const resolvedSrc = actions?.mediaProxyUrl ? actions.mediaProxyUrl(node.src) : node.src
  const scale = node.width && node.height ? Math.min(1, 320 / node.width, 320 / node.height) : 1
  const img = (
    <img
      src={resolvedSrc}
      alt={node.alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      width={node.width ? Math.round(node.width * scale) : undefined}
      height={node.height ? Math.round(node.height * scale) : undefined}
      className="inline-block max-w-full max-h-80 h-auto object-contain rounded align-middle"
      onError={() => setFailed(true)}
    />
  )

  if (preview && interactive && actions) {
    return (
      <button
        type="button"
        className="inline-block max-w-full cursor-zoom-in"
        aria-label={`预览图片：${node.alt || '图片'}`}
        onClick={(event) => {
          event.stopPropagation()
          actions.previewImage(resolvedSrc)
        }}
      >
        {img}
      </button>
    )
  }

  return img
}

function QQTag({
  value,
  message,
  interactive,
}: {
  value: QQInline
  message?: OfficialMessage
  interactive: boolean
}) {
  const actions = useContext(MarkdownActionsContext)
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [faceError, setFaceError] = useState(false)

  const pillClass =
    'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 bg-[var(--accent-soft)] text-[var(--accent)] break-all align-baseline text-[0.92em]'

  if (value.kind === 'emoji' && /^\d{1,4}$/.test(value.id || '') && !faceError) {
    return (
      <img
        src={qqEmojiImageUrl(value.id!)}
        alt={value.label}
        title={value.label}
        className="inline-block w-6 h-6 align-text-bottom"
        onError={() => setFaceError(true)}
      />
    )
  }

  if (value.kind === 'command') {
    const isEnter = value.action === 'enter'
    if (!interactive) {
      return (
        <span
          className={`${pillClass} border border-[var(--accent-ring)]`}
          title={isEnter ? `点击直接发送：${value.text}` : `点击填入输入框：${value.text}`}
        >
          {isEnter ? (
            <CornerDownLeft size={11} className="shrink-0 opacity-80" />
          ) : (
            <PencilLine size={11} className="shrink-0 opacity-80" />
          )}
          <span>{value.label}</span>
        </span>
      )
    }

    const unavailable = actions ? actions.unavailable(value, message) : '请在消息所属会话中使用'
    return (
      <span className="inline-flex items-center flex-wrap gap-1">
        <button
          type="button"
          className={`${pillClass} border border-[var(--accent-ring)] hover:brightness-110 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
          disabled={!!unavailable || pending}
          title={unavailable || (isEnter ? `点击直接发送：${value.text}` : `点击填入输入框：${value.text}`)}
          onClick={async (event) => {
            event.stopPropagation()
            if (!actions || !message || unavailable || busy.current) return
            busy.current = true
            setPending(true)
            setError('')
            try {
              await actions.command(value, message)
            } catch (err) {
              setError(err instanceof Error ? err.message : '指令执行失败')
            } finally {
              busy.current = false
              setPending(false)
            }
          }}
        >
          {isEnter ? (
            <CornerDownLeft size={11} className="shrink-0 opacity-80" />
          ) : (
            <PencilLine size={11} className="shrink-0 opacity-80" />
          )}
          <span>{pending ? '发送中…' : value.label}</span>
        </button>
        {error && (
          <span role="alert" className="text-xs text-red-500">
            {error}
          </span>
        )}
      </span>
    )
  }

  const resolvedMentionName = value.kind === 'mention' && value.id ? actions?.mentionName(value.id) : undefined
  if (resolvedMentionName && message && interactive && actions) {
    return (
      <button
        type="button"
        className={`${pillClass} hover:underline cursor-pointer`}
        title="在输入框中提及"
        onClick={(event) => {
          event.stopPropagation()
          actions.mention(value.id!, message)
        }}
      >
        {resolvedMentionName}
      </button>
    )
  }

  return <span className={pillClass}>{resolvedMentionName || value.label}</span>
}

// Remote card attributes never become DOM properties or CSS.
const TAG_CLASSES: Record<string, string> = {
  p: 'my-1 whitespace-pre-wrap',
  h1: 'text-xl font-bold my-2',
  h2: 'text-lg font-bold my-2',
  h3: 'text-base font-bold my-2',
  h4: 'font-bold my-1',
  h5: 'font-bold my-1',
  h6: 'font-bold my-1',
  strong: 'font-bold',
  em: 'italic',
  s: 'line-through',
  ul: 'list-disc pl-5 my-1',
  ol: 'list-decimal pl-5 my-1',
  li: 'my-0.5',
  blockquote: 'border-l-2 border-theme-divider pl-3 my-2 text-theme-secondary',
  pre: 'bg-theme-input border border-theme-divider r-inner p-2.5 my-2 overflow-x-auto whitespace-pre font-mono text-xs',
  code: 'font-mono bg-theme-input rounded px-1 py-0.5 text-[0.9em]',
  hr: 'border-theme-divider my-3',
  br: '',
  table: 'border-collapse text-sm my-2',
  thead: '',
  tbody: '',
  tr: '',
  th: 'border border-theme-divider px-2 py-1 font-bold',
  td: 'border border-theme-divider px-2 py-1',
}

function renderNodes(
  nodes: QQMarkdownNode[],
  message: OfficialMessage | undefined,
  interactive: boolean,
  inLink = false,
): React.ReactNode[] {
  return nodes.map((node, index) => {
    if (node.type === 'text') return node.text
    if (node.type === 'card') return <RichUiCard key={index} card={node.card} />
    if (node.type === 'image') {
      return (
        <MarkdownImage
          key={`${index}:${node.src || ''}`}
          node={node}
          preview={!inLink}
          interactive={interactive}
        />
      )
    }
    if (node.type === 'qq') {
      return inLink ? (
        <span key={index}>{node.value.label}</span>
      ) : (
        <QQTag key={index} value={node.value} message={message} interactive={interactive} />
      )
    }
    if (node.type === 'link') {
      return node.href ? (
        <a
          key={index}
          href={node.href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--accent)] underline break-all"
          onClick={(event) => event.stopPropagation()}
        >
          {renderNodes(node.children, message, interactive, true)}
        </a>
      ) : (
        <span
          key={index}
          className="break-all"
          title={node.unsupported ? '此链接暂不支持在 WebQQ官机版中打开' : undefined}
        >
          {renderNodes(node.children, message, interactive, true)}
        </span>
      )
    }

    const children = renderNodes(node.children, message, interactive, inLink)
    if (!Object.hasOwn(TAG_CLASSES, node.tag)) {
      return <React.Fragment key={index}>{children}</React.Fragment>
    }
    return React.createElement(
      node.tag,
      {
        key: index,
        className: TAG_CLASSES[node.tag] + (node.underline ? ' underline' : ''),
        ...(node.tag === 'ol' ? { start: node.start } : {}),
      },
      node.tag === 'br' || node.tag === 'hr' ? undefined : children,
    )
  })
}

export interface MarkdownElementProps {
  content: string
  message?: OfficialMessage
  templateId?: string
  params?: { key: string; values: string[] }[]
  interactive?: boolean
}

export const MarkdownElement: React.FC<MarkdownElementProps> = ({
  content,
  message,
  templateId,
  params,
  interactive = true,
}) => {
  const nodes = useMemo(() => (content ? parseQQMarkdown(content) : []), [content])

  if (!content.trim() && templateId) {
    return (
      <div className="min-w-0 max-w-full r-inner bg-theme-input border border-theme-divider px-3 py-2 text-xs space-y-1.5">
        <div className="flex items-center gap-1.5 text-theme-secondary font-medium">
          <Sparkles size={13} className="text-[var(--accent)] shrink-0" />
          <span>Markdown 模板 #{templateId}</span>
        </div>
        {params && params.length > 0 ? (
          <div className="space-y-1">
            {params.map((p, idx) => (
              <div key={`${p.key}-${idx}`} className="flex gap-1.5 break-all">
                <span className="font-mono text-theme-hint shrink-0">{p.key}:</span>
                <span className="text-theme">{p.values.join(', ')}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-theme-hint">无模板参数</div>
        )}
      </div>
    )
  }

  return (
    <div
      className="min-w-0 max-w-full overflow-x-auto whitespace-normal text-sm leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 webqq-official-scroll"
      style={{ overflowWrap: 'anywhere' }}
    >
      {renderNodes(nodes, message, interactive)}
      {templateId && (
        <div className="mt-1.5 pt-1 hairline-t text-[11px] text-theme-hint flex items-center gap-1">
          <Sparkles size={11} className="text-[var(--accent)]" />
          <span>模板 #{templateId}</span>
        </div>
      )}
    </div>
  )
}

export default MarkdownElement
