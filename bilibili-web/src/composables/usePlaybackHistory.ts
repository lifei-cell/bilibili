import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { ApiError } from '@/api/http'
import { trackWatchHistoryWrite, waitForWatchHistoryWrites, watchHistoryApi } from '@/api/watchHistory'
import type { WatchHistoryState, WatchProgress } from '@/api/watchHistory'
import { importLegacyWatchHistory, toWatchProgress } from '@/services/watchHistory'
import type { VideoDetail } from '@/types/api'

const saveIntervalMs = 4_000

interface PlaybackSession {
  player: HTMLVideoElement
  userId: number
  videoId: number
  state?: WatchHistoryState
  restored: boolean
  blocked: boolean
  writing: boolean
  pending?: WatchProgress
  lastProgress?: WatchProgress
  lastSavedAt: number
}

export function usePlaybackHistory(
  element: Readonly<Ref<HTMLVideoElement | undefined>>,
  detail: Readonly<Ref<VideoDetail | undefined>>,
  accountId: Readonly<Ref<number | undefined>>,
) {
  let session: PlaybackSession | undefined
  let prepared: { userId: number; videoId: number; state: Promise<WatchHistoryState | undefined> } | undefined
  const notice = ref('')

  async function fetchState(userId: number, videoId: number) {
    await waitForWatchHistoryWrites(userId)
    if (userId !== accountId.value) return undefined
    await importLegacyWatchHistory(userId).catch(() => undefined)
    if (userId !== accountId.value) return undefined
    return watchHistoryApi.state(userId, videoId).then(result => result.data).catch(() => undefined)
  }

  function prepare(videoId: number) {
    const userId = accountId.value
    prepared = userId ? { userId, videoId, state: fetchState(userId, videoId) } : undefined
    return prepared?.state
  }

  function restore() {
    if (!session?.state || session.restored || session.userId !== accountId.value) return
    const { player, state } = session
    if (player.readyState < player.HAVE_METADATA || !Number.isFinite(player.duration) || player.duration <= 0) return
    session.restored = true
    if (player.currentTime >= 0.5) return
    const position = (state.progress?.positionMs ?? 0) / 1000
    if (!state.progress?.completed && position > 0 && position < player.duration) player.currentTime = position
  }

  async function send(current: PlaybackSession, state: WatchHistoryState) {
    try {
      while (current.pending && current.userId === accountId.value) {
        const progress = current.pending
        current.pending = undefined
        try {
          state.revision = (await watchHistoryApi.save(current.userId, current.videoId, state.revision, progress)).data
          if (session === current) notice.value = ''
        } catch (error) {
          current.blocked = error instanceof ApiError && (error.status === 409 || error.status === 403)
          if (!current.blocked) current.pending ??= progress
          if (session === current) {
            notice.value = current.blocked ? '观看进度已在其他设备更新，重新打开视频可继续同步。' : '观看进度暂未同步。'
          }
          break
        }
      }
    } finally {
      current.writing = false
    }
  }

  function save(force: boolean) {
    const current = session
    if (!current?.state || current.blocked || current.userId !== accountId.value || !current.restored) return
    const { player, lastProgress } = current
    if (player.seeking || (!player.ended && player.played.length === 0)) return
    const progress = toWatchProgress(player.currentTime, player.duration, player.ended)
    const now = Date.now()
    if (!progress || (!force && now - current.lastSavedAt < saveIntervalMs)) return
    if (!current.pending && progress.positionMs === lastProgress?.positionMs
      && progress.completed === lastProgress.completed && progress.durationMs === lastProgress.durationMs) return

    current.pending = current.lastProgress = progress
    current.lastSavedAt = now
    if (!current.writing) {
      current.writing = true
      trackWatchHistoryWrite(current.userId, send(current, current.state))
    }
  }

  const flush = () => save(true)
  const track = () => save(false)

  watch([element, accountId], ([player, userId]) => {
    const videoId = detail.value?.id
    session = undefined
    notice.value = ''
    if (!player || !userId || !videoId) return
    const current: PlaybackSession = { player, userId, videoId, restored: false, blocked: false, writing: false, lastSavedAt: 0 }
    session = current
    const state = prepared?.userId === userId && prepared.videoId === videoId ? prepared.state : fetchState(userId, videoId)
    prepared = undefined
    void state.then(value => {
      if (session !== current || accountId.value !== userId) return
      current.state = value
      if (!value) notice.value = '观看进度暂不可用，重新打开视频可重试。'
      restore()
    })
  }, { flush: 'post' })

  onMounted(() => window.addEventListener('pagehide', flush))
  onBeforeUnmount(() => {
    flush()
    window.removeEventListener('pagehide', flush)
  })

  return { restore, track, flush, prepare, notice }
}
