import { expect, test } from '@playwright/test'

test('default UI keeps real keyboard controls and MP4 quality switching', async ({ page }) => {
    await page.goto('?quality=1#/default')
    const player = page.locator('[class*="videoContainer"]').first()
    const video = player.locator('video')
    await expect(video).toBeVisible()
    await expect(page.getByLabel('画质', { exact: true })).toContainText('原画')

    await video.evaluate((element: HTMLVideoElement) => {
        element.currentTime = 2
        element.volume = 0.4
        element.playbackRate = 1.5
    })
    await page.getByLabel('画质', { exact: true }).hover()
    await page.getByRole('menuitemradio', { name: '720P' }).click()
    await expect(page.getByLabel('画质', { exact: true })).toContainText('720P')
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.volume)).toBe(0.4)
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.playbackRate)).toBe(1.5)

    await player.focus()
    await page.keyboard.press('Space')
    await expect(page.getByLabel('暂停', { exact: true })).toBeVisible()
    await page.keyboard.press('Space')
    await expect(page.getByLabel('播放', { exact: true })).toBeVisible()
})

test('Headless demo uses live player state and custom controls', async ({ page }) => {
    await page.goto('./#/headless')
    await expect(page.getByText('同一个播放内核，自定义控制栏与主题')).toBeVisible()
    const video = page.locator('.headless-player video')
    await expect(video).toBeVisible()
    await page.getByRole('button', { name: '播放' }).click()
    await expect(page.getByRole('button', { name: '暂停' })).toBeVisible()
    await page.getByLabel('音量').fill('0.35')
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.volume)).toBeCloseTo(0.35)
})

test('plugin runtime isolates failures from the default UI', async ({ page }) => {
    await page.goto('?pluginError=1#/default')
    await expect(page.getByTestId('plugin-error')).toHaveText('demo-failure:runtime')
    await expect(page.getByLabel('播放', { exact: true })).toBeVisible()
})

test('390px viewport has no horizontal overflow and touch seeking stays active', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('#/default')
    const player = page.locator('[class*="videoContainer"]').first()
    const video = player.locator('video')
    await video.evaluate((element: HTMLVideoElement) => {
        Object.defineProperty(element, 'duration', { configurable: true, value: 120 })
        element.currentTime = 20
        element.dispatchEvent(new Event('timeupdate'))
    })
    // Dispatch real touch input to a visible point in the picture. The container also
    // holds controls and menus whose gestures must never seek the video.
    await player.scrollIntoViewIfNeeded()
    const bounds = await player.boundingBox()
    if (!bounds) throw new Error('Player is not visible')
    const cdp = await page.context().newCDPSession(page)
    const swipe = async (x: number, y: number) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
        for (const dx of [16, 48, 76, 100]) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y }] })
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const play = await player.getByLabel('播放', { exact: true }).boundingBox()
    if (!play) throw new Error('Play control is not visible')
    await swipe(play.x + play.width / 2, play.y + play.height / 2)
    expect(await video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeCloseTo(20)
    await swipe(bounds.x + 80, bounds.y + bounds.height / 3)
    await cdp.detach()
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(20)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
