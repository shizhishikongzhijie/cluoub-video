import classNames from 'classnames'
import type { CSSProperties, PointerEvent, RefObject } from 'react'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useStore } from 'zustand'

import { Controls } from './Controls'
import type { PlayerInstance } from './core/types' // 引入类型
// 引入类型
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { usePlayer } from './hooks/usePlayer'
import { useTouchGestures } from './hooks/useTouchGestures'
import { Layers } from './Layers'
import { getLegacyDanmuApi } from './plugins/danmu/state'
import {
    createPlayerViewStore,
    PlayerProvider,
    PlayerRoot,
    PlayerSlotContribution,
    usePlayerViewState,
    usePlayerViewStore,
    useSlotContributions
} from './react/context'
import controlsStyles from './styles/controls.module.scss'
import styles from './styles/player.module.scss'
import type { CluoubVideoProps, VideoRef } from './types'

const CONTROL_IDLE_MS = 2500

function useControlVisibility(isPlaying: boolean, containerRef: RefObject<HTMLDivElement | null>) {
    const layer = useRef<HTMLDivElement>(null)
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const [overControls, setOverControls] = useState(false)
    const [keyboardFocus, setKeyboardFocus] = useState(false)
    const [interacting, setInteracting] = useState(false)
    const pinned = !isPlaying || overControls || keyboardFocus || interacting
    const viewStore = usePlayerViewStore()
    const visible = usePlayerViewState((state) => state.controlsVisible)

    // A menu or a captured progress drag can outlive the pointer's visit to the controls.
    useEffect(() => {
        const node = layer.current!
        let active = false
        const update = () => {
            const next = !!node.querySelector('[aria-expanded="true"], [data-seeking="true"]')
            if (active === next) return
            active = next
            setInteracting(next)
        }
        const observer = new MutationObserver(update)
        observer.observe(node, { subtree: true, attributeFilter: ['aria-expanded', 'data-seeking'], childList: true })
        update()
        return () => observer.disconnect()
    }, [])

    useEffect(() => {
        const root = containerRef.current!
        const focus = (event: FocusEvent) => {
            setKeyboardFocus(event.target instanceof Element && event.target.matches(':focus-visible'))
        }
        const keyboard = () => setKeyboardFocus(true)
        const blur = () => setKeyboardFocus(false)
        root.addEventListener('focusin', focus)
        root.addEventListener('keydown', keyboard)
        root.addEventListener('focusout', blur)
        return () => {
            root.removeEventListener('focusin', focus)
            root.removeEventListener('keydown', keyboard)
            root.removeEventListener('focusout', blur)
        }
    }, [containerRef])

    const hide = useCallback(() => {
        clearTimeout(timer.current)
        if (!pinned) viewStore.setState({ controlsVisible: false })
    }, [pinned, viewStore])
    const wake = useCallback(() => {
        clearTimeout(timer.current)
        if (!viewStore.getState().controlsVisible) viewStore.setState({ controlsVisible: true })
        if (!pinned) timer.current = setTimeout(hide, CONTROL_IDLE_MS)
    }, [hide, pinned, viewStore])
    useEffect(() => {
        wake()
        return () => clearTimeout(timer.current)
    }, [wake])

    const touch = useRef(false)
    const startTouch = () => {
        touch.current = true
        setKeyboardFocus(false)
        setOverControls(false)
    }
    const trackPointer = (event: PointerEvent) => {
        touch.current = event.pointerType === 'touch'
    }
    return { layer, wake, hide, visible: pinned || visible, setOverControls, touch, startTouch, trackPointer }
}

// --- 子组件：PlayerUI (只有当 player 存在时才渲染) ---
const PlayerUI = ({
    player,
    containerRef,
    fullscreen,
    controls,
    thumbnail
}: {
    player: PlayerInstance
    containerRef: RefObject<HTMLDivElement | null>
    fullscreen: CluoubVideoProps['fullscreen']
    controls: CluoubVideoProps['controls']
    thumbnail: CluoubVideoProps['thumbnail']
}) => {
    // 现在这里可以放心使用 useStore 了，因为 player 肯定不为 null
    const isPlaying = useStore(player.store, (s) => s.isPlaying)
    const isWaiting = useStore(player.store, (s) => s.isWaiting)
    const { layer, wake, hide, visible, setOverControls, touch, startTouch, trackPointer } = useControlVisibility(
        isPlaying,
        containerRef
    )
    const nativeFullscreen = useStore(player.store, (s) => s.isFullscreen)
    const isFullscreen = fullscreen?.active ?? nativeFullscreen
    const seekHint = useKeyboardShortcuts(containerRef, player, wake, fullscreen?.toggle, touch)
    const { feedback, surface } = useTouchGestures(player, isFullscreen, () => {
        if (!isPlaying) player.togglePlay()
        else if (visible) hide()
        else wake()
    })

    return (
        <div
            className={classNames(styles.playerRoot, {
                [styles.hideCursor]: !visible
            })}
            data-controls-visible={visible}
            data-fullscreen={isFullscreen || undefined}
            onTouchStartCapture={startTouch}
            onPointerOverCapture={trackPointer}
            onPointerDownCapture={trackPointer}
            onPointerMoveCapture={trackPointer}
            onMouseEnter={() => {
                if (!touch.current) wake()
            }}
            onMouseMove={() => {
                if (!touch.current) wake()
            }}
            onMouseLeave={() => {
                if (!touch.current) hide()
            }}
        >
            {/* 点击播放/暂停、双击全屏的交互热区（位于视频之上、控制栏之下） */}
            <div
                ref={surface}
                className={styles.clickCatcher}
                style={{ touchAction: isFullscreen ? 'none' : 'pan-y pinch-zoom' }}
                onClick={() => {
                    if (!touch.current) player.togglePlay()
                }}
                onDoubleClick={() => {
                    if (!touch.current) (fullscreen?.toggle ?? player.toggleFullscreen)()
                }}
            />

            {/* 缓冲 Loading 指示 */}
            {isWaiting && (
                <div className={styles.loadingOverlay}>
                    <div className={styles.spinner} />
                </div>
            )}

            {/* 手势反馈浮层 */}
            {(feedback || seekHint) && (
                <div className={styles.gestureFeedback} role="status">
                    <span>{feedback?.text ?? seekHint}</span>
                    {feedback?.type === 'volume' && feedback.progress != null && (
                        <div className={styles.gestureBar}>
                            <div className={styles.gestureBarFill} style={{ width: `${feedback.progress * 100}%` }} />
                        </div>
                    )}
                </div>
            )}

            {/* 插件层 (弹幕等) */}
            <Layers />

            {/* 控制栏层 */}
            <div
                ref={layer}
                className={classNames(controlsStyles.controlsLayer, {
                    [controlsStyles.visible]: visible
                })}
                onMouseEnter={() => {
                    if (!touch.current) setOverControls(true)
                }}
                onMouseLeave={() => setOverControls(false)}
            >
                <Controls player={player} controls={controls} thumbnail={thumbnail} fullscreen={fullscreen} />
            </div>
        </div>
    )
}

const DefaultBelowSlots = () => {
    const contributions = useSlotContributions('below')
    if (!contributions.length) return null
    return (
        <div className={styles.belowSlots}>
            {contributions.map((contribution) => (
                <PlayerSlotContribution key={contribution.id} contribution={contribution} />
            ))}
        </div>
    )
}

// --- 主组件 ---
export const CluoubVideo = forwardRef<VideoRef, CluoubVideoProps>((props, ref) => {
    const containerRef = useRef<HTMLDivElement>(null)
    const [viewStore] = useState(createPlayerViewStore)

    // 1. 初始化 Headless Core；DOM 挂载由 PlayerRoot 负责。
    const { customIcons, fullscreen, ...playerProps } = props
    const toggleFullscreen = fullscreen?.toggle
    const player = usePlayer(playerProps)

    // 2. 默认视图状态属于 React 层，不进入 Headless Core 的媒体状态。
    const screenMode = useStore(viewStore, (state) => state.screenMode)

    // 3. 暴露命令式 API
    useImperativeHandle(
        ref,
        () => ({
            play: () => player?.play(),
            pause: () => player?.pause(),
            togglePlay: () => player?.togglePlay(),
            seek: (time: number) => player?.seek(time),
            setVolume: (vol: number) => player?.setVolume(vol),
            toggleMute: () => player?.toggleMute(),
            toggleFullscreen: () => {
                if (toggleFullscreen) toggleFullscreen()
                else player?.toggleFullscreen()
            },
            setPlaybackRate: (rate: number) => player?.setPlaybackRate(rate),
            togglePip: () => player?.togglePip() ?? Promise.resolve(),
            setScreenMode: (screenMode) => viewStore.setState({ screenMode }),
            toggleScreenMode: () =>
                viewStore.setState((state) => ({
                    screenMode:
                        state.screenMode === 'normal' ? 'wide' : state.screenMode === 'wide' ? 'small' : 'normal'
                })),
            playIndex: (index: number) => player?.playIndex(index),
            next: () => player?.next(),
            prev: () => player?.prev(),
            selectQuality: (key: string) => player?.selectQuality(key),
            captureFrame: (options?: { type?: string; quality?: number }) => player?.captureFrame(options) ?? null,
            captureFrames: (options?: { count?: number; intervalMs?: number; type?: string }) =>
                player?.captureFrames(options) ?? Promise.resolve([]),
            captureComposite: (options?: { type?: string; quality?: number }) =>
                player?.captureComposite(options) ?? Promise.resolve(null),
            getVideoElement: () => player?.video ?? null,
            getPlayer: () => player,
            getDanmu: () => (player ? getLegacyDanmuApi(player) : undefined)
        }),
        [player, viewStore, toggleFullscreen]
    )

    // 4. 将尺寸/比例等 props 应用到容器
    const { width, height, aspectRatio, themeColor } = props
    const containerStyle: CSSProperties = {
        width: typeof width === 'number' ? `${width}px` : width,
        height: typeof height === 'number' ? `${height}px` : height,
        minWidth: screenMode === 'small' ? 'min(100%, 520px)' : undefined,
        // aspectRatio 支持 '16:9' 写法，转换为 CSS 的 '16 / 9'
        aspectRatio: aspectRatio ? aspectRatio.replace(':', ' / ') : undefined,
        ...(themeColor
            ? ({
                  '--cluoub-accent': themeColor,
                  '--theme-color': themeColor
              } as CSSProperties)
            : {})
    }

    if (!player) {
        return (
            <div className={styles.videoContainer} style={containerStyle} aria-busy="true">
                <div className={styles.skeleton}>Loading...</div>
            </div>
        )
    }

    return (
        <PlayerProvider player={player} viewStore={viewStore} customIcons={customIcons}>
            <>
                <PlayerRoot
                    ref={containerRef}
                    className={classNames(styles.videoContainer, {
                        [styles.screenWide]: screenMode === 'wide',
                        [styles.screenSmall]: screenMode === 'small'
                    })}
                    style={containerStyle}
                    tabIndex={0}
                    role="group"
                    aria-label="视频播放器，左右方向键快退或快进 5 秒"
                    aria-keyshortcuts="ArrowLeft ArrowRight"
                >
                    <PlayerUI
                        player={player}
                        containerRef={containerRef}
                        fullscreen={fullscreen}
                        controls={props.controls}
                        thumbnail={props.thumbnail}
                    />
                </PlayerRoot>
                <DefaultBelowSlots />
            </>
        </PlayerProvider>
    )
})

CluoubVideo.displayName = 'CluoubVideo'
