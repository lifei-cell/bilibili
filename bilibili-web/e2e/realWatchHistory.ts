import { expect } from '@playwright/test'
import type { APIRequestContext, APIResponse, Browser, Locator, Page } from '@playwright/test'

interface CreatorSession {
  token: string
  user: { id: number }
}

export async function loginCreator(page: Page, destination: '/upload' | '/history' | '/watch-later'): Promise<CreatorSession> {
  await page.goto(destination)
  await expect(page).toHaveURL(/\/auth\?redirect=/)
  await page.getByPlaceholder('请输入用户名').fill(process.env.E2E_USERNAME || 'demo_alice')
  await page.getByPlaceholder('至少 8 位字符').fill(process.env.E2E_PASSWORD || 'Demo@123')
  const response = page.waitForResponse(result => result.url().endsWith('/api/user/login'))
  await page.locator('.submit-button').click()
  const login = await expectSuccess(await response)
  await expect(page).toHaveURL(new RegExp(`${destination}$`))
  return login
}

async function expectSuccess(response: APIResponse | Awaited<ReturnType<Page['waitForResponse']>>) {
  expect(response.ok(), `HTTP ${response.status()} ${response.url()}`).toBe(true)
  const body = await response.json()
  expect(body.success, body.errorMsg || response.url()).toBe(true)
  return body.data
}

function pauseAt(video: Locator, seconds: number) {
  return video.evaluate(async (element, position) => {
    const player = element as HTMLVideoElement
    player.pause()
    if (Math.abs(player.currentTime - position) >= 0.01) {
      await new Promise<void>(resolve => {
        player.addEventListener('seeked', () => resolve(), { once: true })
        player.currentTime = position
      })
    }
    await player.play()
    player.pause()
    return player.currentTime
  }, seconds)
}

export async function verifyRealWatchHistory(
  page: Page,
  browser: Browser,
  request: APIRequestContext,
  baseURL: string | undefined,
  creator: CreatorSession,
  video: { id: number; title: string },
) {
  const resource = `/api/video/history/${video.id}`
  const headers = { satoken: creator.token, 'X-Watch-History-Account': String(creator.user.id) }
  const player = page.locator('video')
  await expect.poll(() => player.evaluate(element => {
    const media = element as HTMLVideoElement
    return media.videoWidth > 0 && media.played.length > 0
  })).toBe(true)
  const sampled = await pauseAt(player, 1.25)
  let savedPosition = 0
  await expect.poll(async () => {
    const state = await expectSuccess(await request.get(resource, { headers }))
    savedPosition = (state.progress?.positionMs ?? 0) / 1000
    return Math.abs(savedPosition - sampled)
  }).toBeLessThanOrEqual(0.12)

  const other = await browser.newContext({ baseURL })
  try {
    const second = await other.newPage()
    const sameCreator = await loginCreator(second, '/history')
    expect(sameCreator.user.id).toBe(creator.user.id)
    const historyLink = second.getByRole('link', { name: video.title, exact: true })
    await expect(historyLink.getByText(/^继续观看 ·/)).toBeVisible()
    await second.getByRole('link', { name: 'BiliCloud 首页' }).click()
    const shelf = second.getByRole('region', { name: '继续观看' })
    const resumeLink = shelf.getByRole('link', { name: video.title, exact: true })
    // The shelf and the single-entry state endpoint are independent reads. A
    // heartbeat can persist a slightly newer position between them, so compare
    // within the same tolerance used for the resume position above.
    const resumeProgress = resumeLink.getByRole('progressbar')
    await expect(resumeProgress).toBeVisible()
    await expect.poll(async () => Math.abs(
      Number(await resumeProgress.getAttribute('value')) - Math.round(savedPosition * 1000),
    )).toBeLessThanOrEqual(120)
    await second.evaluate(() => {
      const captureResume = (event: Event) => {
        if (event.target instanceof HTMLVideoElement && event.target.currentTime > 0.25) {
          document.body.dataset.resumedAt = String(event.target.currentTime)
          event.target.pause()
          document.removeEventListener('seeked', captureResume, true)
        }
      }
      document.addEventListener('seeked', captureResume, true)
    })
    await resumeLink.click()
    await expect.poll(() => second.locator('body').getAttribute('data-resumed-at')).not.toBeNull()
    const resumedAt = Number(await second.locator('body').getAttribute('data-resumed-at'))
    expect(Math.abs(resumedAt - savedPosition)).toBeLessThanOrEqual(0.15)

    await second.getByRole('link', { name: '观看历史' }).click()
    await second.locator('article').filter({ has: historyLink }).getByRole('button', { name: '删除记录' }).click()
    await expect(historyLink).toHaveCount(0)
    const deleted = await expectSuccess(await request.get(resource, { headers }))
    expect(deleted.progress).toBeNull()
  } finally {
    await other.close()
  }

  const stale = page.waitForResponse(response => new URL(response.url()).pathname === resource
    && response.request().method() === 'PUT' && response.status() === 409)
  await pauseAt(player, 0.35)
  await stale
  await expect(page.getByText(/观看进度已在其他设备更新/)).toBeVisible()
  await page.getByRole('link', { name: '观看历史' }).click()
  await expect(page.locator('section.library-page')).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('link', { name: video.title, exact: true })).toHaveCount(0)
}
