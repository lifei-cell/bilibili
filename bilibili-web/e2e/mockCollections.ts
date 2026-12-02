import { expect, type Page } from '@playwright/test'

export async function mockCollections(page: Page, account: number, failFirstAdd = false, failFirstDelete = false) {
  const video = {
    videoId: 77, title: '测试作品', coverUrl: null, duration: 2,
    authorName: 'Creator', viewCount: 1, createTime: '2026-09-22T12:00:00',
  }
  const folders = [
    { id: 0, name: '默认收藏夹', description: '' },
    { id: 31, name: '学习收藏', description: '' },
  ]
  const rows = folders.map((folder, index) => ({ ...video, id: index + 1, folderId: folder.id }))
  let nextRow = rows.length + 1
  let nextFolder = 32
  let shouldFail = failFirstAdd
  let shouldFailDelete = failFirstDelete

  await page.route(/^https?:\/\/[^/]+\/api\/collection(?:[/?]|$)/, route => {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const path = url.pathname.replace('/api/collection', '')
    const fulfill = (data: unknown, total?: number) => route.fulfill({ json: { success: true, data, total } })
    if (path === '/folders') {
      return fulfill(folders.map(folder => ({
        ...folder, isPublic: false, coverUrl: null, videoCount: rows.filter(row => row.folderId === folder.id).length,
      })))
    }
    if (path === '/list') {
      const folderId = url.searchParams.get('folderId')
      const results = folderId === null ? rows : rows.filter(row => row.folderId === Number(folderId))
      return fulfill(results, results.length)
    }
    if (path.startsWith('/status/')) {
      const videoId = Number(path.split('/').at(-1))
      return fulfill(rows.filter(row => row.videoId === videoId).map(row => row.folderId))
    }
    expect(request.headers()['x-collection-account']).toBe(String(account))
    if (path === '/folder' && method === 'POST') {
      const { name, description } = request.postDataJSON()
      const folder = { id: nextFolder++, name, description }
      folders.push(folder)
      return fulfill(folder)
    }
    if (path.startsWith('/folder/') && (method === 'PUT' || method === 'DELETE')) {
      const folder = folders.find(item => item.id === Number(path.split('/').at(-1)))
      if (!folder) throw new Error(`Unknown collection folder: ${path}`)
      if (method === 'DELETE') {
        if (shouldFailDelete) {
          shouldFailDelete = false
          return route.fulfill({ status: 503, json: { success: false, errorMsg: '删除暂不可用' } })
        }
        folders.splice(folders.indexOf(folder), 1)
        for (let index = rows.length - 1; index >= 0; index--) {
          if (rows[index].folderId === folder.id) rows.splice(index, 1)
        }
        return fulfill(null)
      }
      const { name, description } = request.postDataJSON()
      Object.assign(folder, { name, description })
      return fulfill(null)
    }
    if (!path && (method === 'POST' || method === 'DELETE')) {
      const { videoId, folderId } = request.postDataJSON() as { videoId: number; folderId: number }
      const index = rows.findIndex(row => row.videoId === videoId && row.folderId === folderId)
      if (method === 'DELETE') {
        if (index >= 0) rows.splice(index, 1)
        return fulfill({ collected: false })
      }
      if (shouldFail) {
        shouldFail = false
        return route.fulfill({ status: 503, json: { success: false, errorMsg: '收藏暂不可用' } })
      }
      if (index === -1) rows.push({ ...video, videoId, id: nextRow++, folderId })
      return fulfill({ collected: true })
    }
    throw new Error(`Unexpected collection request: ${method} ${url.pathname}`)
  })
}
