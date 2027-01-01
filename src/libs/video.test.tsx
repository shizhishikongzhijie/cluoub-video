import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { definePlugin } from './core/plugin'
import controlsStyles from './styles/controls.module.scss'
import styles from './styles/player.module.scss'
import type { VideoRef } from './types'
import { CluoubVideo } from './video'

beforeEach(() => {
    HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve()) as typeof HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.pause = vi.fn() as typeof HTMLMediaElement.prototype.pause
    HTMLMediaElement.prototype.load = vi.fn() as typeof HTMLMediaElement.prototype.load
})

afterEach(() => {
    cleanup()
    vi.useRealTimers()
})

function renderPlayer() {
    const ref = createRef<VideoRef>()
    const { container, unmount } = render(<CluoubVideo source="test.mp4" ref={ref} />)
    const player = ref.current!.getPlayer()!
    const video = player.video
    const root = video.parentElement!
    const canvas = container.querySelector(`.${styles.clickCatcher}`)!
    const controls = container.querySelector(`.${controlsStyles.controlsLayer}`)!
    const visible = () => controls.classList.contains(controlsStyles.visible)
    Object.defineProperty(video, 'duration', { value: 60 })
    fireEvent.durationChange(video)
    return { player, video, root, canvas, controls, visible, unmount }
}

const advance = (ms: number) =>
    act(() => {
        vi.advanceTimersByTime(ms)
    })

describe('播放区控件和快捷键', () => {
    it('播放中从最后一次移动计时，暂停和指向控件时保持显示', () => {
        vi.useFakeTimers()
        const { video, canvas, controls, visible } = renderPlayer()
        fireEvent.play(video)
        advance(2000)
        fireEvent.mouseMove(canvas)
        advance(2499)
        expect(visible()).toBe(true)
        advance(1)
        expect(visible()).toBe(false)
        fireEvent.mouseMove(canvas)
        expect(visible()).toBe(true)
        fireEvent.mouseEnter(controls)
        advance(3000)
        expect(visible()).toBe(true)
        fireEvent.mouseLeave(controls, { relatedTarget: canvas })
        advance(2500)
        expect(visible()).toBe(false)
        fireEvent.pause(video)
        advance(3000)
        expect(visible()).toBe(true)
    })

    it('菜单、拖动和键盘焦点各自阻止收起，释放后重新计时', async () => {
        vi.useFakeTimers()
        const { video, visible } = renderPlayer()
        fireEvent.play(video)
        const speed = screen.getByLabelText('播放速度')
        const progress = screen.getByLabelText('进度条')
        await act(async () => {
            fireEvent.click(speed, { detail: 1 })
        })
        advance(3000)
        expect(visible()).toBe(true)
        await act(async () => {
            progress.setAttribute('data-seeking', 'true')
            fireEvent.mouseLeave(speed.parentElement!)
        })
        advance(3000)
        expect(visible()).toBe(true)
        await act(async () => {
            progress.removeAttribute('data-seeking')
        })
        advance(2500)
        expect(visible()).toBe(false)
        fireEvent.keyDown(document.body, { key: 'Tab' })
        act(() => speed.focus())
        advance(3000)
        expect(visible()).toBe(true)
        act(() => speed.blur())
        advance(2500)
        expect(visible()).toBe(false)
    })

    it('悬停时方向键单次跳 5 秒并唤回控制栏，到达首尾不越界，移出和卸载后释放按键', () => {
        vi.useFakeTimers()
        const { player, root, video, visible, unmount, canvas } = renderPlayer()
        const seek = vi.spyOn(player, 'seek')
        const right = () => fireEvent.keyDown(document.body, { key: 'ArrowRight' })
        video.currentTime = 12
        expect(right()).toBe(true)
        fireEvent.play(video)
        fireEvent.mouseEnter(root)
        advance(2500)
        expect(visible()).toBe(false)
        expect(right()).toBe(false)
        expect(video.currentTime).toBe(17)
        expect(visible()).toBe(true)
        expect(screen.getByText('快进 5 秒')).toBeDefined()
        fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
        expect(video.currentTime).toBe(12)
        video.currentTime = 2
        fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
        expect(video.currentTime).toBe(0)
        video.currentTime = 58
        right()
        expect(video.currentTime).toBe(60)
        fireEvent.mouseLeave(root)
        expect(right()).toBe(true)
        const fullscreen = vi.spyOn(player, 'toggleFullscreen').mockImplementation(() => {})
        fireEvent.doubleClick(canvas)
        expect(fullscreen).toHaveBeenCalledOnce()
        fireEvent.mouseEnter(root)
        unmount()
        expect(right()).toBe(true)
        expect(seek).toHaveBeenCalledTimes(4)
    })

    it('悬停不抢输入、组合键、菜单、音量、已有处理或其他播放器的方向键', () => {
        const { player, root } = renderPlayer()
        const seek = vi.spyOn(player, 'seek')
        fireEvent.mouseEnter(root)
        const key = { key: 'ArrowRight' }
        for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey', 'isComposing']) {
            expect(fireEvent.keyDown(document.body, { ...key, [modifier]: true })).toBe(true)
        }
        const prevented = new KeyboardEvent('keydown', { ...key, bubbles: true, cancelable: true })
        prevented.preventDefault()
        fireEvent(document.body, prevented)
        expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(true)
        fireEvent.keyDown(screen.getByLabelText('音量'), key)
        fireEvent.keyDown(screen.getByLabelText('播放'), key)
        const speed = screen.getByLabelText('播放速度')
        fireEvent.click(speed, { detail: 1 })
        expect(fireEvent.keyDown(document.body, key)).toBe(true)
        fireEvent.mouseLeave(speed.parentElement!)
        const { getByRole } = render(<input aria-label="弹幕" />)
        const input = getByRole('textbox')
        input.focus()
        expect(fireEvent.keyDown(input, key)).toBe(true)
        const second = renderPlayer()
        act(() => second.root.focus())
        fireEvent.keyDown(second.root, key)
        expect(second.video.currentTime).toBe(5)
        expect(seek).not.toHaveBeenCalled()
    })
})

describe('CluoubVideo default composition', () => {
    it('在播放器容器之后渲染 below Slot', async () => {
        const plugin = definePlugin({
            id: 'below-fixture',
            setup: ({ slots }) => {
                slots.register({ id: 'below-content', slot: 'below', content: <div>播放器下方内容</div> })
            }
        })

        render(<CluoubVideo source="test.mp4" plugins={[plugin]} />)

        expect(await screen.findByText('播放器下方内容')).toBeDefined()
    })
})
