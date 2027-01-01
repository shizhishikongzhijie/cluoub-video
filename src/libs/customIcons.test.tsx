import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CluoubVideo as LegacyCluoubVideo } from './compat'
import { capturePlugin } from './plugins/capture'
import { danmuPlugin } from './plugins/danmu'
import { subtitlePlugin } from './plugins/subtitle'
import { CluoubVideo, type PlayerCustomIcons, type VideoRef } from './react'

beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
})

afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
})

const icon = (id: string) => <svg aria-hidden="true" data-testid={id} />
const expectIcon = (label: string, id: string) => {
    const button = screen.getByLabelText(label)
    expect(button.querySelector('svg')).toBe(screen.getByTestId(id))
    expect(button.querySelectorAll('svg')).toHaveLength(1)
    return button
}

describe('customIcons', () => {
    it('隔离根入口与 /react 实例，按键回退，热更新图标不重建媒体', () => {
        const ref = createRef<VideoRef>()
        const players = (name: string) => (
            <>
                <CluoubVideo ref={ref} source="a.mp4" customIcons={{ playIcon: icon(name), volumeIcon: icon('v') }} />
                <LegacyCluoubVideo source="b.mp4" customIcons={{ playIcon: icon('legacy') }} />
            </>
        )
        const { rerender } = render(players('first'))
        const player = ref.current!.getPlayer()!
        const buttons = screen.getAllByLabelText('播放')
        expect(buttons[0].querySelector('svg')).toBe(screen.getByTestId('first'))
        expect(buttons[1].querySelector('svg')).toBe(screen.getByTestId('legacy'))
        expect(player.options).not.toHaveProperty('customIcons')
        act(() => player.store.setState({ volume: 0.1 }))
        expect(screen.getAllByLabelText('静音')[0].querySelector('svg')).toBe(screen.getByTestId('v'))
        rerender(players('second'))
        expect(ref.current!.getPlayer()).toBe(player)
        expect(buttons[0].querySelector('svg')).toBe(screen.getByTestId('second'))
        fireEvent.play(player.video)
        expect(screen.getByLabelText('暂停').querySelector('svg')).toBeTruthy()
        expectIcon('播放', 'legacy')
    })

    it('保留播放、音量、画中画、全屏和三个画幅按钮的行为，按状态显示单个图标', () => {
        const ref = createRef<VideoRef>()
        const customIcons: PlayerCustomIcons = {
            previousIcon: icon('previous'),
            nextIcon: icon('next'),
            playIcon: icon('play'),
            pauseIcon: icon('pause'),
            replayIcon: icon('replay'),
            volumeIcon: icon('volume'),
            volumeLowIcon: icon('low'),
            mutedIcon: icon('muted'),
            pipIcon: icon('pip'),
            exitPipIcon: icon('exit-pip'),
            fullscreenIcon: icon('fullscreen'),
            exitFullscreenIcon: icon('exit-fullscreen'),
            wideScreenIcon: icon('wide'),
            smallScreenIcon: icon('small'),
            normalScreenIcon: icon('normal'),
            settingsIcon: icon('settings'),
            loopIcon: icon('loop'),
            progressThumbIcon: icon('thumb')
        }
        render(<CluoubVideo ref={ref} source="a.mp4" customIcons={customIcons} />)
        const player = ref.current!.getPlayer()!
        act(() => player.store.setState({ playlistLength: 2, volume: 1 }))
        expectIcon('上一集', 'previous')
        expectIcon('下一集', 'next')
        expectIcon('播放', 'play')
        expectIcon('静音', 'volume')
        expectIcon('画中画', 'pip')
        expectIcon('全屏', 'fullscreen')
        expect(screen.getByTestId('thumb').closest('[role="slider"]')).toBeTruthy()
        const mode = expectIcon('切换宽屏', 'wide')
        fireEvent.click(mode)
        expect(expectIcon('切换小窗', 'small')).toBe(mode)
        fireEvent.click(mode)
        expect(expectIcon('恢复常规', 'normal')).toBe(mode)
        fireEvent.click(expectIcon('设置', 'settings'))
        expect(screen.getByRole('menuitemcheckbox').querySelector('svg')).toBe(screen.getByTestId('loop'))

        fireEvent.play(player.video)
        expectIcon('暂停', 'pause')
        act(() => player.store.setState({ volume: 0.2, isPip: true, isFullscreen: true }))
        expectIcon('静音', 'low')
        expectIcon('画中画', 'exit-pip')
        expectIcon('退出全屏', 'exit-fullscreen')
        act(() => player.store.setState({ volume: 0 }))
        expectIcon('取消静音', 'muted')
        Object.defineProperty(player.video, 'ended', { value: true })
        fireEvent.pause(player.video)
        expectIcon('重新播放', 'replay')
    })

    it('弹幕栏和控制栏同步切换，字幕菜单和录制插件沿用当前实例的图标', () => {
        const ref = createRef<VideoRef>()
        const customIcons: PlayerCustomIcons = {
            danmuOnIcon: icon('danmu-on'),
            danmuOffIcon: icon('danmu-off'),
            sendIcon: icon('send'),
            subtitleIcon: icon('subtitle'),
            chevronDownIcon: icon('chevron'),
            checkIcon: icon('check'),
            screenshotIcon: icon('capture'),
            recordIcon: icon('record'),
            stopRecordingIcon: icon('stop')
        }
        const plugins = [
            danmuPlugin.configure({ showDanmuBar: true }),
            capturePlugin.configure({}),
            subtitlePlugin.configure({
                tracks: [{ id: 'zh', label: '中文', lang: 'zh', src: 'data:text/vtt,WEBVTT', type: 'vtt' }]
            })
        ]
        render(<CluoubVideo ref={ref} source="a.mp4" plugins={plugins} customIcons={customIcons} />)
        expectIcon('发送弹幕', 'send')
        expect(screen.getAllByTestId('danmu-on')).toHaveLength(2)
        fireEvent.click(screen.getAllByLabelText('关闭弹幕')[0])
        expect(screen.getAllByTestId('danmu-off')).toHaveLength(2)
        fireEvent.click(expectIcon('字幕设置', 'subtitle'))
        fireEvent.click(expectIcon('选择字幕语言', 'chevron'))
        expect(screen.getByRole('option').querySelector('svg')).toBe(screen.getByTestId('check'))
        expectIcon('截图', 'capture')
        const video = ref.current!.getVideoElement()!
        Object.defineProperties(video, { videoWidth: { value: 8 }, videoHeight: { value: 8 } })
        fireEvent.play(video)
        fireEvent.click(expectIcon('录制 GIF', 'record'))
        fireEvent.click(expectIcon('结束 GIF 录制', 'stop'))
        expectIcon('录制 GIF', 'record')
    })
})
