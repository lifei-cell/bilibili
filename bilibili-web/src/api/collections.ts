import { apiRequest } from './http'
import type { CollectionFolder, CollectionItem } from '@/types/api'

export interface CollectionFolderInput {
  name: string
  description: string
}

const path = '/collection'
const accountHeader = (account: number) => ({ 'X-Collection-Account': String(account) })

export const collectionApi = {
  folders: (signal: AbortSignal) =>
    apiRequest<CollectionFolder[]>({ method: 'GET', url: `${path}/folders`, signal }),
  list: (params: { folderId?: number; page: number; size: number }, signal: AbortSignal) =>
    apiRequest<CollectionItem[]>({ method: 'GET', url: `${path}/list`, params, signal }),
  status: (videoId: number, signal: AbortSignal) =>
    apiRequest<number[]>({ method: 'GET', url: `${path}/status/${videoId}`, signal }),
  setSaved: (account: number, videoId: number, folderId: number, saved: boolean, signal: AbortSignal) =>
    apiRequest<{ collected: boolean }>({
      method: saved ? 'POST' : 'DELETE', url: path, data: { videoId, folderId },
      headers: accountHeader(account), signal,
    }),
  createFolder: (account: number, data: CollectionFolderInput, signal: AbortSignal) =>
    apiRequest<CollectionFolder>({
      method: 'POST', url: `${path}/folder`, data, headers: accountHeader(account), signal,
    }),
  updateFolder: (account: number, folderId: number, data: CollectionFolderInput, signal: AbortSignal) =>
    apiRequest<void>({
      method: 'PUT', url: `${path}/folder/${folderId}`, data, headers: accountHeader(account), signal,
    }),
  deleteFolder: (account: number, folderId: number, signal: AbortSignal) =>
    apiRequest<void>({
      method: 'DELETE', url: `${path}/folder/${folderId}`, headers: accountHeader(account), signal,
    }),
}
