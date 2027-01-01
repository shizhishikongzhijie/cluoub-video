import { useEffect, useRef, useState } from 'react'

import { createPlayer } from '../core/createPlayer'
import type { PlayerInstance } from '../core/types'
import type { CluoubVideoProps } from '../types'
import { resolveSource } from '../utils/source'

const optionKeys = [
    'autoPlay',
    'loop',
    'muted',
    'poster',
    'persist',
    'autoNext',
    'onPlay',
    'onPause',
    'onEnded',
    'onError',
    'onPluginError',
    'onQualityChange',
    'onPlaylistChange'
] as const

export const usePlayer = (config: CluoubVideoProps): PlayerInstance | null => {
    const [player, setPlayer] = useState<PlayerInstance | null>(null)
    const initialConfig = useRef(config)
    const previousConfig = useRef<CluoubVideoProps | null>(null)

    useEffect(() => {
        const instance = createPlayer(initialConfig.current)
        previousConfig.current = initialConfig.current
        setPlayer(instance)
        return () => {
            instance.destroy()
            setPlayer(null)
        }
    }, [])

    useEffect(() => {
        if (!player) return
        const previous = previousConfig.current
        previousConfig.current = config
        if (!previous) return

        if (config.playlist !== previous.playlist) {
            player.updatePlaylist(config.playlist ?? [])
        } else if (
            config.source !== previous.source ||
            resolveSource(config.source) !== resolveSource(previous.source)
        ) {
            player.updateSource(config.source)
        }

        if (config.plugins !== previous.plugins) player.plugins.set(config.plugins)

        // 只同步外部变化的选项。省略未变的键保留用户选择，移除属性则显式传入 undefined。
        const changed = optionKeys.filter((key) => config[key] !== previous[key])
        if (changed.length) player.updateOptions(Object.fromEntries(changed.map((key) => [key, config[key]])))
    }, [config, player])

    return player
}
