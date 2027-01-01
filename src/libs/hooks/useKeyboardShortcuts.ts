import { useEffect, useRef, useState } from 'react'

import type { PlayerInstance } from '../core/types'

/**
 * 播放器键盘快捷键。
 * 普通快捷键需要播放器焦点。只有左右方向键允许鼠标悬停时操作。
 * - Space / K：播放/暂停
 * - ← / →：快退 / 快进 5s
 * - ↑ / ↓：音量 +/- 10%
 * - M：静音切换
 * - F：全屏切换
 */
export const useKeyboardShortcuts = (
    containerRef: React.RefObject<HTMLElement | null>,
    player: PlayerInstance,
    wake: () => void,
    toggleFullscreen?: () => void,
    touch?: React.RefObject<boolean>
) => {
    const hovered = useRef(false)
    const [seekHint, setSeekHint] = useState('')
    const hintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    useEffect(() => () => clearTimeout(hintTimer.current), [])

    useEffect(() => {
        const el = containerRef.current
        if (!el) return
        const doc = el.ownerDocument
        const enter = () => {
            hovered.current = true
        }
        const leave = () => {
            hovered.current = false
        }

        const SEEK_STEP = 5
        const VOLUME_STEP = 0.1

        const handler = (e: KeyboardEvent) => {
            if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return
            const seek = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
            if (seek && (e.shiftKey || el.querySelector('[aria-expanded="true"], [data-seeking="true"]'))) return
            if (!(e.target instanceof Node) || !el.contains(e.target)) {
                // No key stealing from a different player, a focused form, or another page widget.
                if (!seek || touch?.current || !hovered.current || doc.activeElement !== doc.body) return
                if (e.target !== doc && e.target !== doc.body && e.target !== doc.documentElement) return
                if (doc.getSelection()?.isCollapsed === false || doc.querySelector('dialog[open], [aria-modal="true"]'))
                    return
            }
            if (
                e.target instanceof Element &&
                e.target.closest(
                    'button, input, select, textarea, a[href], [contenteditable], [role="slider"], [role="menu"], [role="textbox"], [role="listbox"]'
                )
            )
                return
            const { duration, volume } = player.store.getState()

            switch (e.key) {
                case ' ':
                case 'k':
                case 'K':
                    e.preventDefault()
                    player.togglePlay()
                    break
                case 'ArrowLeft':
                case 'ArrowRight': {
                    if (!Number.isFinite(duration) || duration <= 0) return
                    const time = player.video.currentTime
                    const next = Math.max(
                        0,
                        Math.min(duration, time + (e.key === 'ArrowLeft' ? -SEEK_STEP : SEEK_STEP))
                    )
                    e.preventDefault()
                    player.seek(next)
                    setSeekHint(
                        next === 0
                            ? '已到开头'
                            : next === duration
                              ? '已到结尾'
                              : next > time
                                ? '快进 5 秒'
                                : '快退 5 秒'
                    )
                    clearTimeout(hintTimer.current)
                    hintTimer.current = setTimeout(() => setSeekHint(''), 700)
                    break
                }
                case 'ArrowUp':
                    e.preventDefault()
                    player.setVolume(Math.min(1, volume + VOLUME_STEP))
                    break
                case 'ArrowDown':
                    e.preventDefault()
                    player.setVolume(Math.max(0, volume - VOLUME_STEP))
                    break
                case 'm':
                case 'M':
                    e.preventDefault()
                    player.toggleMute()
                    break
                case 'f':
                case 'F':
                    e.preventDefault()
                    if (toggleFullscreen) toggleFullscreen()
                    else player.toggleFullscreen()
                    break
                default:
                    return
            }
            wake()
        }

        el.addEventListener('mouseenter', enter)
        el.addEventListener('mouseleave', leave)
        doc.addEventListener('keydown', handler)
        return () => {
            el.removeEventListener('mouseenter', enter)
            el.removeEventListener('mouseleave', leave)
            doc.removeEventListener('keydown', handler)
        }
    }, [containerRef, player, wake, toggleFullscreen, touch])
    return seekHint
}
