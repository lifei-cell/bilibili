import { onBeforeUnmount, onMounted, watch } from 'vue'
import type { Ref } from 'vue'
import { readWatchHistory, saveWatchProgress } from '@/services/watchHistory'
import type { VideoDetail } from '@/types/api'

const saveIntervalMs = 4_000

interface PlaybackSession {
  player: HTMLVideoElement
  userId: number
  video: VideoDetail
  restored: boolean
  lastPosition?: number
  lastCompleted?: boolean
  lastSavedAt: number
}

export function usePlaybackHistory(
  element: Readonly<Ref<HTMLVideoElement | undefined>>,
  detail: Readonly<Ref<VideoDetail | undefined>>,
  accountId: Readonly<Ref<number | undefined>>,
) {
  let session: PlaybackSession | undefined

  function restore() {
    if (!session || session.restored || session.userId !== accountId.value) return
    const { player, userId, video } = session
    if (player.readyState < player.HAVE_METADATA || !Number.isFinite(player.duration) || player.duration <= 0) return
    session.restored = true
    if (player.currentTime >= 0.5) return
    const history = readWatchHistory(userId).find(item => item.videoId === video.id)
    if (history && !history.completed && history.position > 0 && history.position < player.duration) {
      player.currentTime = history.position
    }
  }

  function save(force: boolean) {
    if (!session || session.userId !== accountId.value) return
    const { player, userId, video } = session
    if (!session.restored || player.seeking || (!player.ended && player.played.length === 0)) return
    const duration = player.duration
    const position = player.currentTime
    const completed = player.ended
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position) || position < 0) return
    if (position === session.lastPosition && completed === session.lastCompleted) return
    const watchedAt = Date.now()
    if (!force && watchedAt - session.lastSavedAt < saveIntervalMs) return

    saveWatchProgress(userId, {
      videoId: video.id,
      title: video.title,
      coverUrl: video.coverUrl || '',
      authorName: video.author.nickname,
      duration,
      position: Math.min(position, duration),
      completed,
    })
    session.lastSavedAt = watchedAt
    session.lastPosition = position
    session.lastCompleted = completed
  }

  const flush = () => save(true)
  const track = () => save(false)

  watch([element, accountId], ([player, userId]) => {
    const video = detail.value
    session = player && userId && video ? { player, userId, video, restored: false, lastSavedAt: 0 } : undefined
    restore()
  }, { flush: 'post' })

  onMounted(() => window.addEventListener('pagehide', flush))
  onBeforeUnmount(() => {
    flush()
    window.removeEventListener('pagehide', flush)
  })

  return { restore, track, flush }
}
