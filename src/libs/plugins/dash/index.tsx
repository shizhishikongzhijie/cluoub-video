import { optionalString, parseConfigObject } from '../../core/config'
import { definePlugin } from '../../core/plugin'
import { createStreamingPlugin, type StreamingSourceEngine } from '../streaming/createStreamingPlugin'

export interface DashConfig {
    dataPrefix?: string
}

const parseDashConfig = (input: unknown): Required<DashConfig> => {
    const config = parseConfigObject(input, 'dash', ['dataPrefix'])
    return { dataPrefix: optionalString(config, 'dataPrefix', '') }
}

/** DASH 播放与画质控制插件。dashjs 保持为可选 peer dependency。 */
export const dashPlugin = definePlugin<DashConfig>({
    id: 'dash',
    schema: { parse: parseDashConfig },
    setup: (context, config) => {
        const dataPrefix = (config as Required<DashConfig>).dataPrefix
        const safeDataPrefix = dataPrefix && !dataPrefix.endsWith('/') ? `${dataPrefix}/` : dataPrefix

        return createStreamingPlugin(context, {
            isStreamSrc: (src) => /\.mpd(\?|$)/i.test(src),
            createEngine: async (src, player, signal): Promise<StreamingSourceEngine> => {
                const dashjsModule = await import('dashjs')
                if (signal.aborted) throw new DOMException('DASH setup aborted', 'AbortError')
                const dash = dashjsModule.default.MediaPlayer().create()
                dash.initialize(player.video, src, false)

                dash.extend(
                    'RequestModifier',
                    () => ({
                        modifyRequestHeader: (xhr: XMLHttpRequest) => xhr,
                        modifyRequestURL: (url: string) => {
                            if (safeDataPrefix && url && !/^https?:\/\//.test(url) && !url.startsWith('/')) {
                                return safeDataPrefix + url
                            }
                            return url
                        }
                    }),
                    true
                )

                let disposed = false
                const controlsTracks = () => {
                    // A file list has its own quality keys, even if every file is an MPD.
                    const { source, playlist } = player.options
                    const current = playlist?.[player.store.getState().playlistIndex]?.source ?? source
                    return !disposed && !signal.aborted && !(Array.isArray(current) && current.length > 1)
                }

                let tracks: { qualityIndex: number; height: number }[] = []
                // dash.js has parsed the MPD at manifestLoaded, but its video tracks are not ready yet.
                dash.on('streamInitialized', () => {
                    if (!controlsTracks()) return
                    tracks = dash.getBitrateInfoListFor('video')
                    const qualities = tracks.map((track) => ({
                        key: String(track.qualityIndex),
                        label: `${track.height}P`
                    }))
                    player.store.setState({ qualities: qualities.length > 1 ? qualities : [] })
                })

                // A paused frame can resize before dash.js reports the switch on the next timeupdate.
                // Only refresh the automatic label. The rendered event owns the public callback.
                const syncPausedFrame = () => {
                    const { video } = player
                    if (!controlsTracks() || !video.paused || video.readyState < 2 || !video.videoHeight) return
                    const { quality, activeQuality } = player.store.getState()
                    if (quality !== 'auto' || tracks.length < 2) return
                    const matches = tracks.filter((track) => track.height === video.videoHeight)
                    if (matches.length !== 1) return
                    const key = String(matches[0].qualityIndex)
                    if (key !== activeQuality) player.store.setState({ activeQuality: key })
                }
                player.video.addEventListener('resize', syncPausedFrame)

                dash.on('qualityChangeRendered', (event: { mediaType?: string; newQuality?: number }) => {
                    if (!controlsTracks() || event.mediaType !== 'video' || event.newQuality === undefined) return
                    const activeKey = String(event.newQuality)
                    const { quality, qualities } = player.store.getState()
                    const label = qualities.find((item) => item.key === activeKey)?.label ?? activeKey
                    player.store.setState({ activeQuality: activeKey })
                    player.options.onQualityChange?.({ mode: quality, activeKey, label })
                })

                return {
                    setQuality: (quality) => {
                        if (!controlsTracks()) return
                        const auto = quality === 'auto'
                        dash.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: auto } } } })
                        if (!auto) dash.setQualityFor('video', Number.parseInt(quality, 10), true)
                    },
                    dispose: () => {
                        disposed = true
                        player.video.removeEventListener('resize', syncPausedFrame)
                        dash.reset()
                    }
                }
            }
        })
    }
})
