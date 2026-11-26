import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadApi } from '@/api'
import { uploadSmallVideo } from '@/services/chunkUpload'
import { uploadVideo } from './videoUpload'

vi.mock('@/api', () => ({ uploadApi: { directInit: vi.fn(), directComplete: vi.fn() } }))
vi.mock('@/services/chunkUpload', () => ({ UPLOAD_CHUNK_SIZE: 5 * 1024 * 1024, uploadSmallVideo: vi.fn() }))

const directInit = vi.mocked(uploadApi.directInit)
const directComplete = vi.mocked(uploadApi.directComplete)
const smallUpload = vi.mocked(uploadSmallVideo)
const completed = { sourceUrl: 'source/video.webm', fileMd5: 'md5', transcodeTaskId: 'task-1', transcodeStatus: 'waiting' } as const

function videoFile(size = 20 * 1024 * 1024) {
  return new File([new Uint8Array(size)], 'video.webm', { type: 'video/webm' })
}

function callbacks(controller = new AbortController()) {
  return { signal: controller.signal, onProgress: vi.fn(), onUploadStart: vi.fn() }
}

function simulatePut(status?: number) {
  return vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(function (this: XMLHttpRequest) {
    this.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: 1, total: 2 }))
    if (status === undefined) this.dispatchEvent(new Event('error'))
    else {
      Object.defineProperty(this, 'status', { value: status })
      this.dispatchEvent(new Event('load'))
    }
    this.dispatchEvent(new Event('loadend'))
  })
}

describe('video upload handoff', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(Blob.prototype, 'arrayBuffer').mockResolvedValue(new ArrayBuffer(1))
    directInit.mockResolvedValue({
      success: true, total: null, errorMsg: null,
      data: { uploadId: 'direct-1', uploadUrl: 'https://upload.test/media', contentType: 'video/webm', expiresIn: 60 },
    })
    directComplete.mockResolvedValue({ success: true, total: null, errorMsg: null, data: completed })
  })

  afterEach(() => vi.restoreAllMocks())

  it('returns the merged task for small uploads and preserves the instant path', async () => {
    const file = videoFile(12)
    const events = callbacks()
    smallUpload.mockResolvedValueOnce(completed).mockResolvedValueOnce({ sourceUrl: 'existing.webm', instant: true })

    await expect(uploadVideo(file, events)).resolves.toMatchObject({ sourceUrl: completed.sourceUrl, transcodeTaskId: 'task-1' })
    await expect(uploadVideo(file, events)).resolves.toEqual({
      name: file.name, size: file.size, fileMd5: expect.stringMatching(/^[a-f0-9]{32}$/), sourceUrl: 'existing.webm',
    })
    expect(smallUpload).toHaveBeenCalledWith(file, expect.any(String), events.onProgress, events.signal)
    expect(directInit).not.toHaveBeenCalled()
  })

  it('uses the signed PUT and returns the task only after completion succeeds', async () => {
    const send = simulatePut(200)
    const file = videoFile()
    const events = callbacks()

    await expect(uploadVideo(file, events)).resolves.toMatchObject({ name: file.name, size: file.size, transcodeTaskId: 'task-1' })
    expect(directInit).toHaveBeenCalledWith(expect.objectContaining({ fileSize: file.size, contentType: file.type }))
    expect(send).toHaveBeenCalledWith(file)
    expect(directComplete).toHaveBeenCalledWith('direct-1')
    expect(events.onProgress).toHaveBeenLastCalledWith(55)
  })

  it.each([[503, '对象存储直传失败 (503)'], [undefined, '对象存储直传网络异常']] as const)(
    'retains a retryable failure when the signed PUT returns %s', async (status, message) => {
      simulatePut(status)
      await expect(uploadVideo(videoFile(), callbacks())).rejects.toThrow(message)
      expect(directComplete).not.toHaveBeenCalled()
    },
  )

  it('aborts an in-flight PUT when the editor closes without confirming upload completion', async () => {
    const send = vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(() => {})
    const abort = vi.spyOn(XMLHttpRequest.prototype, 'abort').mockImplementation(function (this: XMLHttpRequest) {
      this.dispatchEvent(new Event('abort'))
      this.dispatchEvent(new Event('loadend'))
    })
    const controller = new AbortController()
    const result = expect(uploadVideo(videoFile(), callbacks(controller))).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    controller.abort()
    await result
    expect(abort).toHaveBeenCalledTimes(1)
    expect(directComplete).not.toHaveBeenCalled()
  })
})
