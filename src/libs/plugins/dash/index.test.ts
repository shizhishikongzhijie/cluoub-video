import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { createPlayer } from '../../core/createPlayer'
import type { PlayerInstance, PlayerSource } from '../../core/types'
import { dashPlugin } from './index'

const create = vi.hoisted(() => vi.fn())
vi.mock('dashjs', () => ({ default: { MediaPlayer: () => ({ create }) } }))

const makeEngine = () => {
    const handlers = new Map<string, (event: unknown) => void>()
    return {
        initialize: vi.fn(),
        extend: vi.fn(),
        reset: vi.fn(),
        updateSettings: vi.fn(),
        setQualityFor: vi.fn(),
        getBitrateInfoListFor: vi.fn(() => [] as { qualityIndex: number; height: number }[]),
        on: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler),
        emit: (name: string, event?: unknown) => handlers.get(name)?.(event)
    }
}

const tracks = [
    { qualityIndex: 0, height: 180 },
    { qualityIndex: 1, height: 360 }
]
const files = [
    { src: 'one.mpd', quality: '720P' },
    { src: 'two.mpd', quality: '480P' }
]
const onQualityChange = vi.fn()
let player: PlayerInstance

function resize(height: number, paused = true, readyState = 4) {
    Object.defineProperties(player.video, {
        videoHeight: { configurable: true, value: height },
        paused: { configurable: true, value: paused },
        readyState: { configurable: true, value: readyState }
    })
    player.video.dispatchEvent(new Event('resize'))
}

async function open(source: PlayerSource = 'one.mpd') {
    const dash = makeEngine()
    create.mockReturnValueOnce(dash)
    player = createPlayer({ source, plugins: [dashPlugin], onQualityChange })
    await vi.dynamicImportSettled()
    expect(dash.initialize).toHaveBeenCalledWith(player.video, 'one.mpd', false)
    return dash
}

beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
})

afterEach(() => {
    player.destroy()
    vi.restoreAllMocks()
    vi.resetAllMocks()
})

it('waits for initialized representations and only replaces buffered segments on a manual choice', async () => {
    const dash = await open()
    dash.emit('manifestLoaded')
    expect(dash.getBitrateInfoListFor).not.toHaveBeenCalled()
    dash.getBitrateInfoListFor.mockReturnValue(tracks)
    dash.emit('streamInitialized')
    expect(player.store.getState().qualities).toEqual([
        { key: '0', label: '180P' },
        { key: '1', label: '360P' }
    ])
    player.selectQuality('0')
    expect(dash.updateSettings).toHaveBeenCalledWith({ streaming: { abr: { autoSwitchBitrate: { video: false } } } })
    expect(dash.setQualityFor).toHaveBeenCalledWith('video', 0, true)
    player.selectQuality('auto')
    expect(dash.updateSettings).toHaveBeenLastCalledWith({ streaming: { abr: { autoSwitchBitrate: { video: true } } } })
    expect(dash.setQualityFor).toHaveBeenCalledOnce()
    dash.emit('qualityChangeRendered', { mediaType: 'video', newQuality: 1 })
    expect(onQualityChange).toHaveBeenCalledWith({ mode: 'auto', activeKey: '1', label: '360P' })
    expect(player.store.getState()).toMatchObject({ quality: 'auto', activeQuality: '1' })
})

it('shows a paused automatic resize without changing selection or duplicating the rendered callback', async () => {
    const dash = await open()
    dash.getBitrateInfoListFor.mockReturnValue(tracks)
    dash.emit('streamInitialized')
    dash.emit('qualityChangeRendered', { mediaType: 'video', newQuality: 1 })
    onQualityChange.mockClear()
    dash.emit('representationSwitch', { mediaType: 'video', currentRepresentation: { id: '0' } })
    expect(player.store.getState().activeQuality).toBe('1')
    resize(180)
    expect(player.store.getState()).toMatchObject({ quality: 'auto', activeQuality: '0' })
    expect(dash.updateSettings).not.toHaveBeenCalled()
    expect(dash.setQualityFor).not.toHaveBeenCalled()
    expect(onQualityChange).not.toHaveBeenCalled()
    const update = vi.fn()
    const unsubscribe = player.store.subscribe(update)
    resize(180)
    unsubscribe()
    expect(update).not.toHaveBeenCalled()
    dash.emit('qualityChangeRendered', { mediaType: 'video', newQuality: 0 })
    expect(onQualityChange).toHaveBeenCalledExactlyOnceWith({ mode: 'auto', activeKey: '0', label: '180P' })
})

it('leaves manual, playing, undecoded and ambiguous resolutions to dash.js', async () => {
    const dash = await open()
    dash.getBitrateInfoListFor.mockReturnValue(tracks)
    dash.emit('streamInitialized')
    dash.emit('qualityChangeRendered', { mediaType: 'video', newQuality: 1 })
    resize(180, false)
    resize(180, true, 1)
    resize(0)
    resize(720)
    expect(player.store.getState().activeQuality).toBe('1')
    player.selectQuality('1')
    resize(180)
    expect(player.store.getState()).toMatchObject({ quality: '1', activeQuality: '1' })
    player.selectQuality('auto')
    dash.getBitrateInfoListFor.mockReturnValue([...tracks, { qualityIndex: 2, height: 180 }])
    dash.emit('streamInitialized')
    resize(180)
    expect(player.store.getState()).toMatchObject({ quality: 'auto', activeQuality: '1' })
})

it('detaches the old video listener on a single MPD switch and uses the new period’s quality index', async () => {
    const first = await open()
    first.getBitrateInfoListFor.mockReturnValue(tracks)
    first.emit('streamInitialized')
    const remove = vi.spyOn(player.video, 'removeEventListener')
    const next = makeEngine()
    create.mockReturnValueOnce(next)
    player.updateSource('next.mpd')
    await vi.dynamicImportSettled()
    expect(remove).toHaveBeenCalledWith('resize', expect.any(Function))
    next.getBitrateInfoListFor.mockReturnValue([{ qualityIndex: 4, height: 180 }, tracks[1]])
    next.emit('streamInitialized')
    resize(180)
    expect(player.store.getState().activeQuality).toBe('4')
})

it('does not offer a quality menu for one track or an empty period', async () => {
    const dash = await open()
    for (const rows of [tracks, tracks.slice(0, 1), []]) {
        dash.getBitrateInfoListFor.mockReturnValue(rows)
        dash.emit('streamInitialized')
        expect(player.store.getState().qualities).toHaveLength(rows.length === 2 ? 2 : 0)
        if (rows.length < 2) {
            resize(180)
            expect(player.store.getState().activeQuality).toBe('auto')
        }
    }
})

it('keeps file choices and their selected index when the MPD reports its own tracks', async () => {
    const first = await open(files)
    const second = makeEngine()
    create.mockReturnValueOnce(second)
    player.selectQuality('1')
    await vi.dynamicImportSettled()
    expect(second.initialize).toHaveBeenCalledWith(player.video, 'two.mpd', false)
    for (const dash of [first, second]) {
        dash.getBitrateInfoListFor.mockReturnValue(tracks)
        dash.emit('streamInitialized')
        dash.emit('qualityChangeRendered', { mediaType: 'video', newQuality: 0 })
    }
    resize(180)
    expect(player.store.getState()).toMatchObject({
        qualities: [
            { key: '0', label: '720P' },
            { key: '1', label: '480P' }
        ],
        quality: '1',
        activeQuality: '1'
    })
    expect(onQualityChange).toHaveBeenCalledOnce()
})

it('ignores late initialization and rendered events after replacing a single MPD', async () => {
    const first = await open()
    const next = makeEngine()
    create.mockReturnValueOnce(next)
    player.updateSource('next.mpd')
    await vi.dynamicImportSettled()
    expect(first.reset).toHaveBeenCalledOnce()
    next.emit('streamInitialized')
    first.getBitrateInfoListFor.mockReturnValue(tracks)
    first.emit('streamInitialized')
    first.emit('qualityChangeRendered', { mediaType: 'video', newQuality: 1 })
    expect(player.store.getState()).toMatchObject({ qualities: [], activeQuality: 'auto' })
    expect(onQualityChange).not.toHaveBeenCalled()
})
