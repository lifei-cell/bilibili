import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readWatchHistory, removeWatchHistoryEntry, saveWatchProgress, watchHistoryKey } from './watchHistory'

const entry = (videoId: number) => ({
  videoId, title: '作品', coverUrl: '', authorName: '作者', position: 12, duration: 80, completed: false,
})

describe('watch history', () => {
  beforeEach(() => localStorage.clear())

  it('keeps each account separate and replaces prior progress for the same video', () => {
    saveWatchProgress(11, entry(77))
    saveWatchProgress(11, entry(78))
    const completed = { ...entry(77), position: 80, completed: true }
    saveWatchProgress(11, completed)
    saveWatchProgress(12, entry(77))

    expect(readWatchHistory(11)).toEqual([completed, entry(78)])
    expect(readWatchHistory(12)).toEqual([entry(77)])
    expect(removeWatchHistoryEntry(11, 77)).toBe(true)
    expect(readWatchHistory(11)).toEqual([entry(78)])
    expect(readWatchHistory(12)).toEqual([entry(77)])
  })

  it('retains at most 100 recent entries', () => {
    for (let videoId = 1; videoId <= 101; videoId++) saveWatchProgress(11, entry(videoId))

    const history = readWatchHistory(11)
    expect(history).toHaveLength(100)
    expect(history[0].videoId).toBe(101)
    expect(history.at(-1)?.videoId).toBe(2)
  })

  it('reads valid records alongside damaged ones and recovers from malformed storage', () => {
    localStorage.setItem(watchHistoryKey(11), 'broken json')
    expect(readWatchHistory(11)).toEqual([])
    localStorage.setItem(watchHistoryKey(11), '{}')
    expect(readWatchHistory(11)).toEqual([])
    localStorage.setItem(watchHistoryKey(11), JSON.stringify([
      null, 'invalid', { ...entry(77), position: -1 }, { ...entry(78), duration: 0 }, entry(79),
    ]))
    expect(readWatchHistory(11)).toEqual([entry(79)])
  })

  it('reports a failed local write without interrupting playback', () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Storage unavailable')
    })
    try {
      expect(saveWatchProgress(11, entry(77))).toBe(false)
      expect(readWatchHistory(11)).toEqual([])
    } finally {
      storage.mockRestore()
    }
  })
})
