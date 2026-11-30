import { apiRequest } from './http'

export interface WatchProgress {
  positionMs: number
  durationMs: number
  completed: boolean
}

export interface WatchHistoryState {
  revision: string
  progress: WatchProgress | null
}

export interface WatchHistoryEntry {
  videoId: number
  title: string
  coverUrl: string
  authorName: string
  progress: WatchProgress
}

const path = '/video/history'
const accountHeader = (userId: number) => ({ 'X-Watch-History-Account': String(userId) })
const pendingWrites = new Map<number, Set<Promise<void>>>()

export const watchHistoryApi = {
  list: (userId: number, signal: AbortSignal, params?: { unfinished: boolean; limit: number }) =>
    apiRequest<WatchHistoryEntry[]>({ method: 'GET', url: path, headers: accountHeader(userId), signal, params }),
  state: (userId: number, videoId: number) =>
    apiRequest<WatchHistoryState>({ method: 'GET', url: `${path}/${videoId}`, headers: accountHeader(userId), timeout: 3000 }),
  save: (userId: number, videoId: number, revision: string, progress: WatchProgress) =>
    apiRequest<string>({
      method: 'PUT', url: `${path}/${videoId}`, headers: accountHeader(userId), data: { revision, progress },
      adapter: ['fetch', 'xhr'], fetchOptions: { keepalive: true }, timeout: 5000,
    }),
  remove: (userId: number, videoId: number, signal: AbortSignal) =>
    apiRequest<void>({ method: 'DELETE', url: `${path}/${videoId}`, headers: accountHeader(userId), signal }),
  importLegacy: (userId: number, items: { videoId: number; progress: WatchProgress }[]) =>
    apiRequest<void>({ method: 'POST', url: `${path}/import`, headers: accountHeader(userId), data: { items }, timeout: 3000 }),
}

export function trackWatchHistoryWrite(userId: number, write: Promise<void>) {
  const pending = pendingWrites.get(userId) ?? new Set<Promise<void>>()
  pendingWrites.set(userId, pending)
  pending.add(write)
  const remove = () => {
    pending.delete(write)
    if (pending.size === 0) pendingWrites.delete(userId)
  }
  void write.then(remove, remove)
}

export async function waitForWatchHistoryWrites(userId: number) {
  await Promise.allSettled(pendingWrites.get(userId) ?? [])
}
