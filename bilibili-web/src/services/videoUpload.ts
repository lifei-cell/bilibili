import SparkMD5 from 'spark-md5'
import { uploadApi } from '@/api'
import { uploadSmallVideo, UPLOAD_CHUNK_SIZE } from '@/services/chunkUpload'
import type { DraftMedia } from '@/services/uploadDraft'

interface UploadCallbacks {
  signal: AbortSignal
  onProgress: (progress: number) => void
  onUploadStart: () => void
}

function putPresigned(url: string, file: File, contentType: string, { signal, onProgress }: UploadCallbacks) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const request = new XMLHttpRequest()
    const abort = () => request.abort()
    signal.addEventListener('abort', abort, { once: true })
    request.onloadend = () => signal.removeEventListener('abort', abort)
    request.open('PUT', url)
    request.setRequestHeader('Content-Type', contentType)
    request.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(15 + Math.round((event.loaded / event.total) * 80))
    }
    request.onload = () => request.status >= 200 && request.status < 300
      ? resolve() : reject(new Error(`对象存储直传失败 (${request.status})`))
    request.onerror = () => reject(new Error('对象存储直传网络异常'))
    request.onabort = () => reject(signal.reason)
    request.send(file)
  })
}

export async function uploadVideo(file: File, callbacks: UploadCallbacks): Promise<Omit<DraftMedia, 'duration' | 'resolution'>> {
  const { signal, onProgress, onUploadStart } = callbacks
  const totalChunks = Math.ceil(file.size / UPLOAD_CHUNK_SIZE)
  const hasher = new SparkMD5.ArrayBuffer()
  for (let index = 0; index < totalChunks; index++) {
    const chunk = file.slice(index * UPLOAD_CHUNK_SIZE, (index + 1) * UPLOAD_CHUNK_SIZE)
    const buffer = await chunk.arrayBuffer()
    signal.throwIfAborted()
    hasher.append(buffer)
    onProgress(Math.round(((index + 1) / totalChunks) * 15))
  }
  const fileMd5 = hasher.end()
  onUploadStart()
  const identity = { name: file.name, size: file.size, fileMd5 }
  if (file.size < 20 * 1024 * 1024) {
    const result = await uploadSmallVideo(file, fileMd5, onProgress, signal)
    return 'instant' in result
      ? { ...identity, sourceUrl: result.sourceUrl }
      : { ...identity, sourceUrl: result.sourceUrl, transcodeTaskId: result.transcodeTaskId }
  }

  const { data: direct } = await uploadApi.directInit({
    fileName: file.name, contentType: file.type || 'video/mp4', fileSize: file.size, fileMd5,
  })
  await putPresigned(direct.uploadUrl, file, direct.contentType, callbacks)
  signal.throwIfAborted()
  const { data: result } = await uploadApi.directComplete(direct.uploadId)
  return { ...identity, sourceUrl: result.sourceUrl, transcodeTaskId: result.transcodeTaskId }
}
