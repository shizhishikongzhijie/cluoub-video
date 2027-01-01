import { useEffect, useState } from 'react'

import { type PlayerScreenMode, usePlayerIcons } from '../react/context'
import styles from '../styles/controls.module.scss'

const screenModeActions = {
    normal: {
        label: '切换宽屏',
        icon: 'wideScreenIcon',
        path: 'M4 7h16q2 0 2 2v6q0 2-2 2H4q-2 0-2-2V9q0-2 2-2ZM7 3.5h10M7 20.5h10'
    },
    wide: {
        label: '切换小窗',
        icon: 'smallScreenIcon',
        path: 'M7.5 8.5h9q1 0 1 1v5q0 1-1 1h-9q-1 0-1-1v-5q0-1 1-1ZM2 3l3 3M2 6h3V3M22 21l-3-3m3 0h-3v3'
    },
    small: {
        label: '恢复常规',
        icon: 'normalScreenIcon',
        path: 'M5 5.5h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2v-9q0-2 2-2Z'
    }
} as const

export function ScreenModeButton({ screenMode, onClick }: { screenMode: PlayerScreenMode; onClick: () => void }) {
    const { label, icon, path } = screenModeActions[screenMode]
    const icons = usePlayerIcons()
    const [showHint, setShowHint] = useState(false)

    useEffect(() => {
        if (!showHint) return
        // The pointer can hover the button while keyboard focus is elsewhere.
        const dismiss = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setShowHint(false)
        }
        document.addEventListener('keydown', dismiss)
        return () => document.removeEventListener('keydown', dismiss)
    }, [showHint])

    return (
        <button
            type="button"
            className={screenMode === 'normal' ? styles.iconBtn : `${styles.iconBtn} ${styles.active}`}
            aria-label={label}
            onClick={onClick}
            onMouseEnter={() => setShowHint(true)}
            onMouseLeave={(event) => {
                if (!event.currentTarget.matches(':focus-visible')) setShowHint(false)
            }}
            onFocus={(event) => {
                if (event.currentTarget.matches(':focus-visible')) setShowHint(true)
            }}
            onBlur={() => setShowHint(false)}
        >
            {icons[icon] ?? (
                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.9}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <path d={path} />
                </svg>
            )}
            <span className={styles.screenHint} data-visible={showHint} aria-hidden="true">
                {label}
            </span>
        </button>
    )
}
