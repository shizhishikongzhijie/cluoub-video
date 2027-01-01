import React, { useCallback, useEffect, useRef, useState } from 'react'

import { usePlayerIcons } from '../react/context'
import styles from '../styles/progress.module.scss'
import { createVideoThumbnailGrabber, type VideoThumbnailGrabber } from '../thumbnail/videoThumbnails'
import type { ThumbnailConfig } from '../types'
import { formatTime } from '../utils/time'

interface ProgressProps {
    progress: number // 当前进度 0-100
    buffered?: number // 缓冲进度 0-100（最后一段末尾，向后兼容）
    bufferedRanges?: { start: number; end: number }[] // 多段缓冲区间
    duration: number // 总时长 (秒)

    // 缩略图配置 (可选)：sprite 雪碧图 / video 视频抽帧
    thumbnail?: ThumbnailConfig
    /** 当前播放源（video 抽帧模式使用，缺省回退到 thumbnail.source） */
    source?: string

    onSeek: (time: number) => void
    onProgressChange?: (percent: number) => void // 拖拽时的回调
}

// 视频抽帧的节流间隔（毫秒）：seek 网络开销大，避免悬停时高频请求
const VIDEO_THUMB_THROTTLE = 300

// 百分比反算会令 29 秒变成 28.999999999999996，避免时间标签与差值相差一秒。
const timelineSecond = (seconds: number) => Math.floor(seconds + 1e-8)

const Progress: React.FC<ProgressProps> = ({
    progress,
    buffered = 0,
    bufferedRanges,
    duration,
    thumbnail,
    source,
    onSeek,
    onProgressChange
}) => {
    const { progressThumbIcon } = usePlayerIcons()
    const containerRef = useRef<HTMLDivElement>(null)
    const activePointer = useRef<number | null>(null)
    const [preview, setPreview] = useState<{ ratio: number; width: number; dragging: boolean } | null>(null)
    const canSeek = Number.isFinite(duration) && duration > 0
    const hoverProgress = (preview?.ratio ?? 0) * 100
    const hoverTime = canSeek ? (preview?.ratio ?? 0) * duration : 0
    const localProgress = preview?.dragging ? hoverProgress : progress
    const targetSecond = timelineSecond(hoverTime)
    const delta = targetSecond - timelineSecond((progress / 100) * duration)

    // 视频抽帧模式状态
    const grabberRef = useRef<VideoThumbnailGrabber | null>(null)
    const lastThumbReqRef = useRef(-Infinity)
    const [frame, setFrame] = useState<{ second: number; url: string | null } | null>(null)
    const thumbSource = thumbnail?.type === 'video' ? (thumbnail.source ?? source) : undefined
    const thumbSecond = preview && canSeek ? targetSecond : null
    const videoThumbUrl = frame?.second === thumbSecond ? frame.url : null

    // 单张缩略图尺寸（用于预览框与雪碧图偏移计算）
    const THUMB_W = 160
    const THUMB_H = 90

    // 根据 hoverTime 计算雪碧图背景定位
    const getThumbnailStyle = (): React.CSSProperties | undefined => {
        if (!thumbnail || thumbnail.type === 'video') return undefined
        const { url, cols, rows, interval } = thumbnail
        const total = cols * rows
        // 当前时间落在第几张
        const index = Math.min(total - 1, Math.max(0, Math.floor(hoverTime / interval)))
        const col = index % cols
        const row = Math.floor(index / cols)
        return {
            width: THUMB_W,
            height: THUMB_H,
            backgroundImage: `url(${url})`,
            backgroundSize: `${cols * THUMB_W}px ${rows * THUMB_H}px`,
            backgroundPosition: `-${col * THUMB_W}px -${row * THUMB_H}px`
        }
    }

    useEffect(() => {
        lastThumbReqRef.current = -Infinity
        setFrame(null)
        return () => {
            grabberRef.current?.dispose()
            grabberRef.current = null
        }
    }, [thumbSource])

    // 首次悬停再加载视频，快速划过时只补取最后停留的一帧。
    useEffect(() => {
        if (!thumbSource || thumbSecond === null) return
        let active = true
        const capture = () => {
            const grabber = (grabberRef.current ??= createVideoThumbnailGrabber(thumbSource))
            lastThumbReqRef.current = Date.now()
            grabber.getFrame(thumbSecond).then((url) => {
                if (active) setFrame({ second: thumbSecond, url })
            })
        }
        const remaining = lastThumbReqRef.current + VIDEO_THUMB_THROTTLE - Date.now()
        const timer = remaining > 0 ? window.setTimeout(capture, remaining) : undefined
        if (timer === undefined) capture()
        return () => {
            active = false
            window.clearTimeout(timer)
        }
    }, [thumbSource, thumbSecond])

    const cancelSeek = useCallback(() => {
        const pointerId = activePointer.current
        activePointer.current = null
        const bar = containerRef.current
        if (pointerId !== null && bar?.hasPointerCapture(pointerId)) bar.releasePointerCapture(pointerId)
        setPreview(null)
    }, [])

    useEffect(() => {
        const bar = containerRef.current
        if (!bar) return
        // 同一触摸不能再触发播放器容器上的滑动跳转或双击跳转。
        const ownTouch = (event: TouchEvent) => event.stopPropagation()
        const touchEvents = ['touchstart', 'touchmove', 'touchend'] as const
        for (const name of touchEvents) bar.addEventListener(name, ownTouch, { passive: true })
        const visibility = () => {
            if (document.hidden) cancelSeek()
        }
        window.addEventListener('blur', cancelSeek)
        document.addEventListener('visibilitychange', visibility)
        return () => {
            for (const name of touchEvents) bar.removeEventListener(name, ownTouch)
            window.removeEventListener('blur', cancelSeek)
            document.removeEventListener('visibilitychange', visibility)
            cancelSeek()
        }
    }, [cancelSeek, source, canSeek])

    const position = (event: React.PointerEvent<HTMLDivElement>) => {
        const { width, left } = event.currentTarget.getBoundingClientRect()
        if (!canSeek || width <= 0) return
        return { width, ratio: Math.max(0, Math.min((event.clientX - left) / width, 1)) }
    }

    const updatePreview = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!event.isPrimary) return
        const dragging = activePointer.current !== null
        if (dragging ? activePointer.current !== event.pointerId : event.pointerType === 'touch') return
        const point = position(event)
        if (!point) return
        setPreview({ ...point, dragging })
        if (dragging) onProgressChange?.(point.ratio * 100)
    }

    const startSeek = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!canSeek || !event.isPrimary || event.button !== 0 || activePointer.current !== null) return
        event.currentTarget.setPointerCapture(event.pointerId)
        activePointer.current = event.pointerId
        updatePreview(event)
    }

    const finishSeek = (event: React.PointerEvent<HTMLDivElement>) => {
        if (activePointer.current !== event.pointerId) return
        const point = position(event)
        cancelSeek()
        if (point && event.isPrimary && event.button === 0) onSeek(point.ratio * duration)
    }

    const cancelPointer = (event: React.PointerEvent<HTMLDivElement>) => {
        if (activePointer.current === event.pointerId) cancelSeek()
    }

    // 键盘操作：左右方向键 ±5s，Home/End 跳转首尾
    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Escape' && activePointer.current !== null) cancelSeek()
        if (
            !canSeek ||
            activePointer.current !== null ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            e.nativeEvent.isComposing
        )
            return
        const current = (localProgress / 100) * duration
        let next: number | null = null
        switch (e.key) {
            case 'ArrowRight':
                next = Math.min(duration, current + 5)
                break
            case 'ArrowLeft':
                next = Math.max(0, current - 5)
                break
            case 'Home':
                next = 0
                break
            case 'End':
                next = duration
                break
            default:
                return
        }
        e.preventDefault()
        onSeek(next)
    }

    const currentTime = canSeek ? (localProgress / 100) * duration : 0

    // 缩略图浮窗视口内钳位：左边缘限制在容器内，并让三角箭头始终指向悬停位置
    const containerW = preview?.width ?? 0
    const hoverX = (preview?.ratio ?? 0) * containerW
    const tooltipW = Math.min(containerW, thumbnail || duration >= 3600 ? THUMB_W + 14 : 138)
    const tooltipLeft = Math.max(0, Math.min(hoverX - tooltipW / 2, containerW - tooltipW))
    const arrowSafeMin = 13 // 8px 圆角 + 5px 箭头半宽
    const tooltipArrowLeft = Math.min(
        Math.max(hoverX - tooltipLeft, arrowSafeMin),
        Math.max(tooltipW - arrowSafeMin, arrowSafeMin)
    )

    return (
        <div
            className={styles.container}
            ref={containerRef}
            role="slider"
            tabIndex={0}
            aria-label="进度条"
            aria-valuemin={0}
            aria-valuemax={canSeek ? Math.round(duration) : 0}
            aria-valuenow={Math.round(currentTime)}
            aria-valuetext={
                canSeek ? `${formatTime(timelineSecond(currentTime))} / ${formatTime(duration)}` : '暂无可用时长'
            }
            onKeyDown={handleKeyDown}
            data-seeking={preview?.dragging || undefined}
            aria-disabled={!canSeek}
            onPointerEnter={updatePreview}
            onPointerMove={updatePreview}
            onPointerLeave={() => {
                if (activePointer.current === null) setPreview(null)
            }}
            onPointerDown={startSeek}
            onPointerUp={finishSeek}
            onPointerCancel={cancelPointer}
            onLostPointerCapture={cancelPointer}
            onBlur={cancelSeek}
        >
            <div className={styles.track}>
                {/* 缓冲进度：有多段区间时分段渲染，否则回退到单段 */}
                {bufferedRanges && bufferedRanges.length > 0 ? (
                    bufferedRanges.map((r, i) => (
                        <div
                            key={i}
                            className={styles.buffered}
                            style={{ left: `${r.start}%`, width: `${Math.max(0, r.end - r.start)}%` }}
                        />
                    ))
                ) : (
                    <div className={styles.buffered} style={{ width: `${buffered}%` }} />
                )}

                {/* 幽灵进度 (Hover) */}
                <div
                    className={styles.hoverTrack}
                    style={{
                        width: `${hoverProgress}%`,
                        opacity: preview && !preview.dragging ? 1 : 0
                    }}
                />

                {/* 当前播放进度 */}
                <div className={styles.played} style={{ width: `${localProgress}%` }}>
                    <div className={styles.thumb} aria-hidden="true">
                        {progressThumbIcon}
                    </div>
                </div>
            </div>

            {/* 缩略图 Tooltip（浮窗位置与三角箭头均在视口内计算） */}
            {preview && canSeek && (
                <div className={styles.tooltip} style={{ left: tooltipLeft, width: tooltipW }}>
                    {thumbnail &&
                        (thumbnail.type === 'video' ? (
                            videoThumbUrl && <img className={styles.thumbnailImg} src={videoThumbUrl} alt="" />
                        ) : (
                            <div className={styles.thumbnailBox} style={getThumbnailStyle()} />
                        ))}
                    <div className={styles.timeLabel}>{formatTime(targetSecond)}</div>
                    {delta !== 0 && (
                        <span className={styles.delta}>
                            {delta > 0 ? '快进' : '快退'} {formatTime(Math.abs(delta))}
                        </span>
                    )}
                    <div className={styles.tooltipArrow} style={{ left: tooltipArrowLeft }} />
                </div>
            )}
        </div>
    )
}

export default Progress
