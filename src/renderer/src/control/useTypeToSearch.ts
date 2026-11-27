import { useEffect, useRef, type RefObject } from 'react'

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))

/**
 * EasyWorship style: when nothing else has the keyboard, typing a letter or digit jumps into the search box
 * and starts a new search with that character (the old text is replaced). Arrow keys, Space etc. keep
 * working the live slides.
 */
export function useTypeToSearch(input: RefObject<HTMLInputElement | null>, start: (text: string) => void): void {
  const startRef = useRef(start)
  startRef.current = start
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (isTyping(e.target) || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || !/[\p{L}\p{N}]/u.test(e.key)) return
      const box = input.current
      if (!box) return
      e.preventDefault()
      e.stopPropagation()
      startRef.current(e.key)
      box.focus()
      // Caret after the new character once React has put it in the box.
      requestAnimationFrame(() => box.setSelectionRange(box.value.length, box.value.length))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [input])
}
