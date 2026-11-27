import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { userApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import type { NotificationType } from '@/types/api'

export const useNotificationStore = defineStore('notifications', () => {
  const auth = useAuthStore()
  const unreadCount = ref(0)
  let session = new AbortController()
  let countRequest: AbortController | undefined

  async function refreshUnread() {
    if (!auth.user) return
    countRequest?.abort()
    const controller = new AbortController()
    countRequest = controller
    try {
      const { data } = await userApi.unreadNotificationCount(controller.signal)
      if (!controller.signal.aborted) unreadCount.value = data
    } catch {
      // Keep the previous count during a temporary failure.
    } finally {
      if (countRequest === controller) countRequest = undefined
    }
  }

  async function markRead(type: NotificationType, id: number) {
    if (!auth.user) return false
    const { signal } = session
    try {
      await userApi.markNotificationRead(type, id, signal)
      if (signal.aborted) return false
      void refreshUnread()
      return true
    } catch {
      return false
    }
  }

  watch(() => auth.user?.id, () => {
    session.abort()
    session = new AbortController()
    countRequest?.abort()
    unreadCount.value = 0
    void refreshUnread()
  }, { immediate: true, flush: 'sync' })

  return { unreadCount, refreshUnread, markRead }
})
