export interface WatchHistoryEntry {
  videoId: number
  title: string
  coverUrl: string
  authorName: string
  position: number
  duration: number
  completed: boolean
}

const maxEntries = 100

export function watchHistoryKey(userId: number) {
  return `bilicloud:watch-history:v1:${userId}`
}

function isEntry(value: unknown): value is WatchHistoryEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<WatchHistoryEntry>
  return typeof entry.videoId === 'number' && Number.isInteger(entry.videoId) && entry.videoId > 0
    && typeof entry.title === 'string' && typeof entry.coverUrl === 'string' && typeof entry.authorName === 'string'
    && typeof entry.position === 'number' && Number.isFinite(entry.position) && entry.position >= 0
    && typeof entry.duration === 'number' && Number.isFinite(entry.duration) && entry.duration > 0
    && typeof entry.completed === 'boolean'
}

export function readWatchHistory(userId: number): WatchHistoryEntry[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(watchHistoryKey(userId)) ?? '[]')
    return Array.isArray(entries) ? entries.filter(isEntry).slice(0, maxEntries) : []
  } catch {
    return []
  }
}

function writeEntries(userId: number, entries: WatchHistoryEntry[]) {
  try {
    localStorage.setItem(watchHistoryKey(userId), JSON.stringify(entries))
    return true
  } catch {
    return false
  }
}

export function saveWatchProgress(userId: number, entry: WatchHistoryEntry) {
  const others = readWatchHistory(userId).filter(item => item.videoId !== entry.videoId)
  return writeEntries(userId, [entry, ...others].slice(0, maxEntries))
}

export function removeWatchHistoryEntry(userId: number, videoId: number) {
  return writeEntries(userId, readWatchHistory(userId).filter(item => item.videoId !== videoId))
}
