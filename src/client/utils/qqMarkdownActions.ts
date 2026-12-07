import type { QQInline } from './qqMarkdown'

export interface MarkdownMessageRef {
  msgId: string
  channelId: string
  scope?: string
}

export interface MarkdownSessionRef {
  channelId: string
  scope?: string
}

export function messageInSession(
  message: MarkdownMessageRef | undefined,
  session: MarkdownSessionRef | null,
): boolean {
  if (!message || !session) return false
  return message.channelId === session.channelId
}

export function commandUnavailable(
  command: QQInline,
  message: MarkdownMessageRef | undefined,
  session: MarkdownSessionRef | null,
): string | undefined {
  if (command.kind !== 'command' || !command.text?.trim() || !['input', 'enter'].includes(command.action || '')) {
    return '无效指令'
  }
  if (Array.from(command.text).length > 100) return '指令超过 100 字符'
  if (!messageInSession(message, session)) return '请在消息所属会话中使用'
  return undefined
}

export async function executeQQCommand<M extends MarkdownMessageRef>(
  command: QQInline,
  message: M,
  target: {
    session: MarkdownSessionRef | null
    insertText: (text: string) => void
    reply: (message: M) => void
    sendText: (text: string) => Promise<boolean>
  },
): Promise<void> {
  const unavailable = commandUnavailable(command, message, target.session)
  if (unavailable) throw new Error(unavailable)
  if (command.action === 'input') {
    target.insertText(command.text!)
    if (command.reference) target.reply(message)
  } else if (!await target.sendText(command.text!)) {
    throw new Error('发送失败，请重试')
  }
}
