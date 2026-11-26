import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { uploadApi, videoApi } from '@/api'
import { readUploadDraft, writeUploadDraft } from '@/services/uploadDraft'
import type { SubmissionForm, UploadDraft } from '@/services/uploadDraft'
import { uploadVideo } from '@/services/videoUpload'

type Phase = 'idle' | 'hashing' | 'uploading' | 'transcoding' | 'transcode-error' | 'ready' | 'publishing' | 'done'

export function useVideoSubmission(accountId: Readonly<Ref<number | undefined>>, categoryId: number) {
  const userId = accountId.value
  const saved = userId ? readUploadDraft(userId) : { raw: null, draft: undefined }
  let draftBytes = saved.raw
  let upload: AbortController | undefined
  let poll: AbortController | undefined
  let pollTimer: number | undefined
  let releaseMetadata: (() => void) | undefined
  let resetting = false

  const emptyForm = (): SubmissionForm => ({ title: '', description: '', coverUrl: '', categoryId, tags: '' })
  const form = ref(saved.draft?.form ?? emptyForm())
  const media = ref(saved.draft?.media)
  const file = ref<File>()
  const fileMeta = ref({ duration: 0, resolution: '1080P' })
  const displayFile = computed(() => media.value ?? file.value)
  const displayMeta = computed(() => media.value ?? fileMeta.value)
  const generatedCover = ref('')
  const coverPreview = computed(() => form.value.coverUrl || generatedCover.value)
  const phase = ref<Phase>(media.value ? 'transcoding' : 'idle')
  const progress = ref(media.value ? 96 : 0)
  const error = ref('')
  const rejected = ref(false)
  const stored = ref(Boolean(saved.draft))
  const draftProblem = ref('')

  function persist(draft?: UploadDraft) {
    if (!userId || accountId.value !== userId) return false
    const result = writeUploadDraft(userId, draftBytes, draft)
    if (result.status === 'saved') {
      draftBytes = result.raw
      stored.value = Boolean(draft)
      draftProblem.value = ''
      return true
    }
    draftProblem.value = result.status === 'changed' ? '草稿已在其他页面更新，重新打开投稿页可载入最新版本。' : '当前浏览器无法保存投稿草稿。'
    return false
  }

  watch([form, media], () => {
    if (resetting || phase.value === 'done') return
    const { title, description, coverUrl, tags } = form.value
    const edited = media.value || title || description || coverUrl || tags || form.value.categoryId !== categoryId
    persist(edited ? { form: form.value, media: media.value } : undefined)
  }, { deep: true, flush: 'sync' })

  function chooseFile(selected?: File) {
    if (!selected || phase.value !== 'idle') return
    if (!selected.type.startsWith('video/') || selected.size === 0) {
      error.value = '请选择非空视频文件'
      return
    }
    releaseMetadata?.()
    file.value = selected
    form.value.title ||= selected.name.replace(/\.[^.]+$/, '')
    error.value = ''

    const player = document.createElement('video')
    const url = URL.createObjectURL(selected)
    player.preload = 'metadata'
    releaseMetadata = () => {
      player.onloadedmetadata = null
      player.onerror = null
      URL.revokeObjectURL(url)
      releaseMetadata = undefined
    }
    player.onloadedmetadata = () => {
      const height = player.videoHeight
      const info = {
        duration: Number.isFinite(player.duration) ? Math.floor(player.duration) : 0,
        resolution: height >= 2160 ? '4K' : height >= 1080 ? '1080P' : height >= 720 ? '720P' : '480P',
      }
      fileMeta.value = info
      if (media.value && file.value === selected) media.value = { ...media.value, ...info }
      releaseMetadata?.()
    }
    player.onerror = () => releaseMetadata?.()
    player.src = url
  }

  function stopPoll() {
    poll?.abort()
    window.clearTimeout(pollTimer)
  }

  function refreshTranscode() {
    const taskId = media.value?.transcodeTaskId
    stopPoll()
    error.value = ''
    if (!taskId) {
      if (media.value) {
        progress.value = 100
        phase.value = 'ready'
      }
      return
    }
    phase.value = 'transcoding'
    progress.value = 96
    const controller = new AbortController()
    poll = controller

    const checkTask = async () => {
      try {
        const { data } = await uploadApi.transcodeStatus(taskId, controller.signal)
        if (controller.signal.aborted) return
        if (data.status === 'completed') {
          generatedCover.value = data.coverUrl || ''
          progress.value = 100
          phase.value = 'ready'
        } else if (data.status === 'failed') {
          error.value = data.errorMessage || '视频转码失败，请重新上传'
          phase.value = 'transcode-error'
        } else {
          pollTimer = window.setTimeout(() => void checkTask(), 3_000)
        }
      } catch (cause) {
        if (controller.signal.aborted) return
        error.value = cause instanceof Error ? cause.message : '暂时无法查询转码状态'
        phase.value = 'transcode-error'
      }
    }
    void checkTask()
  }

  async function startUpload() {
    if (!file.value || phase.value !== 'idle') return
    const controller = new AbortController()
    upload = controller
    error.value = ''
    phase.value = 'hashing'
    try {
      const result = await uploadVideo(file.value, {
        signal: controller.signal,
        onProgress: value => { progress.value = value },
        onUploadStart: () => { phase.value = 'uploading' },
      })
      if (controller.signal.aborted) return
      media.value = { ...result, ...fileMeta.value }
      refreshTranscode()
    } catch (cause) {
      if (controller.signal.aborted) return
      error.value = cause instanceof Error ? cause.message : '上传失败'
      phase.value = 'idle'
      progress.value = 0
    } finally {
      if (upload === controller) upload = undefined
    }
  }

  function clearFile() {
    stopPoll()
    releaseMetadata?.()
    file.value = undefined
    fileMeta.value = { duration: 0, resolution: '1080P' }
    media.value = undefined
    generatedCover.value = ''
    phase.value = 'idle'
    error.value = ''
    progress.value = 0
  }

  function discardDraft() {
    if (stored.value && !persist()) return
    resetting = true
    clearFile()
    form.value = emptyForm()
    rejected.value = false
    resetting = false
  }

  async function publish() {
    const asset = media.value
    if (!asset || phase.value !== 'ready') return
    const tags = form.value.tags.split(/[,，\s]+/).filter(Boolean)
    if (!tags.length) { error.value = '请至少填写一个标签'; return }
    phase.value = 'publishing'
    error.value = ''
    try {
      const { title, description, coverUrl, categoryId } = form.value
      const { sourceUrl, fileMd5, size: fileSize, duration, resolution } = asset
      const { data } = await videoApi.publish({
        title, description, coverUrl: coverUrl || undefined, categoryId, tags,
        sourceUrl, fileMd5, fileSize, duration, resolution,
      })
      rejected.value = data.status === 2
      phase.value = 'done'
      persist()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '发布失败'
      phase.value = 'ready'
    }
  }

  onMounted(() => { if (media.value) refreshTranscode() })
  onBeforeUnmount(() => {
    stopPoll()
    upload?.abort()
    releaseMetadata?.()
  })

  return {
    form, displayFile, displayMeta, coverPreview, phase, progress, error, rejected, stored, draftProblem,
    chooseFile, clearFile, startUpload, refreshTranscode, discardDraft, publish,
  }
}
