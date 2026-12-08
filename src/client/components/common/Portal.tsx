import { type ReactNode, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

/** Renders into a plugin-scoped container under body so dialogs/menus keep plugin CSS rules. */
export const Portal = ({ children }: { children: ReactNode }) => {
  const el = useRef<HTMLDivElement | null>(null)
  if (!el.current) {
    el.current = document.createElement('div')
    el.current.setAttribute('data-plugin-ui', '@luckylillia-dev/plugin-webqq-official')
  }
  useEffect(() => {
    const node = el.current!
    document.body.appendChild(node)
    return () => {
      document.body.removeChild(node)
    }
  }, [])
  return createPortal(children, el.current)
}

export default Portal
