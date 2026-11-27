<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { videoApi } from '@/api'
import EmptyState from '@/components/EmptyState.vue'
import VideoCard from '@/components/VideoCard.vue'
import { useAuthStore } from '@/stores/auth'
import type { FollowingFeedCursor, VideoListItem } from '@/types/api'

const auth = useAuthStore()
const videos = ref<VideoListItem[]>([])
const nextCursor = ref<FollowingFeedCursor | null>(null)
const loading = ref(false)
const error = ref('')
let request: AbortController | undefined

async function load(cursor?: FollowingFeedCursor) {
  if (request || !auth.user) return
  const controller = new AbortController()
  request = controller
  loading.value = true
  error.value = ''
  try {
    const { data } = await videoApi.following(20, cursor, controller.signal)
    if (controller.signal.aborted) return
    const page = data.items.map(({ publishedAt, ...video }) => ({ ...video, createTime: publishedAt }))
    if (cursor) videos.value.push(...page)
    else videos.value = page
    nextCursor.value = data.nextCursor
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : '关注动态加载失败'
  } finally {
    if (request === controller) {
      request = undefined
      loading.value = false
    }
  }
}

watch(() => auth.user?.id, (userId) => {
  request?.abort()
  request = undefined
  videos.value = []
  nextCursor.value = null
  loading.value = false
  error.value = ''
  if (userId) void load()
}, { immediate: true })

onBeforeUnmount(() => request?.abort())
</script>

<template>
  <section class="page-shell following-page">
    <header class="library-heading">
      <h1>关注动态</h1>
      <button v-if="auth.isLoggedIn" type="button" class="soft-button" :disabled="loading" @click="load()">刷新动态</button>
    </header>

    <div v-if="!auth.isLoggedIn" class="following-empty">
      <EmptyState title="登录后查看关注动态" description="关注的创作者发布视频后，可以在这里找到。" />
      <RouterLink class="primary-button" :to="{ name: 'auth', query: { redirect: '/following' } }">去登录</RouterLink>
    </div>
    <template v-else>
      <div v-if="error" class="error-banner" role="alert">{{ error }}</div>
      <p v-if="loading && videos.length === 0" role="status">正在加载关注动态…</p>
      <div v-else-if="videos.length" class="video-grid">
        <VideoCard v-for="video in videos" :key="video.id" :video="video" />
      </div>
      <div v-else-if="!error" class="following-empty">
        <EmptyState title="还没有关注动态" description="去发现喜欢的作者，关注后在这里看他们的投稿。" />
        <RouterLink class="primary-button" to="/">去发现视频</RouterLink>
      </div>
      <div v-if="nextCursor" class="following-more">
        <button type="button" class="soft-button" :disabled="loading" @click="load(nextCursor)">
          {{ loading ? '正在加载…' : '加载更多' }}
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.following-page { padding-bottom: 32px; }
.following-empty { text-align: center; }
.following-more { display: flex; justify-content: center; margin-top: 28px; }
</style>
