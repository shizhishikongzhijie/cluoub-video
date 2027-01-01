import classNames from 'classnames'
import {
    Maximize,
    Minimize,
    Pause,
    PictureInPicture2,
    Play,
    Repeat,
    Settings,
    SkipBack,
    SkipForward,
    Volume2,
    VolumeX
} from 'lucide-react'
import { useStore } from 'zustand'

import type { PlayerInstance } from '../core/types'
import { useControlMenu } from '../hooks/useControlMenu'
import { QualityMenu } from '../plugins/quality/QualityMenu'
import {
    PlayerSlotContribution,
    usePlayerIcons,
    usePlayerViewState,
    usePlayerViewStore,
    useSlotContributions
} from '../react/context'
import styles from '../styles/controls.module.scss'
import type { CluoubVideoProps, PlayerControlsConfig } from '../types'
import { isStreamingSource, resolveSource } from '../utils/source'
import { formatTime } from '../utils/time'
import Progress from './Process'
import { ScreenModeButton } from './ScreenModeButton'

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2]

// 默认全部显示；controls=false 隐藏全部内置控件；传对象则按字段覆盖（未指定的默认显示）
const resolveControlsConfig = (controls: boolean | PlayerControlsConfig | undefined) => {
    const allOn: Required<Omit<PlayerControlsConfig, 'plugins'>> & {
        plugins: Record<string, boolean>
    } = {
        play: true,
        volume: true,
        time: true,
        progress: true,
        fullscreen: true,
        settings: true,
        pip: true,
        danmu: true,
        quality: true,
        speed: true,
        screenMode: true,
        plugins: {}
    }
    if (controls === false) {
        return {
            ...allOn,
            play: false,
            volume: false,
            time: false,
            progress: false,
            fullscreen: false,
            settings: false,
            pip: false,
            danmu: false,
            quality: false,
            speed: false,
            screenMode: false
        }
    }
    if (controls && typeof controls === 'object') {
        return { ...allOn, ...controls }
    }
    return allOn
}

export const Controls = ({
    player,
    controls,
    fullscreen,
    thumbnail
}: {
    player: PlayerInstance
    controls?: boolean | PlayerControlsConfig
    fullscreen?: CluoubVideoProps['fullscreen']
    thumbnail?: import('../types').ThumbnailConfig
}) => {
    const {
        currentTime,
        duration,
        isPlaying,
        isMuted,
        volume,
        playbackRate,
        isPip,
        isFullscreen: nativeFullscreen,
        buffered,
        bufferedRanges,
        isLoop,
        playlistIndex,
        playlistLength,
        qualities
    } = useStore(player.store)
    const icons = usePlayerIcons()
    const isFullscreen = fullscreen?.active ?? nativeFullscreen
    const screenMode = usePlayerViewState((state) => state.screenMode)
    const viewStore = usePlayerViewStore()
    const {
        togglePlay,
        toggleMute,
        setVolume,
        toggleFullscreen,
        seek,
        setPlaybackRate,
        togglePip,
        toggleLoop,
        next,
        prev
    } = player

    const currentSrc = player.video?.currentSrc || resolveSource(player.options.source)
    // MediaSource hides the MPD behind a blob URL. Multiple files still use the file menu.
    const source = player.options.playlist?.[playlistIndex]?.source ?? player.options.source
    const dashTracks =
        currentSrc.startsWith('blob:') && qualities.length > 1 && /\.mpd(\?|$)/i.test(resolveSource(source))
    const allowAuto = !(Array.isArray(source) && source.length > 1) && (isStreamingSource(currentSrc) || dashTracks)

    const speed = useControlMenu()
    const settings = useControlMenu()

    const toggleScreenMode = () =>
        viewStore.setState((state) => ({
            screenMode: state.screenMode === 'normal' ? 'wide' : state.screenMode === 'wide' ? 'small' : 'normal'
        }))

    const leadingControls = useSlotContributions('controls.leading')
    const progressControls = useSlotContributions('controls.progress')
    const settingsControls = useSlotContributions('controls.settings')
    const trailingControls = useSlotContributions('controls.trailing')

    // 解析控件可见性配置
    const cfg = resolveControlsConfig(controls)
    const replay = !isPlaying && player.video.ended
    const playIcon = (replay ? icons.replayIcon : null) ?? icons.playIcon ?? <Play fill="currentColor" />
    const volumeIcon = (volume < 0.5 ? icons.volumeLowIcon : null) ?? icons.volumeIcon ?? <Volume2 />

    // 按位置筛选并排序插件注册的控制按钮
    // 插件组件自带交互元素（按钮/弹层），这里仅做容器，不再额外包 <button> 以免嵌套
    // 同时遵循 controls 配置：quality/danmu 关闭时隐藏对应 controlKey 的插件控件
    const renderPluginControls = (contributions: typeof leadingControls) =>
        contributions
            .filter((control) => {
                if (control.controlId === 'quality') return cfg.quality
                if (control.controlId === 'danmu') return cfg.danmu
                return control.controlId ? cfg.plugins[control.controlId] !== false : true
            })
            .map((control) => (
                <span key={control.id} className={styles.pluginSlot}>
                    <PlayerSlotContribution contribution={control} />
                </span>
            ))

    return (
        <div className={styles.controlsContainer}>
            {/* 1. 进度条 (全宽) */}
            {cfg.progress && (
                <div className={styles.progressWrap}>
                    <Progress
                        progress={duration > 0 ? (currentTime / duration) * 100 : 0}
                        buffered={buffered}
                        bufferedRanges={bufferedRanges}
                        duration={duration}
                        thumbnail={thumbnail}
                        source={currentSrc}
                        onSeek={seek}
                    />
                    {progressControls.map((contribution) => (
                        <span key={contribution.id} className={styles.progressPluginSlot}>
                            <PlayerSlotContribution contribution={contribution} />
                        </span>
                    ))}
                </div>
            )}

            {/* 2. 按钮行 */}
            <div className={styles.buttonsRow}>
                {/* 左侧：播放 + 时间 */}
                <div className={styles.leftGroup}>
                    {playlistLength > 1 && (
                        <button
                            className={styles.iconBtn}
                            onClick={prev}
                            disabled={playlistIndex <= 0}
                            aria-label="上一集"
                        >
                            {icons.previousIcon ?? <SkipBack fill="currentColor" />}
                        </button>
                    )}

                    {cfg.play && (
                        <button
                            className={styles.iconBtn}
                            onClick={togglePlay}
                            aria-label={isPlaying ? '暂停' : replay ? '重新播放' : '播放'}
                        >
                            {isPlaying ? (icons.pauseIcon ?? <Pause fill="currentColor" />) : playIcon}
                        </button>
                    )}

                    {playlistLength > 1 && (
                        <button
                            className={styles.iconBtn}
                            onClick={next}
                            disabled={playlistIndex >= playlistLength - 1}
                            aria-label="下一集"
                        >
                            {icons.nextIcon ?? <SkipForward fill="currentColor" />}
                        </button>
                    )}

                    {cfg.time && (
                        <div className={styles.timeDisplay}>
                            <span>{formatTime(currentTime)}</span>
                            <span className={styles.separator}>/</span>
                            <span>{formatTime(duration)}</span>
                        </div>
                    )}

                    {renderPluginControls(leadingControls)}
                </div>

                {/* 右侧：音量 + 倍速 + 画中画 + 设置 + 全屏 */}
                <div className={styles.rightGroup}>
                    {/* 音量条 (Hover展开) */}
                    {cfg.volume && (
                        <div className={styles.volumeBox}>
                            <button
                                className={styles.iconBtn}
                                onClick={toggleMute}
                                aria-label={isMuted || volume === 0 ? '取消静音' : '静音'}
                            >
                                {isMuted || volume === 0 ? (icons.mutedIcon ?? <VolumeX />) : volumeIcon}
                            </button>
                            <div className={styles.volumeSlider}>
                                <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.1}
                                    value={isMuted ? 0 : volume}
                                    onChange={(e) => setVolume(parseFloat(e.target.value))}
                                    aria-label="音量"
                                />
                            </div>
                        </div>
                    )}

                    {renderPluginControls(trailingControls)}

                    {cfg.quality && qualities.length > 0 && <QualityMenu player={player} allowAuto={allowAuto} />}

                    {/* 倍速菜单 */}
                    {cfg.speed && (
                        <div className={styles.speedBox} {...speed.wrapper}>
                            <button
                                className={styles.speedBtn}
                                aria-label="播放速度"
                                aria-haspopup="menu"
                                {...speed.button}
                            >
                                {playbackRate}x
                            </button>
                            {speed.open && (
                                <div className={styles.speedMenu} role="menu">
                                    {SPEED_OPTIONS.map((rate) => (
                                        <button
                                            key={rate}
                                            role="menuitemradio"
                                            tabIndex={-1}
                                            aria-checked={rate === playbackRate}
                                            className={classNames(styles.speedItem, {
                                                [styles.speedActive]: rate === playbackRate
                                            })}
                                            onClick={() => {
                                                setPlaybackRate(rate)
                                                speed.close()
                                            }}
                                        >
                                            {rate === 1 ? '正常' : `${rate}x`}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* 画中画 */}
                    {cfg.pip && (
                        <button
                            className={classNames(styles.iconBtn, { [styles.active]: isPip })}
                            onClick={() => togglePip()}
                            aria-label="画中画"
                            aria-pressed={isPip}
                        >
                            {(isPip ? icons.exitPipIcon : null) ?? icons.pipIcon ?? <PictureInPicture2 />}
                        </button>
                    )}

                    {/* 设置 */}
                    {cfg.settings && (
                        <div className={styles.settingsBox} {...settings.wrapper}>
                            <button
                                className={classNames(styles.iconBtn, {
                                    [styles.active]: settings.open
                                })}
                                aria-label="设置"
                                aria-haspopup="menu"
                                {...settings.button}
                            >
                                {icons.settingsIcon ?? <Settings />}
                            </button>
                            {settings.open && (
                                <div className={styles.settingsMenu} role="menu">
                                    <button
                                        role="menuitemcheckbox"
                                        tabIndex={-1}
                                        aria-checked={isLoop}
                                        className={classNames(styles.settingsItem, {
                                            [styles.settingsActive]: isLoop
                                        })}
                                        onClick={toggleLoop}
                                    >
                                        {icons.loopIcon ?? <Repeat size={16} />}
                                        <span>循环播放</span>
                                        <span className={styles.settingsState}>{isLoop ? '开' : '关'}</span>
                                    </button>
                                    {settingsControls.map((contribution) => (
                                        <div key={contribution.id} className={styles.settingsPluginSlot}>
                                            <PlayerSlotContribution contribution={contribution} />
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {cfg.screenMode && <ScreenModeButton screenMode={screenMode} onClick={toggleScreenMode} />}

                    {cfg.fullscreen && (
                        <button
                            className={styles.iconBtn}
                            onClick={fullscreen?.toggle ?? toggleFullscreen}
                            aria-label={isFullscreen ? '退出全屏' : '全屏'}
                        >
                            {isFullscreen
                                ? (icons.exitFullscreenIcon ?? <Minimize />)
                                : (icons.fullscreenIcon ?? <Maximize />)}
                        </button>
                    )}
                </div>
            </div>
        </div>
    )
}
