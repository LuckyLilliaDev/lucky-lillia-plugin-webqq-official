import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { getFaceImageUrl, getFaceName } from '../../utils/faceData'
import { markScrolling } from '../../utils/scrollbar'
import { WEBQQ_OFFICIAL_FACE_MIME } from '../message/MessageElements'

export interface RichInputItem {
  type: 'text' | 'face' | 'at'
  content?: string
  faceId?: number
  userId?: string
  name?: string
  all?: boolean
}

export interface MentionState {
  active: boolean
  query: string
}

export interface RichInputRef {
  focus: () => void
  clear: () => void
  insertFace: (faceId: number) => void
  insertText: (text: string) => void
  insertAt: (target: { userId?: string; name: string; all?: boolean }) => void
  triggerMention: () => void
  getContent: () => RichInputItem[]
  isEmpty: () => boolean
  cancelMention: () => void
}

export interface RichInputProps {
  placeholder?: string
  disabled?: boolean
  enableMention?: boolean
  onEnter?: () => void
  onFileDrop?: (file: File) => void
  onChange?: (items: RichInputItem[]) => void
  onMentionChange?: (state: MentionState) => void
}

const FACE_URL_RE = /\/webqq-official-face\/(\d+)\.png(?:$|[?#])/i

export const RichInput = forwardRef<RichInputRef, RichInputProps>(
  (
    {
      placeholder = '输入消息... (Enter 发送，Shift+Enter 换行)',
      disabled = false,
      enableMention = false,
      onEnter,
      onFileDrop,
      onChange,
      onMentionChange,
    },
    ref,
  ) => {
    const editorRef = useRef<HTMLDivElement>(null)
    const isComposingRef = useRef(false)
    const lastKeyShiftRef = useRef(false)
    const lastEnterSentAtRef = useRef(0)
    const mentionStartRef = useRef<{ node: Node; offset: number } | null>(null)
    const [mentionActive, setMentionActive] = useState(false)
    const mentionActiveRef = useRef(false)
    mentionActiveRef.current = mentionActive
    const onEnterRef = useRef(onEnter)
    onEnterRef.current = onEnter
    const [isDragOver, setIsDragOver] = useState(false)

    const parseContent = useCallback((): RichInputItem[] => {
      const editor = editorRef.current
      if (!editor) return []

      const items: RichInputItem[] = []
      const pushText = (raw: string) => {
        const cleaned = raw.replace(/\u200B/g, '')
        if (!cleaned) return
        const last = items[items.length - 1]
        if (last && last.type === 'text') {
          last.content = (last.content || '') + cleaned
        } else {
          items.push({ type: 'text', content: cleaned })
        }
      }

      const walk = (parent: Node) => {
        const nodes = parent.childNodes
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i]
          if (node.nodeType === Node.TEXT_NODE) {
            pushText(node.textContent || '')
          } else if (node.nodeType === Node.ELEMENT_NODE) {
            const el = node as HTMLElement
            if (el.dataset.type === 'face') {
              const id = Number.parseInt(el.dataset.faceId || '0', 10)
              if (Number.isFinite(id)) {
                items.push({ type: 'face', faceId: id })
              }
            } else if (el.dataset.type === 'at') {
              items.push({
                type: 'at',
                userId: el.dataset.atUserId || undefined,
                name: el.dataset.atName || '',
                all: el.dataset.atAll === 'true',
              })
            } else if (el.tagName === 'IMG') {
              const src = (el as HTMLImageElement).getAttribute('src') || ''
              const match = FACE_URL_RE.exec(src)
              if (match) {
                items.push({ type: 'face', faceId: Number(match[1]) })
              }
            } else if (el.tagName === 'BR') {
              pushText('\n')
            } else if (el.tagName === 'DIV' || el.tagName === 'P') {
              if (items.length > 0) {
                const last = items[items.length - 1]
                if (!(last.type === 'text' && last.content?.endsWith('\n'))) {
                  pushText('\n')
                }
              }
              walk(el)
            } else {
              walk(el)
            }
          }
        }
      }

      walk(editor)
      return items
    }, [])

    const isEmpty = useCallback(() => {
      const items = parseContent()
      if (items.length === 0) return true
      return items.every((item) => item.type === 'text' && !(item.content || '').trim())
    }, [parseContent])

    const cancelMention = useCallback(() => {
      mentionStartRef.current = null
      setMentionActive(false)
      onMentionChange?.({ active: false, query: '' })
    }, [onMentionChange])

    const checkMention = useCallback(() => {
      if (!enableMention) {
        if (mentionActive) cancelMention()
        return
      }
      const selection = window.getSelection()
      if (!selection || selection.rangeCount === 0) return

      const range = selection.getRangeAt(0)
      const node = range.startContainer
      if (node.nodeType !== Node.TEXT_NODE) {
        if (mentionActive) cancelMention()
        return
      }

      const text = node.textContent || ''
      const cursorPos = range.startOffset

      if (mentionActive && mentionStartRef.current) {
        if (mentionStartRef.current.node === node && cursorPos >= mentionStartRef.current.offset) {
          const query = text.slice(mentionStartRef.current.offset, cursorPos)
          if (query.includes(' ') || query.includes('\n')) {
            cancelMention()
          } else {
            onMentionChange?.({ active: true, query })
          }
        } else {
          cancelMention()
        }
        return
      }

      const textBeforeCursor = text.slice(0, cursorPos)
      const lastAtIndex = textBeforeCursor.lastIndexOf('@')
      if (lastAtIndex !== -1) {
        const charBefore = lastAtIndex > 0 ? textBeforeCursor[lastAtIndex - 1] : ' '
        if (charBefore === ' ' || charBefore === '\n' || charBefore === '\u200B' || lastAtIndex === 0) {
          const queryAfterAt = textBeforeCursor.slice(lastAtIndex + 1)
          if (!queryAfterAt.includes(' ') && !queryAfterAt.includes('\n')) {
            mentionStartRef.current = { node, offset: lastAtIndex + 1 }
            setMentionActive(true)
            onMentionChange?.({ active: true, query: queryAfterAt })
          }
        }
      }
    }, [enableMention, mentionActive, cancelMention, onMentionChange])

    const insertNodeAtCaret = useCallback((el: Node, trailingChar: string = '\u200B') => {
      const editor = editorRef.current
      if (!editor) return
      const selection = window.getSelection()
      const trailing = document.createTextNode(trailingChar)

      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0)
        if (editor.contains(range.commonAncestorContainer)) {
          range.deleteContents()
          range.insertNode(el)
          ;(el as ChildNode).after(trailing)
          range.setStartAfter(trailing)
          range.setEndAfter(trailing)
          selection.removeAllRanges()
          selection.addRange(range)
          editor.focus()
          return
        }
      }

      editor.appendChild(el)
      editor.appendChild(trailing)
      const range = document.createRange()
      range.setStartAfter(trailing)
      range.setEndAfter(trailing)
      selection?.removeAllRanges()
      selection?.addRange(range)
      editor.focus()
    }, [])

    const insertText = useCallback(
      (text: string) => {
        const editor = editorRef.current
        if (!editor) return
        cancelMention()
        const textNode = document.createTextNode(text)
        const selection = window.getSelection()
        if (selection && selection.rangeCount > 0) {
          const range = selection.getRangeAt(0)
          if (editor.contains(range.commonAncestorContainer)) {
            range.deleteContents()
            range.insertNode(textNode)
            range.setStartAfter(textNode)
            range.setEndAfter(textNode)
            selection.removeAllRanges()
            selection.addRange(range)
          } else {
            editor.appendChild(textNode)
          }
        } else {
          editor.appendChild(textNode)
        }
        editor.focus()
        onChange?.(parseContent())
      },
      [cancelMention, onChange, parseContent],
    )

    const insertFace = useCallback(
      (faceId: number) => {
        const editor = editorRef.current
        if (!editor) return
        cancelMention()

        const span = document.createElement('span')
        span.contentEditable = 'false'
        span.dataset.type = 'face'
        span.dataset.faceId = String(faceId)
        span.className = 'inline-block align-middle mx-0.5 select-all'

        const img = document.createElement('img')
        img.src = getFaceImageUrl(faceId)
        img.alt = `[${getFaceName(faceId)}]`
        img.title = getFaceName(faceId)
        img.className = 'w-6 h-6 inline-block'
        img.draggable = false
        span.appendChild(img)

        insertNodeAtCaret(span, '\u200B')
        onChange?.(parseContent())
      },
      [cancelMention, insertNodeAtCaret, onChange, parseContent],
    )

    const insertAt = useCallback(
      (target: { userId?: string; name: string; all?: boolean }) => {
        const editor = editorRef.current
        if (!editor) return

        if (mentionActive && mentionStartRef.current) {
          const { node, offset } = mentionStartRef.current
          const selection = window.getSelection()
          if (selection && selection.rangeCount > 0) {
            const range = selection.getRangeAt(0)
            try {
              const deleteRange = document.createRange()
              deleteRange.setStart(node, Math.max(0, offset - 1))
              deleteRange.setEnd(range.startContainer, range.startOffset)
              deleteRange.deleteContents()
            } catch {
              // ignore range mismatch
            }
          }
        }

        cancelMention()

        const span = document.createElement('span')
        span.contentEditable = 'false'
        span.dataset.type = 'at'
        if (target.userId) span.dataset.atUserId = target.userId
        span.dataset.atName = target.name
        if (target.all) span.dataset.atAll = 'true'
        span.className =
          'inline-block align-middle mx-0.5 px-1.5 py-0.5 bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium rounded select-all'
        span.textContent = `@${target.all ? '全体成员' : target.name}`

        insertNodeAtCaret(span, ' ')
        onChange?.(parseContent())
      },
      [mentionActive, cancelMention, insertNodeAtCaret, onChange, parseContent],
    )

    const clear = useCallback(() => {
      const editor = editorRef.current
      if (editor) {
        editor.innerHTML = ''
        cancelMention()
        onChange?.([])
      }
    }, [cancelMention, onChange])

    const focus = useCallback(() => {
      const editor = editorRef.current
      if (!editor) return
      editor.focus()
      const selection = window.getSelection()
      if (selection) {
        const range = document.createRange()
        range.selectNodeContents(editor)
        range.collapse(false)
        selection.removeAllRanges()
        selection.addRange(range)
      }
    }, [])

    const triggerMention = useCallback(() => {
      const editor = editorRef.current
      if (!editor || !enableMention) return
      editor.focus()
      const atNode = document.createTextNode('@')
      const selection = window.getSelection()
      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0)
        if (editor.contains(range.commonAncestorContainer)) {
          range.deleteContents()
          range.insertNode(atNode)
          range.setStart(atNode, 1)
          range.setEnd(atNode, 1)
          selection.removeAllRanges()
          selection.addRange(range)
        } else {
          editor.appendChild(atNode)
          const r = document.createRange()
          r.setStart(atNode, 1)
          r.setEnd(atNode, 1)
          selection.removeAllRanges()
          selection.addRange(r)
        }
      } else {
        editor.appendChild(atNode)
        const r = document.createRange()
        r.setStart(atNode, 1)
        r.setEnd(atNode, 1)
        selection?.removeAllRanges()
        selection?.addRange(r)
      }
      mentionStartRef.current = { node: atNode, offset: 1 }
      setMentionActive(true)
      onMentionChange?.({ active: true, query: '' })
      onChange?.(parseContent())
    }, [enableMention, onMentionChange, onChange, parseContent])

    useImperativeHandle(
      ref,
      () => ({
        focus,
        clear,
        insertFace,
        insertText,
        insertAt,
        triggerMention,
        getContent: parseContent,
        isEmpty,
        cancelMention,
      }),
      [
        focus,
        clear,
        insertFace,
        insertText,
        insertAt,
        triggerMention,
        parseContent,
        isEmpty,
        cancelMention,
      ],
    )

    useEffect(() => {
      const editor = editorRef.current
      if (!editor) return
      const handleBeforeInput = (e: InputEvent) => {
        if (
          e.inputType === 'insertParagraph' &&
          !lastKeyShiftRef.current &&
          !isComposingRef.current &&
          !e.isComposing &&
          !mentionActiveRef.current
        ) {
          e.preventDefault()
          const now = performance.now()
          if (now - lastEnterSentAtRef.current > 100) {
            lastEnterSentAtRef.current = now
            onEnterRef.current?.()
          }
        }
      }
      editor.addEventListener('beforeinput', handleBeforeInput)
      return () => editor.removeEventListener('beforeinput', handleBeforeInput)
    }, [])

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        lastKeyShiftRef.current = e.shiftKey
        if (mentionActive) {
          if (['ArrowUp', 'ArrowDown', 'Enter', 'Tab'].includes(e.key)) {
            return
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            cancelMention()
            return
          }
        }

        const isEnter = e.key === 'Enter' || e.keyCode === 13
        if (isEnter && !e.shiftKey && !isComposingRef.current && !e.nativeEvent.isComposing && !mentionActive) {
          e.preventDefault()
          lastEnterSentAtRef.current = performance.now()
          onEnter?.()
        }
      },
      [mentionActive, cancelMention, onEnter],
    )

    const handleKeyUp = useCallback((e: React.KeyboardEvent) => {
      lastKeyShiftRef.current = e.shiftKey
    }, [])

    const handleInput = useCallback(() => {
      checkMention()
      onChange?.(parseContent())
    }, [checkMention, onChange, parseContent])

    const handlePaste = useCallback(
      (e: React.ClipboardEvent) => {
        const items = e.clipboardData?.items
        if (items) {
          for (let i = 0; i < items.length; i++) {
            const item = items[i]
            if (item.kind === 'file') {
              const file = item.getAsFile()
              if (file) {
                e.preventDefault()
                onFileDrop?.(file)
                return
              }
            }
          }
        }

        e.preventDefault()
        const text = e.clipboardData?.getData('text/plain')
        if (text) {
          insertText(text)
        }
      },
      [onFileDrop, insertText],
    )

    const handleDragOver = useCallback(
      (e: React.DragEvent) => {
        if (disabled) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setIsDragOver(true)
      },
      [disabled],
    )

    const handleDragLeave = useCallback((e: React.DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
      setIsDragOver(false)
    }, [])

    const handleDrop = useCallback(
      (e: React.DragEvent) => {
        setIsDragOver(false)
        if (disabled) return
        e.preventDefault()
        e.stopPropagation()

        const faceData = e.dataTransfer.getData(WEBQQ_OFFICIAL_FACE_MIME)?.trim()
        if (faceData) {
          const id = Number(faceData)
          if (Number.isInteger(id) && id >= 0) {
            insertFace(id)
            return
          }
        }

        const files = e.dataTransfer.files
        if (files && files.length > 0) {
          onFileDrop?.(files[0]!)
          return
        }

        const plain = e.dataTransfer.getData('text/plain')
        if (plain) {
          insertText(plain)
        }
      },
      [disabled, insertFace, onFileDrop, insertText],
    )

    const handleClick = useCallback(() => {
      setTimeout(checkMention, 0)
    }, [checkMention])

    const handleBlur = useCallback(() => {
      setTimeout(() => {
        if (mentionActive) {
          cancelMention()
        }
      }, 180)
    }, [mentionActive, cancelMention])

    return (
      <div
        className={`relative transition-shadow ${
          isDragOver ? 'ring-2 ring-inset ring-[var(--accent-ring)] bg-[var(--accent-soft)]' : ''
        }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div
          ref={editorRef}
          contentEditable={!disabled}
          enterKeyHint="send"
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onInput={handleInput}
          onPaste={handlePaste}
          onClick={handleClick}
          onBlur={handleBlur}
          onScroll={(e) => markScrolling(e.currentTarget)}
          onCompositionStart={() => {
            isComposingRef.current = true
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false
            handleInput()
          }}
          className={`min-h-[38px] max-h-[124px] overflow-y-auto px-3 py-2 outline-none text-base md:text-sm text-theme whitespace-pre-wrap break-words webqq-official-scroll ${
            disabled ? 'opacity-50 cursor-not-allowed' : ''
          }`}
          style={{ wordBreak: 'break-word' }}
          data-placeholder={placeholder}
          suppressContentEditableWarning
        />
        <style>{`
          [data-placeholder]:empty:before {
            content: attr(data-placeholder);
            color: var(--text-hint, #9ca3af);
            pointer-events: none;
          }
        `}</style>
      </div>
    )
  },
)

RichInput.displayName = 'RichInput'
export default RichInput
