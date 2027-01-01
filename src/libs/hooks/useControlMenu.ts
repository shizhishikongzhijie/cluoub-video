import { type FocusEvent, type KeyboardEvent, type MouseEvent, useCallback, useEffect, useRef, useState } from 'react'

/** Hover opens a preview. Keyboard activation moves focus into the menu. */
export function useControlMenu() {
    const [open, setOpen] = useState(false)
    const root = useRef<HTMLDivElement>(null)
    const trigger = useRef<HTMLButtonElement>(null)
    const touch = useRef(false)
    const focusTarget = useRef<'selected' | 'last' | null>(null)
    const items = useCallback(
        () =>
            Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role="menu"] button:not(:disabled)') ?? []),
        []
    )

    const focusItem = useCallback(() => {
        const buttons = items()
        const selected = buttons.find((button) => button.getAttribute('aria-checked') === 'true')
        const target = focusTarget.current === 'last' ? buttons.at(-1) : (selected ?? buttons[0])
        target?.focus()
        focusTarget.current = null
    }, [items])
    useEffect(() => {
        if (open && focusTarget.current) focusItem()
    }, [open, focusItem])
    useEffect(() => {
        if (!open) return
        const menu = root.current!
        // 触摸画面不会产生 mouseleave，部分浏览器点击按钮也不会转移焦点。
        const outside = (event: PointerEvent) => {
            if (event.pointerType === 'touch' && !menu.contains(event.target as Node)) setOpen(false)
        }
        menu.ownerDocument.addEventListener('pointerdown', outside, true)
        return () => menu.ownerDocument.removeEventListener('pointerdown', outside, true)
    }, [open])

    const enter = (last = false) => {
        focusTarget.current = last ? 'last' : 'selected'
        if (open) focusItem()
        else setOpen(true)
    }
    const close = () => {
        setOpen(false)
        trigger.current?.focus({ preventScroll: true })
    }
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const key = event.key
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
        if (open && key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            close()
            return
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return
        event.preventDefault()
        if (event.target === trigger.current) return enter(key === 'ArrowUp' || key === 'End')
        const buttons = items()
        const index = buttons.findIndex((button) => button === event.target)
        if (index < 0) return
        const next = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1 : index + (key === 'ArrowDown' ? 1 : -1)
        buttons[(next + buttons.length) % buttons.length].focus()
    }
    return {
        open,
        close,
        wrapper: {
            ref: root,
            onKeyDown,
            onPointerEnter: (event: React.PointerEvent) => {
                touch.current = event.pointerType === 'touch'
            },
            onMouseEnter: () => {
                if (!touch.current) setOpen(true)
            },
            onMouseLeave: () => {
                if (!root.current?.querySelector('[role="menu"] :focus-visible')) setOpen(false)
            },
            onBlur: (event: FocusEvent<HTMLDivElement>) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
            }
        },
        button: {
            ref: trigger,
            'aria-expanded': open,
            onClick: (event: MouseEvent<HTMLButtonElement>) => {
                if (!event.detail) enter()
                else if (touch.current) setOpen(!open)
                else setOpen(true)
            }
        }
    }
}
