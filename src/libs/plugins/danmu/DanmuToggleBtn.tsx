import { MessageSquare, MessageSquareOff } from 'lucide-react'
import { useStore } from 'zustand'

import { usePlayerIcons } from '../../react/context'
import controlStyles from '../../styles/controls.module.scss'
import type { DanmuAPI } from './state'

/** 弹幕开关按钮 */
export const DanmuToggleBtn = ({ api }: { api: DanmuAPI }) => {
    const isVisible = useStore(api.store, (state) => state.isVisible)
    const icons = usePlayerIcons()

    return (
        <button
            className={`${controlStyles.iconBtn} ${isVisible ? controlStyles.active : ''}`}
            onClick={api.toggleVisible}
            aria-label={isVisible ? '关闭弹幕' : '开启弹幕'}
        >
            {isVisible ? (icons.danmuOnIcon ?? <MessageSquare />) : (icons.danmuOffIcon ?? <MessageSquareOff />)}
        </button>
    )
}
