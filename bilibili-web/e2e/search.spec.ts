import { expect, test, type Page, type Route } from '@playwright/test'

const createTime = '2026-11-28T10:00:00'

function respond(route: Route, data: unknown, total?: number) {
  return route.fulfill({ json: { success: true, data, total } })
}

async function mockSearch(page: Page) {
  await page.route(/^https?:\/\/[^/]+\/api\//, route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/user/refresh') {
      return route.fulfill({ status: 401, json: { success: false, errorMsg: '请先登录' } })
    }
    if (url.pathname === '/api/category/list') {
      return respond(route, [{ id: 8, parentId: 0, name: '科技', sort: 1 }])
    }
    if (url.pathname === '/api/video/list') {
      const title = url.searchParams.get('categoryId') === '8' ? '科技分区视频' : '公开视频'
      return respond(route, [{
        id: 1, title, coverUrl: '/favicon.ico', duration: 60, authorName: '测试作者',
        viewCount: 5, danmuCount: 0, createTime,
      }], 1)
    }
    if (url.pathname === '/api/search') {
      const title = url.searchParams.get('keyword')
      expect(title).toBeTruthy()
      return respond(route, [{
        id: 2, title, description: '搜索结果简介', tags: [], categoryId: 8,
        userId: 11, viewCount: 4, likeCount: 2, createTime,
      }], 1)
    }
    return respond(route, [])
  })
}

test('header suggestions ignore a stale lookup and support keyboard search and fallback', async ({ page }) => {
  await mockSearch(page)
  let release = () => {}
  const delayed = new Promise<void>(resolve => { release = resolve })
  await page.route(url => url.pathname === '/api/search/suggest', async route => {
    const query = new URL(route.request().url()).searchParams.get('keyword')
    if (query === 'old') {
      await delayed
      await respond(route, ['旧建议'])
    } else if (query === 'Java') {
      await respond(route, ['Java 入门', 'Java 并发'])
    } else {
      await route.fulfill({ status: 503, json: { success: false, errorMsg: '建议暂不可用' } })
    }
  })
  await page.goto('/')
  const header = page.getByRole('combobox', { name: '站内搜索' })
  const requested = page.waitForRequest(req => isSuggestionFor(req.url(), 'old'))
  await header.fill('old')
  await requested
  try {
    await header.fill('Java')
    await expect(page.getByRole('option')).toHaveText(['Java 入门', 'Java 并发'])
  } finally {
    release()
  }
  await header.press('ArrowDown')
  await header.press('ArrowDown')
  await expect(page.getByRole('option', { selected: true })).toHaveText('Java 并发')
  await header.press('Enter')
  await expect(page.getByRole('heading', { name: '“Java 并发” 的搜索结果' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Java 并发', exact: true })).toBeVisible()

  const field = page.getByRole('combobox', { name: '搜索视频' })
  const unavailable = page.waitForResponse(res => isSuggestionFor(res.url(), 'Manual'))
  await field.fill('Manual')
  expect((await unavailable).status()).toBe(503)
  await expect(page.getByRole('listbox', { name: '搜索建议' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '“Java 并发” 的搜索结果' })).toBeVisible()
  await field.press('Enter')
  await expect(page.getByRole('heading', { name: '“Manual” 的搜索结果' })).toBeVisible()
})

function isSuggestionFor(value: string, keyword: string) {
  const url = new URL(value)
  return url.pathname === '/api/search/suggest' && url.searchParams.get('keyword') === keyword
}

test.describe('mobile search', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('opens from navigation, browses a category and selects a title by touch', async ({ page }) => {
    await mockSearch(page)
    await page.route(url => url.pathname === '/api/search/suggest', route => respond(route, ['摄影入门']))
    await page.goto('/')
    await page.getByRole('button', { name: '导航菜单' }).tap()
    await page.getByRole('link', { name: '搜索视频' }).tap()
    await expect(page.getByRole('heading', { name: '发现全部内容' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '公开视频', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '科技', exact: true }).tap()
    await expect(page.getByRole('heading', { name: '科技分区视频' })).toBeVisible()
    const sorted = page.waitForRequest(req => {
      const url = new URL(req.url())
      return url.pathname === '/api/video/list' && url.searchParams.get('sort') === 'hot'
        && url.searchParams.get('categoryId') === '8'
    })
    await page.getByRole('combobox', { name: '排序' }).selectOption('hot')
    await sorted

    const field = page.getByRole('combobox', { name: '搜索视频' })
    await field.fill('摄影')
    await expect(page.getByRole('option', { name: '摄影入门' })).toBeVisible()
    await field.press('Escape')
    await expect(field).toHaveAttribute('aria-expanded', 'false')
    await field.fill('摄影入')
    await page.getByRole('option', { name: '摄影入门' }).tap()
    await expect(page.getByRole('heading', { name: '“摄影入门” 的搜索结果' })).toBeVisible()
    expect(new URL(page.url()).searchParams.get('categoryId')).toBe('8')
    expect(new URL(page.url()).searchParams.get('sort')).toBe('hot')
  })
})
