import { expect } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { loginCreator } from './realWatchHistory'

export async function verifyRealWatchLater(
  page: Page,
  browser: Browser,
  baseURL: string | undefined,
  creator: { token: string; user: { id: number } },
  video: { id: number; title: string },
) {
  const secondDevice = await browser.newContext({ baseURL })
  try {
    const button = page.getByRole('button', { name: '稍后再看', exact: true })
    await button.click()
    await expect(page.getByRole('button', { name: '已加入稍后再看', exact: true })).toHaveAttribute('aria-pressed', 'true')

    const secondPage = await secondDevice.newPage()
    const secondCreator = await loginCreator(secondPage, '/watch-later')
    expect(secondCreator.user.id).toBe(creator.user.id)
    const savedVideo = secondPage.getByRole('link', { name: video.title, exact: true })
    await expect(savedVideo).toBeVisible()
    await secondPage.locator('article').filter({ has: savedVideo }).getByRole('button', { name: '移除', exact: true }).click()
    await expect(savedVideo).toHaveCount(0)
    await page.reload()
    await expect(button).toBeEnabled()
    await expect(button).toHaveAttribute('aria-pressed', 'false')
  } finally {
    try {
      await page.request.delete(`/api/video/watch-later/${video.id}`, {
        headers: { satoken: creator.token, 'X-Watch-Later-Account': String(creator.user.id) },
      })
    } finally {
      await secondDevice.close()
    }
  }
}
