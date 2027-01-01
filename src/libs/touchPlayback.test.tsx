import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import controlsStyles from './styles/controls.module.scss'
import styles from './styles/player.module.scss'
import type { CluoubVideoProps, VideoRef } from './types'
import { CluoubVideo } from './video'

beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
})

afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.useRealTimers()
})

function setup(initial?: CluoubVideoProps['fullscreen']) {
    const ref = createRef<VideoRef>()
    const ui = (fullscreen?: CluoubVideoProps['fullscreen']) => (
        <CluoubVideo source="demo.mp4" ref={ref} fullscreen={fullscreen} />
    )
    const { container, rerender, unmount } = render(ui(initial))
    const player = ref.current!.getPlayer()!
    const canvas = container.querySelector<HTMLElement>(`.${styles.clickCatcher}`)!
    const controls = container.querySelector<HTMLElement>(`.${controlsStyles.controlsLayer}`)!
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 0, 400, 220))
    act(() => player.store.setState({ duration: 60, currentTime: 24, volume: 0.5 }))
    const play = vi.spyOn(player, 'togglePlay')
    const seek = vi.spyOn(player, 'seek')
    const volume = vi.spyOn(player, 'setVolume')
    const native = vi.spyOn(player, 'toggleFullscreen').mockImplementation(() => {})
    const update = (fullscreen?: CluoubVideoProps['fullscreen']) => rerender(ui(fullscreen))
    const visible = () => {
        const shown = controls.classList.contains(controlsStyles.visible)
        expect(canvas.parentElement!.dataset.controlsVisible).toBe(String(shown))
        return shown
    }
    return { player, canvas, controls, ref, play, seek, volume, native, update, visible, unmount }
}

const point = (clientX: number, clientY = 110) => ({ clientX, clientY })
const start = (el: Element, x = 300) => fireEvent.touchStart(el, { touches: [point(x)] })
const move = (el: Element, x: number, y: number) =>
    fireEvent.touchMove(el, { touches: [point(x, y)], cancelable: true })
const end = (el: Element) => fireEvent.touchEnd(el, { touches: [], cancelable: true })
const tap = (el: Element, x?: number) => {
    start(el, x)
    return end(el)
}
const advance = (ms: number) =>
    act(() => {
        vi.advanceTimersByTime(ms)
    })

describe('播放画面的触摸与全屏', () => {
    it('仅在画面上识别手势，横滑松手才跳转，取消和多指不会提交', () => {
        const { canvas, play, seek, volume } = setup({ active: true, toggle: vi.fn() })
        for (const control of ['音量', '进度条', '播放速度', '设置']) {
            const target = screen.getByLabelText(control)
            start(target)
            move(target, 380, 110)
            end(target)
            start(target)
            move(target, 300, 50)
            end(target)
            tap(target)
            tap(target)
        }
        start(canvas)
        move(canvas, 380, 110)
        fireEvent.touchCancel(canvas)
        end(canvas)
        start(canvas)
        fireEvent.touchStart(canvas, { touches: [point(300), point(340)] })
        end(canvas)
        advance(500)
        expect(play).not.toHaveBeenCalled()
        expect(volume).not.toHaveBeenCalled()
        expect(seek).not.toHaveBeenCalled()
        start(canvas)
        expect(move(canvas, 380, 110)).toBe(false)
        expect(seek).not.toHaveBeenCalled()
        end(canvas)
        expect(seek).toHaveBeenCalledExactlyOnceWith(36)
    })

    it('普通页保留纵向滚动，全屏时调音量，受控状态优先于浏览器状态', () => {
        const { canvas, player, update, volume, play } = setup()
        const swipe = () => {
            start(canvas)
            const allowed = move(canvas, 300, 60)
            end(canvas)
            return allowed
        }
        expect(swipe()).toBe(true)
        act(() => player.store.setState({ isFullscreen: true }))
        expect(swipe()).toBe(false)
        expect(volume).toHaveBeenLastCalledWith(0.75)
        update({ active: false, toggle: vi.fn() })
        expect(swipe()).toBe(true)
        expect(volume).toHaveBeenCalledTimes(1)
        act(() => player.store.setState({ isFullscreen: false }))
        update({ active: true, toggle: vi.fn() })
        expect(swipe()).toBe(false)
        expect(volume).toHaveBeenLastCalledWith(1)
        advance(500)
        expect(play).not.toHaveBeenCalled()
    })

    it('同侧双击只跳转一次，合成的 click 和 dblclick 都不能暂停或退出全屏', () => {
        const toggle = vi.fn()
        const { canvas, play, native, seek } = setup({ active: true, toggle })
        for (const x of [300, 120]) {
            expect(tap(canvas, x)).toBe(false)
            fireEvent.click(canvas)
            advance(100)
            tap(canvas, x)
            fireEvent.click(canvas)
            fireEvent.doubleClick(canvas)
            advance(500)
        }
        expect(seek.mock.calls).toEqual([[34], [24]])
        expect(play).not.toHaveBeenCalled()
        expect(toggle).not.toHaveBeenCalled()
        expect(native).not.toHaveBeenCalled()
        fireEvent.pointerDown(canvas, { pointerType: 'mouse' })
        fireEvent.doubleClick(canvas)
        expect(toggle).toHaveBeenCalledOnce()
    })

    it('暂停时轻触播放，播放中轻触显隐上下操作栏，触摸控件不锁定悬停', () => {
        const { player, canvas, play, controls, visible, unmount } = setup()
        tap(canvas)
        fireEvent.click(canvas)
        advance(301)
        expect(play).toHaveBeenCalledOnce()
        fireEvent.play(player.video)
        tap(canvas)
        advance(301)
        expect(visible()).toBe(false)
        tap(canvas)
        advance(301)
        expect(visible()).toBe(true)
        tap(controls)
        fireEvent.mouseEnter(controls)
        advance(2600)
        expect(visible()).toBe(false)
        fireEvent.pause(player.video)
        tap(canvas)
        unmount()
        advance(500)
        expect(play).toHaveBeenCalledOnce()
    })

    it('受控回调变化或撤销后，双击、F、按钮、命令式 API 都使用最新处理器', () => {
        const toggle = vi.fn()
        const { player, canvas, native, update, ref } = setup({ active: false, toggle })
        expect(player.options).not.toHaveProperty('fullscreen')
        fireEvent.doubleClick(canvas)
        fireEvent.keyDown(player.video.parentElement!, { key: 'F' })
        ref.current!.toggleFullscreen()
        fireEvent.click(screen.getByLabelText('全屏'))
        expect(toggle).toHaveBeenCalledTimes(4)
        const exit = vi.fn()
        update({ active: true, toggle: exit })
        fireEvent.doubleClick(canvas)
        fireEvent.keyDown(player.video.parentElement!, { key: 'f' })
        ref.current!.toggleFullscreen()
        fireEvent.click(screen.getByLabelText('退出全屏'))
        expect(exit).toHaveBeenCalledTimes(4)
        expect(native).not.toHaveBeenCalled()
        update()
        fireEvent.doubleClick(canvas)
        fireEvent.keyDown(player.video.parentElement!, { key: 'f' })
        ref.current!.toggleFullscreen()
        expect(native).toHaveBeenCalledTimes(3)
    })

    it('触屏菜单可再次轻触关闭，点到画面也能退出', () => {
        const { canvas } = setup()
        const speed = screen.getByLabelText('播放速度')
        const open = () => {
            fireEvent.pointerEnter(speed, { pointerType: 'touch' })
            fireEvent.mouseEnter(speed)
            fireEvent.click(speed, { detail: 1 })
            expect(screen.getByRole('menu')).toBeDefined()
        }
        open()
        fireEvent.click(speed, { detail: 1 })
        expect(screen.queryByRole('menu')).toBeNull()
        open()
        fireEvent.pointerDown(canvas, { pointerType: 'touch' })
        expect(screen.queryByRole('menu')).toBeNull()
    })
})
