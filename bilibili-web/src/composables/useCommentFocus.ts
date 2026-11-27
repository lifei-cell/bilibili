import { computed, watch } from 'vue'
import type { Ref } from 'vue'
import { useRoute } from 'vue-router'
import { socialApi } from '@/api'
import type { CommentItem } from '@/types/api'

export function useCommentFocus(comments: Readonly<Ref<CommentItem[]>>, loading: Readonly<Ref<boolean>>) {
  const route = useRoute()
  const targetId = computed(() => {
    const value = route.query.comment
    if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined
    const id = Number(value)
    return Number.isSafeInteger(id) && id > 0 ? id : undefined
  })

  function containsTarget(thread: CommentItem, id: number) {
    return thread.id === id || thread.replies?.some(reply => reply.id === id)
  }

  async function fetchComments(videoId: number) {
    const id = targetId.value
    const result = await socialApi.comments(videoId)
    const records = result.data || []
    if (!id || records.some(thread => containsTarget(thread, id))) return { records, unavailable: false }
    try {
      const { data: thread } = await socialApi.commentThread(videoId, id)
      if (containsTarget(thread, id)) {
        return { records: [thread, ...records.filter(item => item.id !== thread.id)], unavailable: false }
      }
    } catch {
      // The video and other visible comments remain available.
    }
    return { records, unavailable: true }
  }

  watch([comments, targetId, loading], ([, id, busy]) => {
    if (!id || busy) return
    const target = document.getElementById(`comment-${id}`)
    target?.scrollIntoView({ block: 'center' })
    target?.focus({ preventScroll: true })
  }, { flush: 'post' })

  return { targetId, fetchComments }
}
