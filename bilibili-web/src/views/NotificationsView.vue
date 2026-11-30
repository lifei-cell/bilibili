<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { userApi } from '@/api'
import EmptyState from '@/components/EmptyState.vue'
import { useAuthStore } from '@/stores/auth'
import { useNotificationStore } from '@/stores/notifications'
import type { NotificationCursor, NotificationItem, NotificationType } from '@/types/api'
import { relativeTime } from '@/utils/format'

const auth = useAuthStore()
const notifications = useNotificationStore()
const type = ref<NotificationType>('reply')
const labels = { reply: '评论回复', review: '投稿审核' } as const
const items = ref<NotificationItem[]>([])
const nextCursor = ref<NotificationCursor | null>(null)
const loading = ref(false)
const error = ref('')
const markingAll = ref(false)
const markAllError = ref('')
let request: AbortController | undefined
let bulkRequest: Promise<boolean> | undefined

async function load(cursor?: NotificationCursor) {
  if (request || !auth.user) return
  const controller = new AbortController()
  request = controller
  loading.value = true
  error.value = ''
  try {
    const { data } = await userApi.notifications(type.value, cursor, controller.signal)
    if (controller.signal.aborted) return
    if (cursor) items.value.push(...data.items)
    else items.value = data.items
    nextCursor.value = data.nextCursor
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : '消息加载失败'
  } finally {
    if (request === controller) {
      request = undefined
      loading.value = false
    }
  }
}

function destination(item: NotificationItem) {
  return type.value === 'reply'
    ? { name: 'video', params: { id: item.videoId }, query: { comment: item.id } }
    : { name: 'creator-submissions', query: { video: item.videoId } }
}

async function markOpened(item: NotificationItem) {
  if (!item.read && await notifications.markRead(type.value, item.id)) item.read = true
}

function reload() {
  request?.abort()
  request = undefined
  items.value = []
  nextCursor.value = null
  loading.value = false
  error.value = ''
  void load()
}

async function markAllRead() {
  if (bulkRequest) return
  markingAll.value = true
  markAllError.value = ''
  const operation = notifications.markAllRead()
  bulkRequest = operation
  const success = await operation
  if (bulkRequest !== operation) return
  bulkRequest = undefined
  markingAll.value = false
  if (success) reload()
  else markAllError.value = '标记已读失败，请重试'
}

watch([type, () => auth.user?.id], reload, { immediate: true })
watch(() => auth.user?.id, () => {
  bulkRequest = undefined
  markingAll.value = false
  markAllError.value = ''
}, { flush: 'sync' })

onBeforeUnmount(() => {
  request?.abort()
  bulkRequest = undefined
})
</script>

<template>
  <section class="page-shell library-page">
    <header class="library-heading"><h1>站内消息</h1></header>
    <div v-if="!auth.isLoggedIn" class="messages-action">
      <RouterLink class="primary-button" :to="{ name: 'auth', query: { redirect: '/notifications' } }">重新登录</RouterLink>
    </div>
    <template v-else>
      <div class="messages-toolbar">
        <div class="messages-tabs" role="group" aria-label="消息类型">
          <button
            v-for="(label, key) in labels"
            :key="key"
            type="button"
            class="soft-button"
            :aria-pressed="type === key"
            @click="type = key"
          >
            {{ label }}
          </button>
        </div>
        <button type="button" class="soft-button" :disabled="markingAll" @click="markAllRead">
          {{ markingAll ? '正在标记…' : '全部标为已读' }}
        </button>
      </div>
      <p v-if="markAllError" class="error-banner" role="alert">{{ markAllError }}</p>
      <p v-if="loading && !items.length" role="status">正在加载消息…</p>
      <div v-if="error" class="error-banner" role="alert">
        {{ error }} <button v-if="!items.length" type="button" class="soft-button" @click="load()">重试</button>
      </div>
      <div v-if="items.length" class="library-list">
        <article v-for="item in items" :key="item.id" class="message-item" :class="{ 'message-item--unread': !item.read }">
          <div>
            <h2>
              {{ type === 'reply' ? `${item.actorName} 回复了你` : item.reviewStatus === 1 ? '投稿审核通过' : '投稿审核未通过' }}
              <span v-if="!item.read" class="message-unread">未读</span>
            </h2>
            <time :datetime="item.createdAt">{{ relativeTime(item.createdAt) }}</time>
          </div>
          <p class="message-video">{{ item.videoTitle }}</p>
          <p v-if="item.body" class="message-body">{{ item.body }}</p>
          <RouterLink class="ghost-button" :to="destination(item)" @click="markOpened(item)" @auxclick.middle="markOpened(item)">
            {{ type === 'reply' ? '查看回复' : '查看投稿' }}
          </RouterLink>
        </article>
      </div>
      <EmptyState v-else-if="!loading && !error" :title="`还没有${labels[type]}消息`" />
      <div v-if="nextCursor" class="messages-action">
        <button type="button" class="soft-button" :disabled="loading" @click="load(nextCursor)">
          {{ loading ? '正在加载…' : '加载更多' }}
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.messages-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 18px; }
.messages-tabs { display: flex; gap: 8px; }
.messages-tabs [aria-pressed=true] { color: var(--pink); background: var(--pink-soft); }
.message-item { padding: 16px; background: white; border: 1px solid var(--line); border-radius: 12px; }
.message-item--unread { border-inline-start: 3px solid var(--pink); }
.message-unread { margin-inline-start: 5px; color: #bd2e4a; font-size: 12px; font-weight: 600; }
.message-item > div { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.message-item h2 { margin: 0; font-size: 16px; overflow-wrap: anywhere; }
.message-item time { color: var(--muted); font-size: 12px; white-space: nowrap; }
.message-item p { overflow-wrap: anywhere; }
.message-video { margin: 8px 0 0; color: var(--muted); font-size: 13px; }
.message-body { margin: 8px 0 0; }
.message-item .ghost-button { margin: 6px 0 0; padding-inline: 0; }
.messages-action { text-align: center; margin-top: 20px; }
</style>
