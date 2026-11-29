import { beforeEach, describe, expect, it, vi } from 'vitest'
import { watchHistoryApi } from '@/api/watchHistory'
import { importLegacyWatchHistory, toWatchProgress, watchHistoryKey } from './watchHistory'

vi.mock('@/api/watchHistory', () => ({ watchHistoryApi: { importLegacy: vi.fn() } }))
const upload = vi.mocked(watchHistoryApi.importLegacy)
const entry = (videoId: number) => ({ videoId, position: 12.25, duration: 80, completed: false })
const imported = { success: true, data: undefined, errorMsg: null, total: null }

describe('legacy watch history', () => {
  beforeEach(() => {
    localStorage.clear()
    upload.mockReset().mockResolvedValue(imported)
  })

  it('uploads only the active account’s valid recent records and clears the imported snapshot', async () => {
    const items = Array.from({ length: 101 }, (_, index) => entry(index + 1))
    localStorage.setItem(watchHistoryKey(11), JSON.stringify([
      null, 'invalid', entry(-1), { ...entry(1), position: -1 }, { ...entry(1), duration: 0 },
      { ...entry(1), completed: null }, { ...entry(1), position: '12' }, { ...entry(1), duration: '80' }, ...items,
    ]))
    localStorage.setItem(watchHistoryKey(12), JSON.stringify([entry(101)]))

    await importLegacyWatchHistory(11)

    expect(upload).toHaveBeenCalledExactlyOnceWith(11, items.slice(0, 100).map(({ videoId }) => ({
      videoId, progress: { positionMs: 12_250, durationMs: 80_000, completed: false },
    })))
    expect(localStorage.getItem(watchHistoryKey(11))).toBeNull()
    expect(localStorage.getItem(watchHistoryKey(12))).not.toBeNull()
  })

  it('skips missing, malformed and inaccessible storage', async () => {
    await importLegacyWatchHistory(11)
    localStorage.setItem(watchHistoryKey(11), '{}')
    await importLegacyWatchHistory(11)
    localStorage.setItem(watchHistoryKey(11), 'broken json')
    await importLegacyWatchHistory(11)
    const storage = vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => { throw new DOMException() })
    try {
      await importLegacyWatchHistory(11)
      expect(upload).not.toHaveBeenCalled()
    } finally {
      storage.mockRestore()
    }
  })

  it('retains the snapshot when upload fails or another tab updates it', async () => {
    const key = watchHistoryKey(11)
    const original = JSON.stringify([entry(77)])
    const replacement = JSON.stringify([entry(78)])
    localStorage.setItem(key, original)
    upload.mockRejectedValueOnce(new Error('offline'))
    await expect(importLegacyWatchHistory(11)).rejects.toThrow('offline')
    expect(localStorage.getItem(key)).toBe(original)

    upload.mockImplementationOnce(async () => {
      localStorage.setItem(key, replacement)
      return imported
    })
    await importLegacyWatchHistory(11)
    expect(localStorage.getItem(key)).toBe(replacement)
  })

  it('allows repeatable migration when local removal is unavailable', async () => {
    localStorage.setItem(watchHistoryKey(11), JSON.stringify([entry(77)]))
    const storage = vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => { throw new DOMException() })
    try {
      await importLegacyWatchHistory(11)
      expect(upload).toHaveBeenCalledTimes(1)
      expect(localStorage.getItem(watchHistoryKey(11))).not.toBeNull()
    } finally {
      storage.mockRestore()
    }
  })

  it('converts media seconds to bounded milliseconds', () => {
    expect(toWatchProgress(2.8, 2.25, true)).toEqual({ positionMs: 2250, durationMs: 2250, completed: true })
    expect(toWatchProgress(1, Infinity, false)).toBeUndefined()
    expect(toWatchProgress(1, 2_147_484, false)).toBeUndefined()
    expect(toWatchProgress(Infinity, 2, false)).toBeUndefined()
  })
})
