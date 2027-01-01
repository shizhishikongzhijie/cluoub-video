import { useEffect, useRef, useState } from 'react'

import type { PlayerInstance } from '../core/types'

export interface GestureFeedback {
    type: 'seek' | 'volume'
    text: string
    // volume 进度 0-1，用于绘制进度提示；seek 不使用
    progress?: number
}

const DRAG_THRESHOLD = 10
const SEEK_PER_PX = 0.15 // 每像素横向位移对应的秒数
const VOLUME_PER_PX = 1 / 200 // 每像素纵向位移对应的音量变化
const DOUBLE_TAP_DELAY = 300 // 双击判定窗口(ms)
const DOUBLE_TAP_SEEK = 10 // 双击两侧快进/退秒数

type Direction = 'none' | 'horizontal' | 'vertical'

/**
 * 移动端触摸手势。
 * - 横向滑动：拖动进度（松手后 seek）
 * - 纵向滑动：普通页面滚动，全屏调整音量
 * - 双击屏幕左/右侧：快退 / 快进 10s
 *
 * 返回 feedback 供 UI 层渲染浮层提示。
 */
export const useTouchGestures = (player: PlayerInstance, fullscreen: boolean, onTap: () => void) => {
    const surface = useRef<HTMLDivElement>(null)
    const [feedback, showFeedback] = useState<GestureFeedback | null>(null)
    useEffect(() => {
        if (!feedback) return
        const timer = setTimeout(() => showFeedback(null), 600)
        return () => clearTimeout(timer)
    }, [feedback])
    const tap = useRef(onTap)
    useEffect(() => {
        tap.current = onTap
    }, [onTap])

    useEffect(() => {
        // 仅监听画面，控制栏、弹幕输入和插件上的触摸由各自控件处理。
        const el = surface.current!
        let pendingTap: { timer: ReturnType<typeof setTimeout>; left: boolean } | null = null

        let startX = 0
        let startY = 0
        let startTime = 0 // 手势开始时的播放时间
        let startVolume = 1
        let direction: Direction = 'none'
        let pendingSeek: number | null = null
        let tracking = false

        const cancelTap = () => {
            if (pendingTap) clearTimeout(pendingTap.timer)
            pendingTap = null
        }
        const cancel = () => {
            tracking = false
            cancelTap()
        }

        const onTouchStart = (e: TouchEvent) => {
            if (e.touches.length !== 1) return cancel()
            const t = e.touches[0]
            startX = t.clientX
            startY = t.clientY
            direction = 'none'
            pendingSeek = null
            tracking = true
            const s = player.store.getState()
            startTime = s.currentTime
            startVolume = s.isMuted ? 0 : s.volume
        }

        const onTouchMove = (e: TouchEvent) => {
            if (!tracking || e.touches.length !== 1) return cancel()
            const t = e.touches[0]
            const dx = t.clientX - startX
            const dy = t.clientY - startY

            // 首次确定主方向
            if (direction === 'none') {
                if (Math.max(Math.abs(dx), Math.abs(dy)) <= DRAG_THRESHOLD) return
                cancelTap()
                direction = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical'
                if (direction === 'vertical' && !fullscreen) return cancel()
            }

            if (e.cancelable) e.preventDefault()
            const { duration } = player.store.getState()

            if (direction === 'horizontal') {
                if (!Number.isFinite(duration) || duration <= 0) return
                const target = Math.max(0, Math.min(duration, startTime + dx * SEEK_PER_PX))
                pendingSeek = target
                const delta = target - startTime
                const sign = delta >= 0 ? '+' : '-'
                showFeedback({ type: 'seek', text: `${sign}${Math.abs(Math.round(delta))}s` })
            } else if (direction === 'vertical') {
                // 上滑增大音量（dy 为负）
                const next = Math.max(0, Math.min(1, startVolume - dy * VOLUME_PER_PX))
                player.setVolume(next)
                showFeedback({ type: 'volume', text: `音量 ${Math.round(next * 100)}%`, progress: next })
            }
        }

        const onTouchEnd = (e: TouchEvent) => {
            if (!tracking || e.touches.length) return cancel()
            tracking = false
            // 阻止同一触摸再合成鼠标 click / dblclick，误切播放或退出全屏。
            if (e.cancelable) e.preventDefault()
            if (direction !== 'none') {
                if (pendingSeek !== null) player.seek(pendingSeek)
                return
            }
            const rect = el.getBoundingClientRect()
            const left = startX - rect.left < rect.width / 2
            if (pendingTap?.left === left) {
                cancelTap()
                const { currentTime, duration } = player.store.getState()
                if (!Number.isFinite(duration) || duration <= 0) return
                const delta = left ? -DOUBLE_TAP_SEEK : DOUBLE_TAP_SEEK
                const target = Math.max(0, Math.min(duration, currentTime + delta))
                player.seek(target)
                showFeedback({
                    type: 'seek',
                    text: target === 0 ? '已到开头' : target === duration ? '已到结尾' : left ? '-10s' : '+10s'
                })
                return
            }
            cancelTap()
            pendingTap = {
                left,
                timer: setTimeout(() => {
                    pendingTap = null
                    tap.current()
                }, DOUBLE_TAP_DELAY)
            }
        }

        // passive:false 以便 horizontal/vertical 手势可 preventDefault 阻止页面滚动
        el.addEventListener('touchstart', onTouchStart, { passive: true })
        el.addEventListener('touchmove', onTouchMove, { passive: false })
        el.addEventListener('touchend', onTouchEnd, { passive: false })
        el.addEventListener('touchcancel', cancel)

        return () => {
            el.removeEventListener('touchstart', onTouchStart)
            el.removeEventListener('touchmove', onTouchMove)
            el.removeEventListener('touchend', onTouchEnd)
            el.removeEventListener('touchcancel', cancel)
            cancel()
        }
    }, [player, fullscreen])

    return { feedback, surface }
}
