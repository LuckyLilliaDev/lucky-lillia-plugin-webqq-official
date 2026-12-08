const scrollTimers = new WeakMap<HTMLElement, number>()

/**
 * 标记容器正在滚动，配合 `.webqq-official-scroll.is-scrolling` 实现桌面端滚动时显示、静止后自动隐藏。
 */
export function markScrolling(el: HTMLElement | null, hideDelayMs = 700): void {
  if (!el) return
  el.classList.add('is-scrolling')
  const prev = scrollTimers.get(el)
  if (prev !== undefined) {
    window.clearTimeout(prev)
  }
  const timer = window.setTimeout(() => {
    el.classList.remove('is-scrolling')
    scrollTimers.delete(el)
  }, hideDelayMs)
  scrollTimers.set(el, timer)
}
