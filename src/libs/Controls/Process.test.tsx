import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import Progress from './Process'

// 打桩视频抽帧 grabber，避免真实创建 video 元素 / 依赖 canvas
const { getFrame, dispose } = vi.hoisted(() => ({
    getFrame: vi.fn<() => Promise<string | null>>(),
    dispose: vi.fn()
}))
vi.mock('../thumbnail/videoThumbnails', () => ({
    createVideoThumbnailGrabber: () => ({ getFrame, dispose })
}))

// 模拟进度条宽 800px，clientX 与进度百分比换算：percent = clientX / 8
const pointer = { pointerId: 7, pointerType: 'mouse', isPrimary: true, button: 0 }
const mockBarRect = (el: HTMLElement) => {
    let captured: number | null = null
    el.setPointerCapture = (id) => {
        captured = id
    }
    el.hasPointerCapture = (id) => captured === id
    el.releasePointerCapture = () => {
        captured = null
    }
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        right: 800,
        width: 800,
        top: 0,
        bottom: 20,
        height: 20,
        x: 0,
        y: 0,
        toJSON: () => ({})
    } as DOMRect)
}

afterEach(() => {
    cleanup()
    vi.clearAllMocks()
})

describe('Progress 缩略图', () => {
    beforeEach(() => {
        getFrame.mockResolvedValue('data:image/jpeg;base64,ZmFrZQ==')
    })

    it('雪碧图模式：悬停时显示对应背景定位的缩略图', () => {
        const { container } = render(
            <Progress
                progress={0}
                duration={100}
                thumbnail={{ url: 'sprite.jpg', cols: 5, rows: 4, interval: 10 }}
                onSeek={vi.fn()}
            />
        )
        const bar = screen.getByLabelText('进度条')
        mockBarRect(bar)
        fireEvent.pointerMove(bar, { ...pointer, clientX: 400 }) // 50s → 第 5 张（col 0, row 1）

        const box = container.querySelector('[style*="background-image"]')
        expect(box).not.toBeNull()
        expect((box as HTMLElement).style.backgroundImage).toContain('sprite.jpg')
        expect((box as HTMLElement).style.backgroundPosition).toBe('0px -90px')
        expect(screen.getByText('00:50')).toBeDefined()
    })

    it('视频抽帧模式：悬停时从视频源取帧并显示 img', async () => {
        const { container } = render(
            <Progress progress={0} duration={100} thumbnail={{ type: 'video' }} source="demo.mp4" onSeek={vi.fn()} />
        )
        const bar = screen.getByLabelText('进度条')
        mockBarRect(bar)
        fireEvent.pointerMove(bar, { ...pointer, clientX: 400 })

        await waitFor(() => {
            const img = container.querySelector('img')
            expect(img).not.toBeNull()
            expect(img!.getAttribute('src')).toBe('data:image/jpeg;base64,ZmFrZQ==')
        })
        expect(getFrame).toHaveBeenCalledWith(50)
    })

    it('视频抽帧失败时不渲染图片', async () => {
        getFrame.mockResolvedValue(null)
        const { container } = render(
            <Progress progress={0} duration={100} thumbnail={{ type: 'video' }} source="demo.mp4" onSeek={vi.fn()} />
        )
        const bar = screen.getByLabelText('进度条')
        mockBarRect(bar)
        fireEvent.pointerMove(bar, { ...pointer, clientX: 200 })
        await act(async () => {})
        expect(container.querySelector('img')).toBeNull()
    })

    it('快速移动后补取最后停留的位置，不显示旧位置的缩略图', async () => {
        vi.useFakeTimers()
        try {
            getFrame.mockResolvedValueOnce('first.jpg').mockResolvedValueOnce('last.jpg')
            const { container } = render(
                <Progress
                    progress={0}
                    duration={100}
                    thumbnail={{ type: 'video' }}
                    source="demo.mp4"
                    onSeek={vi.fn()}
                />
            )
            const bar = screen.getByRole('slider')
            mockBarRect(bar)
            expect(getFrame).not.toHaveBeenCalled()
            fireEvent.pointerMove(bar, { ...pointer, clientX: 80 })
            await act(async () => {})
            expect(container.querySelector('img')?.getAttribute('src')).toBe('first.jpg')
            fireEvent.pointerMove(bar, { ...pointer, clientX: 160 })
            fireEvent.pointerMove(bar, { ...pointer, clientX: 400 })
            expect(container.querySelector('img')).toBeNull()
            await act(async () => {
                await vi.advanceTimersByTimeAsync(300)
            })
            expect(getFrame).toHaveBeenCalledTimes(2)
            expect(getFrame).toHaveBeenLastCalledWith(50)
            expect(container.querySelector('img')?.getAttribute('src')).toBe('last.jpg')
        } finally {
            vi.useRealTimers()
        }
    })

    it('无缩略图配置时不渲染预览图', () => {
        const { container } = render(<Progress progress={0} duration={100} onSeek={vi.fn()} />)
        const bar = screen.getByLabelText('进度条')
        mockBarRect(bar)
        fireEvent.pointerMove(bar, { ...pointer, clientX: 400 })
        expect(container.querySelector('img')).toBeNull()
        expect(container.querySelector('[style*="background-image"]')).toBeNull()
    })

    it('浮窗被钳位在容器内，且三角箭头指向实际悬停位置', () => {
        render(
            <Progress
                progress={0}
                duration={100}
                thumbnail={{ url: 'sprite.jpg', cols: 5, rows: 4, interval: 10 }}
                onSeek={vi.fn()}
            />
        )
        const bar = screen.getByLabelText('进度条')
        mockBarRect(bar)

        // 靠近左边缘：hoverX=10 → 钳位后 left=0，箭头钳位在圆角平直区起点(13)
        fireEvent.pointerMove(bar, { ...pointer, clientX: 10 })
        const tooltip = screen.getByText('00:01').parentElement!
        expect(tooltip.style.left).toBe('0px')
        const arrow = tooltip.children[tooltip.children.length - 1] as HTMLElement
        expect(parseFloat(arrow.style.left)).toBeCloseTo(13, 0)

        // 靠近右边缘：hoverX=790 → 钳位后 left=626，箭头钳位在圆角平直区终点(161)
        fireEvent.pointerMove(bar, { ...pointer, clientX: 790 })
        expect(tooltip.style.left).toBe('626px')
        expect(parseFloat(arrow.style.left)).toBeCloseTo(161, 0)
    })
})

describe('Progress 定位', () => {
    const setup = () => {
        const onSeek = vi.fn()
        const onProgressChange = vi.fn()
        const view = render(
            <Progress progress={40} duration={100} onSeek={onSeek} onProgressChange={onProgressChange} />
        )
        const bar = screen.getByRole('slider')
        mockBarRect(bar)
        return { bar, onSeek, onProgressChange, ...view }
    }

    it('悬停显示目标及相对播放时间的差值，不触发跳播或更改当前进度', () => {
        const { bar, onSeek, onProgressChange, rerender } = setup()
        fireEvent.pointerOver(bar, { ...pointer, clientX: 400 })
        expect(screen.getByText('00:50')).toBeDefined()
        expect(screen.getByText('快进 00:10')).toBeDefined()
        rerender(<Progress progress={55} duration={100} onSeek={onSeek} />)
        expect(screen.getByText('快退 00:05')).toBeDefined()
        expect(bar.getAttribute('aria-valuenow')).toBe('55')
        fireEvent.pointerLeave(bar, pointer)
        expect(screen.queryByText('00:50')).toBeNull()
        expect(onSeek).not.toHaveBeenCalled()
        expect(onProgressChange).not.toHaveBeenCalled()
    })

    it('整秒边界不因百分比误差多退一秒，未知时长不可定位', () => {
        const { bar, onSeek, rerender } = setup()
        fireEvent.pointerMove(bar, { ...pointer, clientX: 232 })
        expect(screen.getByText('00:29')).toBeDefined()
        expect(screen.getByText('快退 00:11')).toBeDefined()
        rerender(<Progress progress={40} duration={Infinity} onSeek={onSeek} />)
        fireEvent.pointerDown(bar, { ...pointer, clientX: 232 })
        fireEvent.pointerUp(bar, { ...pointer, clientX: 232 })
        expect(screen.queryByText('00:29')).toBeNull()
        expect(bar.getAttribute('aria-disabled')).toBe('true')
        expect(onSeek).not.toHaveBeenCalled()
    })

    it.each(['mouse', 'touch', 'pen'])('主指针 %s 拖出后松开只提交一次', (pointerType) => {
        const { bar, onSeek } = setup()
        const input = { ...pointer, pointerType }
        fireEvent.pointerDown(bar, { ...input, clientX: 80 })
        expect(bar.hasPointerCapture(7)).toBe(true)
        fireEvent.pointerMove(bar, { ...input, clientX: 400 })
        expect(screen.getByText('快进 00:10')).toBeDefined()
        fireEvent.pointerLeave(bar, input)
        fireEvent.pointerUp(bar, { ...input, pointerId: 9, clientX: 5 })
        expect(bar.dataset.seeking).toBe('true')
        expect(onSeek).not.toHaveBeenCalled()
        fireEvent.pointerUp(bar, { ...input, clientX: 900 })
        fireEvent.pointerUp(bar, { ...input, clientX: 12 })
        expect(bar.hasPointerCapture(7)).toBe(false)
        expect(bar.dataset.seeking).toBeUndefined()
        expect(onSeek).toHaveBeenCalledExactlyOnceWith(100)
    })

    it('副键、滚轮键和非主指针不抢占拖动', () => {
        const { bar, onSeek } = setup()
        for (const other of [{ button: 2 }, { button: 1 }, { isPrimary: false }]) {
            fireEvent.pointerDown(bar, { ...pointer, ...other, clientX: 400 })
            expect(bar.hasPointerCapture(7)).toBe(false)
            fireEvent.pointerUp(bar, { ...pointer, clientX: 420 })
        }
        expect(onSeek).not.toHaveBeenCalled()
    })

    it.each(['blur', 'cancel', 'lost', 'escape', 'source'])('取消 %s 后恢复最新播放进度并忽略迟到的松手', (reason) => {
        const { bar, onSeek, rerender } = setup()
        fireEvent.pointerDown(bar, { ...pointer, clientX: 80 })
        rerender(
            <Progress progress={42} duration={100} onSeek={onSeek} source={reason === 'source' ? 'b.mp4' : undefined} />
        )
        if (reason === 'blur') fireEvent.blur(window)
        if (reason === 'cancel') fireEvent.pointerCancel(bar, pointer)
        if (reason === 'lost') fireEvent.lostPointerCapture(bar, pointer)
        if (reason === 'escape') fireEvent.keyDown(bar, { key: 'Escape' })
        expect(bar.getAttribute('aria-valuenow')).toBe('42')
        expect(bar.dataset.seeking).toBeUndefined()
        fireEvent.pointerUp(bar, { ...pointer, clientX: 400 })
        expect(onSeek).not.toHaveBeenCalled()
    })

    it('拖动触摸不再交给画面手势，键盘快退仍可用', () => {
        const { bar, container, onSeek } = setup()
        const parentTouch = vi.fn()
        container.addEventListener('touchend', parentTouch)
        fireEvent.touchEnd(bar, { touches: [] })
        expect(parentTouch).not.toHaveBeenCalled()
        fireEvent.keyDown(bar, { key: 'ArrowLeft' })
        expect(onSeek).toHaveBeenCalledExactlyOnceWith(35)
    })
})
