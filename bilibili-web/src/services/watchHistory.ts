import { watchHistoryApi } from '@/api/watchHistory'

const maxEntries = 100
const maxDurationMs = 2_147_483_647

export function watchHistoryKey(userId: number) {
  return `bilicloud:watch-history:v1:${userId}`
}

export function toWatchProgress(position: number, duration: number, completed: boolean) {
  const durationMs = Math.round(duration * 1000)
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > maxDurationMs
    || !Number.isFinite(position) || position < 0) return undefined
  return { positionMs: Math.round(Math.min(position, duration) * 1000), durationMs, completed }
}

function readLegacy(key: string) {
  try {
    const snapshot = localStorage.getItem(key)
    const values: unknown = JSON.parse(snapshot ?? '[]')
    const items = (Array.isArray(values) ? values : []).flatMap((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return []
      const { videoId, position, duration, completed } = entry as Record<string, unknown>
      if (typeof videoId !== 'number' || !Number.isSafeInteger(videoId) || videoId <= 0
        || typeof position !== 'number' || typeof duration !== 'number' || typeof completed !== 'boolean') return []
      const progress = toWatchProgress(position, duration, completed)
      return progress ? [{ videoId, progress }] : []
    }).slice(0, maxEntries)
    return { snapshot, items }
  } catch {
    return undefined
  }
}

export async function importLegacyWatchHistory(userId: number) {
  const key = watchHistoryKey(userId)
  const legacy = readLegacy(key)
  if (!legacy?.items.length) return
  await watchHistoryApi.importLegacy(userId, legacy.items)
  try {
    // Another tab may have changed the snapshot during the request.
    if (localStorage.getItem(key) === legacy.snapshot) localStorage.removeItem(key)
  } catch {
    // The server ignores replayed imports, including entries that were deleted.
  }
}
