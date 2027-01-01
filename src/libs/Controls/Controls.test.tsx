import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createSlotRegistry } from '../core/slots'
import { createPlayerStore } from '../core/store'
import type { PlayerInstance } from '../core/types'
import { PlayerProvider } from '../react/context'
import type { PlayerControlsConfig } from '../types'
import { Controls } from './index'

// 构造一个最小可用的 mock player：真实 store + 被 spy 的方法
const createMockPlayer = (overrides?: Partial<PlayerInstance>): PlayerInstance => {
    const store = createPlayerStore()
    const player = {
        store,
        slots: createSlotRegistry(),
        video: { currentSrc: '' },
        options: { source: 'test.mp4' },
        togglePlay: vi.fn(),
        toggleMute: vi.fn(),
        setVolume: vi.fn(),
        toggleFullscreen: vi.fn(),
        seek: vi.fn(),
        setPlaybackRate: vi.fn(),
        togglePip: vi.fn(),
        toggleLoop: vi.fn(),
        next: vi.fn(),
        prev: vi.fn(),
        ...overrides
    } as unknown as PlayerInstance
    return player
}

const renderControls = (player: PlayerInstance, controls?: boolean | PlayerControlsConfig) =>
    render(
        <PlayerProvider player={player}>
            <Controls player={player} controls={controls} />
        </PlayerProvider>
    )

afterEach(cleanup)

describe('Controls 交互', () => {
    it('点击播放按钮触发 togglePlay', () => {
        const player = createMockPlayer()
        renderControls(player)
        fireEvent.click(screen.getByLabelText('播放'))
        expect(player.togglePlay).toHaveBeenCalledOnce()
    })

    it('播放中时播放按钮 aria-label 为暂停', () => {
        const player = createMockPlayer()
        player.store.setState({ isPlaying: true })
        renderControls(player)
        expect(screen.getByLabelText('暂停')).toBeDefined()
    })

    it('点击静音按钮触发 toggleMute', () => {
        const player = createMockPlayer()
        renderControls(player)
        fireEvent.click(screen.getByLabelText('静音'))
        expect(player.toggleMute).toHaveBeenCalledOnce()
    })

    it('点击全屏按钮触发 toggleFullscreen', () => {
        const player = createMockPlayer()
        renderControls(player)
        fireEvent.click(screen.getByLabelText('全屏'))
        expect(player.toggleFullscreen).toHaveBeenCalledOnce()
    })

    it('由宿主管理全屏时使用宿主状态和切换动作', () => {
        const player = createMockPlayer()
        const toggle = vi.fn()
        const view = (active: boolean) => (
            <PlayerProvider player={player}>
                <Controls player={player} fullscreen={{ active, toggle }} />
            </PlayerProvider>
        )
        const { rerender } = render(view(false))
        fireEvent.click(screen.getByLabelText('全屏'))
        rerender(view(true))
        fireEvent.click(screen.getByLabelText('退出全屏'))
        expect(toggle).toHaveBeenCalledTimes(2)
        expect(player.toggleFullscreen).not.toHaveBeenCalled()
    })

    it('全屏图标随状态切换：进入全屏后显示退出图标', () => {
        const player = createMockPlayer()
        renderControls(player)
        expect(screen.getByLabelText('全屏')).toBeDefined()
        act(() => player.store.setState({ isFullscreen: true }))
        expect(screen.getByLabelText('退出全屏')).toBeDefined()
        expect(screen.queryByLabelText('全屏')).toBeNull()
    })

    it('画幅按钮在同一焦点内循环，图形和提示始终说明下一步操作', () => {
        const player = createMockPlayer()
        renderControls(player)
        const button = screen.getByRole('button', { name: '切换宽屏' })
        const path = button.querySelector('svg path')!
        const hint = button.querySelector('span')!
        const shapes = new Set<string>()
        expect(path.parentElement?.getAttribute('aria-hidden')).toBe('true')
        expect(hint.getAttribute('aria-hidden')).toBe('true')
        fireEvent.keyDown(document.body, { key: 'Tab' })
        act(() => button.focus())
        for (const name of ['切换宽屏', '切换小窗', '恢复常规']) {
            expect(screen.getByRole('button', { name })).toBe(button)
            expect(document.activeElement).toBe(button)
            expect(button.querySelector('svg path')).toBe(path)
            shapes.add(path.getAttribute('d')!)
            expect(hint.textContent).toBe(name)
            expect(hint.dataset.visible, name).toBe('true')
            fireEvent.click(button)
        }
        expect(shapes.size).toBe(3)
        expect(button.getAttribute('aria-label')).toBe('切换宽屏')
        expect(player.togglePip).not.toHaveBeenCalled()
        expect(player.toggleFullscreen).not.toHaveBeenCalled()
        fireEvent.keyDown(button, { key: 'Escape' })
        expect(hint.dataset.visible).toBe('false')
        expect(document.activeElement).toBe(button)
        act(() => screen.getByLabelText('全屏').focus())
        act(() => button.focus())
        expect(hint.dataset.visible).toBe('true')
        act(() => button.blur())
        expect(hint.dataset.visible).toBe('false')
    })

    it('悬停不夺焦点，焦点在别处仍可用 Escape 收起画幅提示', () => {
        renderControls(createMockPlayer())
        const button = screen.getByLabelText('切换宽屏')
        const hint = button.querySelector('span')!
        const play = screen.getByLabelText('播放')
        act(() => play.focus())
        expect(hint.dataset.visible).toBe('false')
        fireEvent.mouseEnter(button)
        expect(hint.dataset.visible).toBe('true')
        fireEvent.keyDown(play, { key: 'Escape' })
        expect(hint.dataset.visible).toBe('false')
        expect(document.activeElement).toBe(play)
        fireEvent.mouseLeave(button)
        fireEvent.mouseEnter(button)
        expect(hint.dataset.visible).toBe('true')
        fireEvent.mouseLeave(button)
        expect(hint.dataset.visible).toBe('false')
    })

    it('关闭画幅切换时不渲染提示，保留独立的画中画与全屏', () => {
        renderControls(createMockPlayer(), { screenMode: false })
        expect(screen.queryByText('切换宽屏')).toBeNull()
        expect(screen.queryByLabelText('切换宽屏')).toBeNull()
        expect(screen.getByLabelText('画中画')).toBeDefined()
        expect(screen.getByLabelText('全屏')).toBeDefined()
    })

    it('选择倍速触发 setPlaybackRate', () => {
        const player = createMockPlayer()
        renderControls(player)
        // hover 展开倍速菜单
        fireEvent.mouseEnter(screen.getByLabelText('播放速度').parentElement!)
        fireEvent.click(screen.getByText('2x'))
        expect(player.setPlaybackRate).toHaveBeenCalledWith(2)
    })

    it('moves focus into the speed menu and back without changing the rate on Escape', () => {
        const player = createMockPlayer()
        renderControls(player)
        const speed = screen.getByLabelText('播放速度')
        fireEvent.click(speed)
        expect(document.activeElement).toBe(screen.getByText('正常'))
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
        expect(document.activeElement).toBe(screen.getByText('1.25x'))
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
        expect(document.activeElement).toBe(speed)
        expect(screen.queryByRole('menu')).toBeNull()
        expect(player.setPlaybackRate).not.toHaveBeenCalled()
    })

    it('opens settings and quality from the keyboard', () => {
        const player = createMockPlayer({ selectQuality: vi.fn() })
        player.store.setState({ qualities: [{ key: 'hd', label: '高清' }] })
        renderControls(player)
        fireEvent.keyDown(screen.getByLabelText('设置'), { key: 'ArrowDown' })
        const loop = screen.getByRole('menuitemcheckbox')
        expect(document.activeElement).toBe(loop)
        fireEvent.click(loop)
        expect(player.toggleLoop).toHaveBeenCalledOnce()
        fireEvent.keyDown(loop, { key: 'Escape' })
        fireEvent.keyDown(screen.getByLabelText('画质'), { key: 'ArrowUp' })
        expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: '高清' }))
        fireEvent.click(document.activeElement!)
        expect(player.selectQuality).toHaveBeenCalledWith('hd')
        expect(document.activeElement).toBe(screen.getByLabelText('画质'))
    })

    it('returns a single DASH manifest to adaptive playback behind a MediaSource URL', () => {
        const player = createMockPlayer({
            options: { source: 'sample.mpd?version=1' },
            selectQuality: vi.fn()
        })
        Object.defineProperty(player.video, 'currentSrc', { value: 'blob:https://localhost/video' })
        player.store.setState({
            quality: '1',
            activeQuality: '1',
            qualities: [
                { key: '0', label: '180P' },
                { key: '1', label: '360P' }
            ]
        })
        renderControls(player)
        const button = screen.getByLabelText('画质')
        fireEvent.keyDown(button, { key: 'ArrowDown' })
        const auto = screen.getByRole('menuitemradio', { name: '自动 · 360P' })
        fireEvent.keyDown(document.activeElement!, { key: 'Home' })
        expect(document.activeElement).toBe(auto)
        fireEvent.click(auto)
        expect(player.selectQuality).toHaveBeenCalledWith('auto')
        expect(document.activeElement).toBe(button)
    })

    it.each([
        { source: 'clip.mp4', current: 'blob:https://localhost/clip', auto: false },
        { source: 'clip.m3u8', current: 'blob:https://localhost/hls', auto: false },
        { source: 'clip.m3u8', current: 'https://localhost/clip.m3u8', auto: true },
        { source: [{ src: 'one.mpd' }, { src: 'two.mpd' }], current: 'blob:https://localhost/files', auto: false },
        { source: [{ src: 'one.mpd' }, { src: 'two.mpd' }], current: 'one.mpd', auto: false },
        { source: [{ src: 'one.mpd' }], current: 'blob:https://localhost/one', auto: true }
    ])('uses the current playlist item to decide auto=$auto for $current', ({ source, current, auto }) => {
        const player = createMockPlayer({
            options: { source: 'old.mpd', playlist: [{ source: 'old.mpd' }, { source }] }
        })
        Object.defineProperty(player.video, 'currentSrc', { value: current })
        player.store.setState({
            playlistIndex: 1,
            qualities: [
                { key: '0', label: '180P' },
                { key: '1', label: '360P' }
            ]
        })
        renderControls(player)
        fireEvent.click(screen.getByLabelText('画质'))
        expect(Boolean(screen.queryByRole('menuitemradio', { name: '自动' }))).toBe(auto)
    })

    it('controls=false 时不渲染播放按钮', () => {
        const player = createMockPlayer()
        renderControls(player, false)
        expect(screen.queryByLabelText('播放')).toBeNull()
    })

    describe('插件控件按 controlKey 过滤', () => {
        it('controlKey=danmu 的控件在 danmu 关闭时隐藏', () => {
            const player = createMockPlayer()
            player.slots.register({
                id: 'danmu-btn',
                slot: 'controls.trailing',
                controlId: 'danmu',
                content: <span>弹幕开关</span>
            })
            renderControls(player, { danmu: false })
            expect(screen.queryByText('弹幕开关')).toBeNull()
        })

        it('controlKey=quality 的控件在 quality 关闭时隐藏，无 controlKey 的控件始终显示', () => {
            const player = createMockPlayer()
            player.slots.register({
                id: 'quality-menu',
                slot: 'controls.trailing',
                controlId: 'quality',
                content: <span>画质菜单</span>
            })
            player.slots.register({
                id: 'custom-btn',
                slot: 'controls.trailing',
                content: <span>自定义按钮</span>
            })
            renderControls(player, { quality: false })
            expect(screen.queryByText('画质菜单')).toBeNull()
            expect(screen.getByText('自定义按钮')).toBeDefined()
        })

        it('controlKey=danmu 的控件在默认配置（全开）下显示', () => {
            const player = createMockPlayer()
            player.slots.register({
                id: 'danmu-btn',
                slot: 'controls.trailing',
                controlId: 'danmu',
                content: <span>弹幕开关</span>
            })
            renderControls(player)
            expect(screen.getByText('弹幕开关')).toBeDefined()
        })

        it('渲染 progress 与 settings 语义 Slot', () => {
            const player = createMockPlayer()
            player.slots.register({
                id: 'progress-marker',
                slot: 'controls.progress',
                content: <span>章节标记</span>
            })
            player.slots.register({
                id: 'settings-extra',
                slot: 'controls.settings',
                content: <span>插件设置</span>
            })
            renderControls(player)

            expect(screen.getByText('章节标记')).toBeDefined()
            expect(screen.queryByText('插件设置')).toBeNull()
            fireEvent.mouseEnter(screen.getByLabelText('设置').parentElement!)
            expect(screen.getByText('插件设置')).toBeDefined()
        })
    })

    describe('播放列表按钮', () => {
        it('playlistLength<=1 时不显示上一集/下一集', () => {
            const player = createMockPlayer()
            player.store.setState({ playlistLength: 1 })
            renderControls(player)
            expect(screen.queryByLabelText('上一集')).toBeNull()
            expect(screen.queryByLabelText('下一集')).toBeNull()
        })

        it('多集时显示并能切集', () => {
            const player = createMockPlayer()
            player.store.setState({ playlistLength: 3, playlistIndex: 1 })
            renderControls(player)
            fireEvent.click(screen.getByLabelText('下一集'))
            fireEvent.click(screen.getByLabelText('上一集'))
            expect(player.next).toHaveBeenCalledOnce()
            expect(player.prev).toHaveBeenCalledOnce()
        })

        it('首集禁用上一集，末集禁用下一集', () => {
            const player = createMockPlayer()
            player.store.setState({ playlistLength: 3, playlistIndex: 0 })
            renderControls(player)
            expect((screen.getByLabelText('上一集') as HTMLButtonElement).disabled).toBe(true)
            expect((screen.getByLabelText('下一集') as HTMLButtonElement).disabled).toBe(false)
        })
    })
})
