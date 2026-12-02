import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { mockCollections } from './mockCollections'

const user = { id: 11, username: 'creator', nickname: 'Creator', avatar: '', role: 'user' }
const ok = (data: unknown) => ({ success: true, errorMsg: null, data, total: null })
const apiLogs = new WeakMap<Page, string[]>()
type MockProgress = { positionMs: number; durationMs: number; completed: boolean }
type MockHistory = Map<number, { revision: string; progress: MockProgress | null }>

test.beforeEach(async ({ page }) => {
  const logs: string[] = []
  apiLogs.set(page, logs)
  page.on('response', response => {
    const path = new URL(response.url()).pathname
    if (path.startsWith('/api/')) logs.push(`${response.status()} ${response.request().method()} ${path}`)
  })
  await page.addInitScript(() => {
    const scope = window as unknown as { socketUrls: string[]; WebSocket: typeof WebSocket }
    scope.socketUrls = []
    const NativeWebSocket = window.WebSocket
    class FakeSocket {
      static OPEN = 1
      readyState = 1
      onopen: (() => void) | null = null
      onclose: (() => void) | null = null
      onerror: (() => void) | null = null
      onmessage: ((event: { data: string }) => void) | null = null
      constructor(url: string) {
        scope.socketUrls.push(url)
        const sequence = scope.socketUrls.length
        setTimeout(() => {
          this.onopen?.()
          if (sequence === 1) setTimeout(() => this.onclose?.(), 100)
          if (sequence === 2) setTimeout(() => this.onmessage?.({
            data: JSON.stringify({ type: 'danmu', data: { id: 88, userId: 12, content: '重连成功', color: '#FFFFFF', position: 0, fontSize: 25, videoTime: 0, sendTime: new Date().toISOString() } }),
          }), 100)
        }, 0)
      }
      send() {}
      close() {}
    }
    scope.WebSocket = new Proxy(NativeWebSocket, {
      construct(target, args) {
        if (String(args[0]).includes('/api/danmu/ws/')) return new FakeSocket(String(args[0])) as unknown as WebSocket
        return Reflect.construct(target, args)
      },
    })
  })
})

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach('api-log', { body: (apiLogs.get(page) || []).join('\n'), contentType: 'text/plain' })
  }
})

async function mockGateway(page: Page, options: {
  chunkRecovery?: boolean
  draftRecovery?: boolean
  watchHistory?: MockHistory
  failFirstReadAll?: boolean
  failFirstCollectionAdd?: boolean
} = {}) {
  const playableVideo = await readFile(new URL('./fixtures/black-2s.webm', import.meta.url))
  let loggedIn = false
  let refreshCount = 0
  let checkCount = 0
  let chunkCount = 0
  let analyticsRebuildCount = 0
  let transcodeCount = 0
  let followingHeadCount = 0
  let followingTailCount = 0
  let readAllCount = 0
  const readNotifications = new Set<string>()
  const submissions: unknown[] = []
  const watchHistory: MockHistory = options.watchHistory ?? new Map()
  const checkTokens: string[] = []
  await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const fulfill = (data: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(ok(data)) })
    if (path === '/api/user/refresh') {
      refreshCount += 1
      return loggedIn ? fulfill({ token: 'token-2', expiresIn: 3600, user })
        : route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ success: false, errorMsg: '请先登录', data: null, total: null }) })
    }
    if (path === '/api/user/login') { loggedIn = true; return fulfill({ token: 'token-1', expiresIn: 3600, user }) }
    if (path === '/api/user/me') return fulfill(user)
    if (path === '/api/user/profile/11') return fulfill({ ...user, signature: '', videoCount: 0, followerCount: 0, followingCount: 0, isFollowing: false })
    if (path === '/api/category/list') return fulfill([{ id: 8, parentId: 0, name: '科技', sort: 1 }])
    if (path === '/api/upload/check') {
      checkCount += 1
      checkTokens.push(request.headers().satoken || '')
      if (options.chunkRecovery && checkCount === 1) return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ success: false, errorMsg: '请先登录', data: null, total: null }) })
      return fulfill({ instant: false, videoId: null, sourceUrl: null, uploadId: 'upload-1', uploadedChunks: options.chunkRecovery && checkCount >= 3 ? [0] : [] })
    }
    if (path === '/api/upload/chunk') {
      chunkCount += 1
      if (options.chunkRecovery && chunkCount === 2) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, errorMsg: '网络中断', data: null, total: null }) })
      return fulfill({ chunkIndex: chunkCount - 1, uploaded: true })
    }
    if (path === '/api/upload/merge') return fulfill({ sourceUrl: 'upload/source.mp4', fileMd5: 'md5', transcodeTaskId: 'task-1', transcodeStatus: 'completed' })
    if (path === '/api/upload/transcode/task-1') {
      transcodeCount += 1
      if (options.draftRecovery && transcodeCount === 1) return fulfill({ taskId: 'task-1', status: 'processing' })
      if (options.draftRecovery && transcodeCount === 2) {
        return route.fulfill({ status: 503, json: { success: false, errorMsg: '转码状态暂时不可用', data: null } })
      }
      return fulfill({ taskId: 'task-1', status: 'completed', retryCount: 0, errorMessage: null, outputUrl: '/media/77.m3u8', coverUrl: null, nextRetryTime: null })
    }
    if (path === '/api/video/publish') {
      submissions.push(request.postDataJSON())
      return fulfill({ videoId: 77, status: 0 })
    }
    if (path.startsWith('/api/video/history')) {
      expect(request.headers()['x-watch-history-account']).toBe(String(user.id))
      if (path === '/api/video/history') {
        const params = new URL(request.url()).searchParams
        const entries = [...watchHistory].flatMap(([videoId, state]) => {
          const progress = state.progress
          if (!progress) return []
          if (params.get('unfinished') === 'true'
            && (progress.completed || progress.positionMs <= 0 || progress.positionMs >= progress.durationMs)) return []
          return [{ videoId, title: '测试作品', coverUrl: '', authorName: 'Creator', progress }]
        })
        return fulfill(entries.slice(0, Number(params.get('limit') || 100)))
      }
      if (path === '/api/video/history/import') {
        for (const item of request.postDataJSON().items as { videoId: number; progress: MockProgress }[]) {
          if (!watchHistory.has(item.videoId)) watchHistory.set(item.videoId, { revision: '1', progress: item.progress })
        }
        return fulfill(null)
      }
      const videoId = Number(path.split('/').at(-1))
      const state = watchHistory.get(videoId) ?? { revision: '0', progress: null }
      if (method === 'GET') return fulfill(state)
      const revision = String(Number(state.revision) + 1)
      if (method === 'DELETE') {
        watchHistory.set(videoId, { revision, progress: null })
        return fulfill(null)
      }
      if (request.postDataJSON().revision !== state.revision) {
        return route.fulfill({ status: 409, json: { success: false, errorMsg: '观看进度已变化' } })
      }
      watchHistory.set(videoId, { revision, progress: request.postDataJSON().progress })
      return fulfill(revision)
    }
    if (path === '/api/video/watch-later/77') {
      expect(request.headers()['x-watch-later-account']).toBe(String(user.id))
      return fulfill(false)
    }
    if (path === '/api/video/77') return fulfill({
      id: 77, title: '测试作品', description: '浏览器流程', coverUrl: '', duration: 2, categoryId: 8, tags: ['test'],
      author: { id: 11, nickname: 'Creator', avatar: '' },
      stats: { viewCount: 1, likeCount: 0, collectCount: 0, danmuCount: 0, commentCount: 0 },
    })
    if (path === '/api/video/77/play') return fulfill({ videoId: 77, defaultQuality: '480P', qualities: [
      { quality: '480P', url: '/media/480.webm' }, { quality: '720P', url: '/media/720.webm' },
    ], playToken: 'play-token' })
    if (path === '/api/comment/list/77' || path === '/api/danmu/list/77') return fulfill([])
    if (path === '/api/comment/thread/77/500') return fulfill({
      id: 499, userId: 11, nickname: 'Creator', content: '被回复的评论', likeCount: 0, createTime: '2026-11-27T10:00:00',
      replies: [{ id: 500, userId: 12, nickname: '小林', replyToId: 11, replyToNickname: 'Creator',
        content: '这个讲解很清楚', likeCount: 0, createTime: '2026-11-27T11:00:00' }],
    })
    if (path === '/api/like/status') return fulfill({ liked: false })
    if (path === '/api/follow/status/11') return fulfill({ isFollowing: false })
    if (path === '/api/danmu/ws-ticket/77') return fulfill({ ticket: 'ws-ticket', expiresIn: 60 })
    if (path === '/api/danmu/send') return fulfill({ danmuId: 99 })
    if (path === '/api/video/list' || path === '/api/video/user/11' || path === '/api/search/hot') return fulfill([])
    if (path === '/api/user/notifications/unread-count') return fulfill(2 - readNotifications.size)
    if (method === 'PUT' && path === '/api/user/notifications/read-all') {
      expect(request.headers()['x-notification-account']).toBe(String(user.id))
      if (++readAllCount === 1 && options.failFirstReadAll) {
        return route.fulfill({ status: 503, json: { success: false, errorMsg: '暂时无法标记已读' } })
      }
      readNotifications.add('/api/user/notifications/reply/500/read')
      readNotifications.add('/api/user/notifications/review/501/read')
      return fulfill(null)
    }
    if (method === 'PUT' && /^\/api\/user\/notifications\/(reply\/500|review\/501)\/read$/.test(path)) {
      readNotifications.add(path)
      return fulfill(null)
    }
    if (path === '/api/user/notifications') {
      const type = new URL(request.url()).searchParams.get('type')
      return fulfill({ nextCursor: null, items: type === 'reply' ? [{
        id: 500, videoId: 77, videoTitle: '测试作品', actorName: '小林', body: '这个讲解很清楚', createdAt: '2026-11-27T11:00:00',
        read: readNotifications.has('/api/user/notifications/reply/500/read'),
      }] : [{
        id: 501, videoId: 45, videoTitle: '需补充资料的作品', reviewStatus: 2, body: '请补充作品来源', createdAt: '2026-11-27T12:00:00',
        read: readNotifications.has('/api/user/notifications/review/501/read'),
      }] })
    }
    if (path === '/api/creator/submissions/45') return fulfill({
      id: 45, title: '需补充资料的作品', description: '', tags: [], status: 2,
      auditRemark: '请补充作品来源', updateTime: '2026-11-27T12:00:00',
    })
    if (path === '/api/creator/submissions' && method === 'GET') return fulfill({ records: [], total: 0 })
    if (path === '/api/video/following') {
      const params = new URL(request.url()).searchParams
      expect(params.has('userId')).toBe(false)
      const video = {
        id: 77, title: '关注作者的新投稿', authorName: '作者甲', coverUrl: '', duration: 2,
        viewCount: 12, danmuCount: 1, publishedAt: '2026-11-27T11:00:00',
      }
      if (params.has('beforeId')) {
        expect(params.get('beforeId')).toBe('77')
        expect(params.get('beforeTime')).toBe(video.publishedAt)
        followingTailCount += 1
        if (followingTailCount === 1) {
          return route.fulfill({ status: 503, json: { success: false, errorMsg: '动态暂时无法加载', data: null } })
        }
        return fulfill({ items: [{ ...video, id: 76, title: '关注作者的早期投稿' }], nextCursor: null })
      }
      followingHeadCount += 1
      return fulfill(followingHeadCount === 1
        ? { items: [video], nextCursor: { publishedAt: video.publishedAt, videoId: video.id } }
        : { items: [], nextCursor: null })
    }
    if (path === '/api/creator/analytics' && method === 'GET') return fulfill({
      startDate: '2026-09-16', endDate: '2026-09-22',
      totals: { viewCount: 12, likeCount: 3, collectCount: 2, commentCount: 1, danmuCount: 4 },
      trend: [
        { date: '2026-09-16', viewCount: 5, likeCount: 1, collectCount: 1, commentCount: 0, danmuCount: 2 },
        { date: '2026-09-22', viewCount: 7, likeCount: 2, collectCount: 1, commentCount: 1, danmuCount: 2 },
      ],
      topVideos: [{ videoId: 77, title: '测试作品', coverUrl: '', viewCount: 12, likeCount: 3, collectCount: 2, commentCount: 1, danmuCount: 4 }],
      lastAggregatedAt: '2026-09-22T12:00:00',
    })
    if (path === '/api/creator/analytics/rebuild' && method === 'POST') {
      analyticsRebuildCount += 1
      if (new URL(request.url()).searchParams.has('userId')) throw new Error('Creator analytics must not accept userId')
      return fulfill({
        startDate: '2026-09-16', endDate: '2026-09-22',
        totals: { viewCount: 13, likeCount: 3, collectCount: 2, commentCount: 1, danmuCount: 4 },
        trend: [{ date: '2026-09-22', viewCount: 13, likeCount: 3, collectCount: 2, commentCount: 1, danmuCount: 4 }],
        topVideos: [{ videoId: 77, title: '测试作品', coverUrl: '', viewCount: 13, likeCount: 3, collectCount: 2, commentCount: 1, danmuCount: 4 }],
        lastAggregatedAt: '2026-09-22T12:01:00',
      })
    }
    throw new Error(`Unexpected API request: ${method} ${path}`)
  })
  await mockCollections(page, user.id, options.failFirstCollectionAdd)
  await page.route('**/media/**', route => {
    const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range || '')
    const headers = { 'Accept-Ranges': 'bytes' }
    if (!range) return route.fulfill({ status: 200, contentType: 'video/webm', headers, body: playableVideo })

    const start = Number(range[1])
    const end = range[2] ? Math.min(Number(range[2]), playableVideo.length - 1) : playableVideo.length - 1
    return route.fulfill({
      status: 206, contentType: 'video/webm',
      headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${playableVideo.length}` },
      body: playableVideo.subarray(start, end + 1),
    })
  })
  return {
    get refreshCount() { return refreshCount }, get checkCount() { return checkCount },
    get chunkCount() { return chunkCount }, get analyticsRebuildCount() { return analyticsRebuildCount },
    get transcodeCount() { return transcodeCount }, checkTokens, submissions,
  }
}

async function login(page: Page, destination: string) {
  await page.goto(destination)
  await expect(page).toHaveURL(/\/auth\?redirect=/)
  await page.getByPlaceholder('请输入用户名').fill('creator')
  await page.getByPlaceholder('至少 8 位字符').fill('Password123')
  await page.locator('.submit-button').click()
  await expect(page).toHaveURL(new URL(destination, page.url()).href)
}

async function loginAndChooseVideo(page: Page) {
  await login(page, '/upload')
  await expect(page).toHaveURL(/\/upload$/)
  await page.locator('input[type=file]').setInputFiles({
    name: 'journey.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(5 * 1024 * 1024 + 16, 1),
  })
}

test('login, upload, publish, play and receive danmu after reconnect', async ({ page }) => {
  const gateway = await mockGateway(page)
  await loginAndChooseVideo(page)
  await page.getByRole('button', { name: '开始上传' }).click()
  await expect(page.getByText('文件已就绪').first()).toBeVisible()
  expect(gateway.chunkCount).toBe(2)
  await page.getByPlaceholder('多个标签用逗号分隔').fill('test')
  await page.getByRole('button', { name: '提交作品' }).click()
  await expect(page.getByText('作品已提交审核')).toBeVisible()

  await page.goto('/video/77')
  await expect(page.getByRole('heading', { name: '测试作品' })).toBeVisible()
  await expect(page.locator('video')).toHaveAttribute('src', '/media/480.webm')
  await expect.poll(() => page.locator('video').evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(0)
  await page.locator('.player-bar select').selectOption('720P')
  await expect(page.locator('video')).toHaveAttribute('src', '/media/720.webm')
  await expect.poll(() => page.evaluate(() => (window as unknown as { socketUrls: string[] }).socketUrls.length)).toBe(2)
  await expect(page.getByText('重连成功').first()).toBeVisible()
  await page.getByPlaceholder('发一条友善的弹幕吧').fill('我的弹幕')
  await page.locator('.player-bar button').click()
  await expect(page.getByText('我的弹幕').first()).toBeVisible()
})

test('401 refresh and interrupted chunk upload recover through the UI', async ({ page }) => {
  const gateway = await mockGateway(page, { chunkRecovery: true })
  await loginAndChooseVideo(page)
  await page.getByRole('button', { name: '开始上传' }).click()
  await expect(page.getByText('网络中断')).toBeVisible()
  await page.getByRole('button', { name: '开始上传' }).click()
  await expect(page.getByText('文件已就绪').first()).toBeVisible()
  expect(gateway.refreshCount).toBeGreaterThanOrEqual(2)
  expect(gateway.checkCount).toBe(3)
  expect(gateway.checkTokens).toEqual(['token-1', 'token-2', 'token-2'])
  expect(gateway.chunkCount).toBe(3)
})

test('upload draft restores text and the original transcode task after leaving the page', async ({ page }) => {
  const gateway = await mockGateway(page, { draftRecovery: true })
  await login(page, '/upload')
  const title = page.getByLabel('作品标题')
  const description = page.getByLabel('作品简介')
  const tags = page.getByLabel('视频标签')
  await title.fill('可恢复的投稿')
  await description.fill('离开页面后继续编辑')
  await tags.fill('恢复，视频')
  await expect(page.getByText('草稿已保存到当前浏览器。')).toBeVisible()
  await page.reload()
  await expect(title).toHaveValue('可恢复的投稿')

  await page.locator('input[type=file]').setInputFiles({
    name: 'draft.webm', mimeType: 'video/webm',
    buffer: await readFile(new URL('./fixtures/black-2s.webm', import.meta.url)),
  })
  await page.getByRole('button', { name: '开始上传' }).click()
  await expect.poll(() => gateway.transcodeCount).toBe(1)
  await expect(page.getByRole('button', { name: '等待转码完成' })).toBeDisabled()
  await page.reload()

  await expect(page.getByText('draft.webm')).toBeVisible()
  await expect(description).toHaveValue('离开页面后继续编辑')
  await expect(tags).toHaveValue('恢复，视频')
  await expect(page.getByRole('alert')).toContainText('转码状态暂时不可用')
  await page.getByRole('button', { name: '重试状态查询' }).click()
  await expect(page.getByRole('button', { name: '提交作品' })).toBeEnabled()
  await description.fill('恢复后继续写的简介')
  await page.getByRole('button', { name: '提交作品' }).click()
  await expect(page.getByText('作品已提交审核。')).toBeVisible()
  expect(gateway.chunkCount).toBe(1)
  expect(gateway.transcodeCount).toBe(3)
  expect(gateway.submissions).toEqual([expect.objectContaining({
    title: '可恢复的投稿', description: '恢复后继续写的简介', tags: ['恢复', '视频'],
    sourceUrl: 'upload/source.mp4', fileMd5: expect.stringMatching(/^[a-z0-9]{32}$/),
  })])

  await page.reload()
  await expect(title).toBeEmpty()
  await expect(page.getByRole('button', { name: '选择视频' })).toBeVisible()
})

test('home resumes across browser contexts and deleting history rejects a stale player', async ({ page, browser, baseURL }) => {
  const history: MockHistory = new Map()
  await mockGateway(page, { watchHistory: history })
  await page.goto('/')
  await expect(page.getByRole('region', { name: '继续观看' })).toHaveCount(0)
  await login(page, '/history')
  await expect(page.getByText('还没有观看记录')).toBeVisible()

  await page.goto('/video/77')
  const video = page.locator('video')
  await video.evaluate(element => { (element as HTMLVideoElement).playbackRate = 0.5 })
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(0.3)
  const position = await video.evaluate(async element => {
    const player = element as HTMLVideoElement
    player.pause()
    const seeked = new Promise<void>(resolve => player.addEventListener('seeked', () => resolve(), { once: true }))
    player.currentTime = 0.65
    await seeked
    await player.play()
    player.pause()
    return player.currentTime
  })

  await expect.poll(() => history.get(77)?.progress?.positionMs ?? 0).toBeGreaterThanOrEqual(Math.round(position * 1000))
  const otherDevice = await browser.newContext({ baseURL })
  try {
    const otherPage = await otherDevice.newPage()
    await mockGateway(otherPage, { watchHistory: history })
    await login(otherPage, '/history')
    await expect(otherPage.getByText(/^继续观看 ·/)).toBeVisible()
    await otherPage.getByRole('link', { name: 'BiliCloud 首页' }).click()
    const shelf = otherPage.getByRole('region', { name: '继续观看' })
    await expect(shelf.getByRole('progressbar')).toHaveAttribute('value', String(history.get(77)?.progress?.positionMs))
    await otherPage.evaluate(() => {
      document.addEventListener('seeked', event => {
        if (event.target instanceof HTMLVideoElement) {
          document.body.dataset.resumedAt = String(event.target.currentTime)
          event.target.pause()
        }
      }, { capture: true, once: true })
    })
    await shelf.getByRole('link', { name: '测试作品', exact: true }).click()
    await expect.poll(() => otherPage.locator('body').getAttribute('data-resumed-at')).not.toBeNull()
    expect(Number(await otherPage.locator('body').getAttribute('data-resumed-at'))).toBeCloseTo(position, 1)
    await otherPage.getByRole('link', { name: '观看历史' }).click()
    await otherPage.getByRole('button', { name: '删除记录' }).click()
    await expect(otherPage.getByText('还没有观看记录')).toBeVisible()
  } finally {
    await otherDevice.close()
  }

  await video.evaluate(async element => {
    const player = element as HTMLVideoElement
    const seeked = new Promise<void>(resolve => player.addEventListener('seeked', () => resolve(), { once: true }))
    player.currentTime = 0.2
    await seeked
    await player.play()
    player.pause()
  })
  await expect(page.getByText(/观看进度已在其他设备更新/)).toBeVisible()
  expect(history.get(77)?.progress).toBeNull()
  await page.getByRole('link', { name: '观看历史' }).click()
  await expect(page.getByText('还没有观看记录')).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  const shelfResponse = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === '/api/video/history' && url.searchParams.get('unfinished') === 'true'
  })
  await page.getByRole('link', { name: 'BiliCloud 首页' }).click()
  await shelfResponse
  await expect(page.getByRole('region', { name: '继续观看' })).toHaveCount(0)
  await page.getByRole('button', { name: '导航菜单' }).click()
  await page.getByRole('link', { name: '观看历史' }).click()
  await expect(page.getByRole('heading', { name: '观看历史' })).toBeVisible()
})

test('my collections filters folders and removes only the selected collection', async ({ page }) => {
  await mockGateway(page)
  await login(page, '/collections')
  await page.getByRole('link', { name: '头像' }).click()
  await page.getByRole('link', { name: '我的收藏' }).click()

  const videos = page.getByRole('link', { name: '测试作品', exact: true })
  await expect(videos).toHaveCount(2)
  const folder = page.getByLabel('收藏夹')
  await folder.selectOption({ label: '学习收藏' })
  await expect(videos).toHaveCount(1)
  await page.getByRole('button', { name: '移除收藏' }).click()
  await expect(page.getByText('这里还没有收藏')).toBeVisible()

  await folder.selectOption({ label: '默认收藏夹' })
  await expect(videos).toHaveCount(1)
  await expect(videos).toHaveAttribute('href', '/video/77')
})

test('custom folders can be edited and selected from a video without changing other folders', async ({ page }) => {
  await mockGateway(page, { failFirstCollectionAdd: true })
  await login(page, '/collections')
  const filter = page.getByRole('combobox', { name: '收藏夹', exact: true })
  await filter.selectOption({ label: '默认收藏夹' })
  await expect(page.getByRole('button', { name: '编辑收藏夹' })).toHaveCount(0)
  await page.getByRole('button', { name: '新建收藏夹' }).click()
  await page.getByLabel('收藏夹名称').fill('课程')
  await page.getByLabel('简介（选填）').fill('课后复习')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(filter).toHaveValue('32')
  await expect(page.getByText('课后复习', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '编辑收藏夹' }).click()
  await page.getByLabel('收藏夹名称').fill('后端课程')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(filter.locator('option:checked')).toHaveText('后端课程')

  await page.goto('/video/77')
  const trigger = page.getByRole('button', { name: '已收藏', exact: true })
  await trigger.click()
  const picker = page.getByRole('dialog', { name: '收藏到' })
  const defaultFolder = picker.getByRole('button', { name: '默认收藏夹' })
  const customFolder = picker.getByRole('button', { name: '后端课程' })
  await expect(defaultFolder).toHaveAttribute('aria-pressed', 'true')
  await expect(customFolder).toHaveAttribute('aria-pressed', 'false')
  await customFolder.click()
  await expect(picker.getByRole('alert')).toHaveText('收藏暂不可用')
  await expect(customFolder).toHaveAttribute('aria-pressed', 'false')
  await customFolder.click()
  await expect(customFolder).toHaveAttribute('aria-pressed', 'true')

  await page.reload()
  await trigger.click()
  await expect(customFolder).toHaveAttribute('aria-pressed', 'true')
  await picker.getByRole('link', { name: '管理我的收藏' }).click()
  await filter.selectOption({ label: '后端课程' })
  await page.getByRole('link', { name: /测试作品/ }).click()
  await trigger.click()
  await customFolder.click()
  await expect(customFolder).toHaveAttribute('aria-pressed', 'false')
  await expect(defaultFolder).toHaveAttribute('aria-pressed', 'true')
})

test('deleting a collection folder retries safely and preserves other folders', async ({ page }) => {
  await mockGateway(page)
  await mockCollections(page, user.id, false, true)
  await login(page, '/collections')
  const filter = page.getByRole('combobox', { name: '收藏夹', exact: true })
  await filter.selectOption('31')
  await page.getByRole('button', { name: '删除收藏夹' }).click()
  const dialog = page.getByRole('dialog', { name: '删除「学习收藏」？' })
  await expect(dialog).toContainText('不影响默认收藏夹或其他收藏夹')
  await dialog.getByRole('button', { name: '确认删除' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('删除暂不可用')
  await expect(filter).toHaveValue('31')

  await dialog.getByRole('button', { name: '确认删除' }).click()
  await expect(filter).toHaveValue('')
  await expect(filter.locator('option:checked')).toHaveText('全部收藏')
  await expect(filter.locator('option')).toHaveText(['全部收藏', '默认收藏夹'])
  await expect(page.locator('.library-list')).toContainText('默认收藏夹')
  await page.getByRole('link', { name: /测试作品/ }).click()
  await page.getByRole('button', { name: '已收藏', exact: true }).click()
  const picker = page.getByRole('dialog', { name: '收藏到' })
  await expect(picker.getByRole('button', { name: '默认收藏夹' })).toHaveAttribute('aria-pressed', 'true')
  await expect(picker.getByRole('button', { name: '学习收藏' })).toHaveCount(0)
})

test('following feed requires login and keeps the first page while retrying its cursor', async ({ page }) => {
  await mockGateway(page)
  await page.goto('/')
  await page.getByRole('link', { name: '关注动态' }).click()
  await expect(page).toHaveURL(/\/auth\?redirect=/)
  await page.getByPlaceholder('请输入用户名').fill('creator')
  await page.getByPlaceholder('至少 8 位字符').fill('Password123')
  await page.locator('.submit-button').click()
  await expect(page).toHaveURL(/\/following$/)

  const titles = page.locator('.video-card h3')
  await expect(titles).toHaveText(['关注作者的新投稿'])
  await expect(page.locator('.video-card').first()).toHaveAttribute('href', '/video/77')
  await page.getByRole('button', { name: '加载更多' }).click()
  await expect(page.getByRole('alert')).toHaveText('动态暂时无法加载')
  await expect(titles).toHaveText(['关注作者的新投稿'])
  await page.getByRole('button', { name: '加载更多' }).click()
  await expect(titles).toHaveText(['关注作者的新投稿', '关注作者的早期投稿'])
  await expect(page.getByRole('button', { name: '加载更多' })).toHaveCount(0)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('link', { name: 'BiliCloud 首页' }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.getByRole('button', { name: '导航菜单' }).click()
  await page.getByRole('link', { name: '关注动态' }).click()
  await expect(page.getByText('还没有关注动态')).toBeVisible()
  await expect(page.getByRole('link', { name: '去发现视频' })).toBeVisible()
})

test('opening notifications clears unread badges and focuses the matching reply and submission', async ({ page }) => {
  await mockGateway(page)
  await login(page, '/notifications')
  await expect(page.getByRole('heading', { name: '小林 回复了你' })).toBeVisible()
  await expect(page.getByRole('link', { name: '站内消息，2 条未读' })).toBeVisible()
  await expect(page.getByText('未读', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '查看回复' }).click()
  await expect(page).toHaveURL(/\/video\/77\?comment=500$/)
  const reply = page.locator('#comment-500')
  await expect(reply).toContainText('这个讲解很清楚')
  await expect(reply).toHaveClass(/focused-comment/)
  await expect(reply).toBeFocused()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '导航菜单' }).click()
  await page.getByRole('link', { name: '站内消息，1 条未读' }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: '小林 回复了你' })).toBeVisible()
  await expect(page.getByText('未读', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '投稿审核' }).click()
  await expect(page.getByRole('heading', { name: '投稿审核未通过' })).toBeVisible()
  await expect(page.getByText('未读', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '查看投稿' }).click()
  await expect(page).toHaveURL(/\/creator\/submissions\?video=45$/)
  await expect(page.getByRole('heading', { name: '需补充资料的作品' })).toBeVisible()
  await expect(page.getByRole('button', { name: '修改并重提' })).toBeVisible()
  await page.getByRole('button', { name: '导航菜单' }).click()
  await expect(page.getByRole('link', { name: '站内消息', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '导航菜单' }).click()
  await page.getByRole('link', { name: '查看全部投稿' }).click()
  await expect(page.getByRole('heading', { name: '没有符合条件的投稿' })).toBeVisible()
})

test('marking all notifications read updates both tabs and the unread badge after retry', async ({ page }) => {
  await mockGateway(page, { failFirstReadAll: true })
  await login(page, '/notifications')
  const markAll = page.getByRole('button', { name: '全部标为已读' })
  const unread = page.getByText('未读', { exact: true })
  await expect(unread).toBeVisible()
  const badge = page.getByRole('link', { name: '站内消息，2 条未读' })
  await expect(badge).toBeVisible()

  await markAll.click()
  await expect(page.getByRole('alert')).toHaveText('标记已读失败，请重试')
  await expect(unread).toBeVisible()
  await expect(badge).toBeVisible()

  await markAll.click()
  await expect(page.getByRole('link', { name: '站内消息', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '小林 回复了你', exact: true })).toBeVisible()
  await expect(unread).toHaveCount(0)
  await page.getByRole('button', { name: '投稿审核' }).click()
  await expect(page.getByRole('heading', { name: '投稿审核未通过', exact: true })).toBeVisible()
  await expect(unread).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('creator analytics shows own trend and rebuilds without a selectable identity', async ({ page }) => {
  const gateway = await mockGateway(page)
  await page.goto('/creator/analytics')
  await expect(page).toHaveURL(/\/auth\?redirect=/)
  await page.getByPlaceholder('请输入用户名').fill('creator')
  await page.getByPlaceholder('至少 8 位字符').fill('Password123')
  await page.locator('.submit-button').click()

  await expect(page).toHaveURL(/\/creator\/analytics$/)
  await expect(page.getByRole('heading', { name: '创作者数据中心' })).toBeVisible()
  await expect(page.getByRole('link', { name: '测试作品' })).toBeVisible()
  await page.getByRole('button', { name: '重新聚合' }).click()
  await expect.poll(() => gateway.analyticsRebuildCount).toBe(1)
  await expect(page.getByText('13').first()).toBeVisible()
})
