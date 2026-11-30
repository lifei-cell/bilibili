import { apiRequest } from './http'

export interface WatchLaterEntry {
  videoId: number
  title: string
  coverUrl: string | null
  authorName: string
  duration: number
}

interface WatchLaterPage {
  items: WatchLaterEntry[]
  nextCursor: string | null
}

const path = '/video/watch-later'
const accountHeader = (userId: number) => ({ 'X-Watch-Later-Account': String(userId) })

export const watchLaterApi = {
  list: (userId: number, beforeId: string | null, signal: AbortSignal) =>
    apiRequest<WatchLaterPage>({ method: 'GET', url: path, params: { beforeId }, headers: accountHeader(userId), signal }),
  contains: (userId: number, videoId: number, signal: AbortSignal) =>
    apiRequest<boolean>({ method: 'GET', url: `${path}/${videoId}`, headers: accountHeader(userId), signal }),
  add: (userId: number, videoId: number, signal: AbortSignal) =>
    apiRequest<boolean>({ method: 'PUT', url: `${path}/${videoId}`, headers: accountHeader(userId), signal }),
  remove: (userId: number, videoId: number, signal: AbortSignal) =>
    apiRequest<void>({ method: 'DELETE', url: `${path}/${videoId}`, headers: accountHeader(userId), signal }),
}
