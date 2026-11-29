<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { waitForWatchHistoryWrites, watchHistoryApi } from '@/api/watchHistory'
import type { WatchHistoryEntry } from '@/api/watchHistory'
import EmptyState from '@/components/EmptyState.vue'
import LibraryVideoRow from '@/components/LibraryVideoRow.vue'
import { importLegacyWatchHistory } from '@/services/watchHistory'
import { useAuthStore } from '@/stores/auth'
import { formatDuration } from '@/utils/format'

const auth = useAuthStore()
const entries = ref<WatchHistoryEntry[]>([])
const error = ref('')
const loading = ref(false)
const removing = ref<number>()
let loadRequest: AbortController | undefined
let deleteRequest: AbortController | undefined

async function reload() {
  loadRequest?.abort()
  const userId = auth.user?.id
  if (!userId) return
  const request = new AbortController()
  loadRequest = request
  loading.value = true
  error.value = ''
  try {
    await waitForWatchHistoryWrites(userId)
    if (request.signal.aborted) return
    const importFailed = await importLegacyWatchHistory(userId).then(() => false, () => true)
    if (request.signal.aborted) return
    const result = await watchHistoryApi.list(userId, request.signal)
    if (request.signal.aborted) return
    entries.value = result.data
    if (importFailed) error.value = '旧浏览器记录暂未同步，可以重试。'
  } catch {
    if (!request.signal.aborted) error.value = '暂时无法加载观看历史。'
  } finally {
    if (loadRequest === request) {
      loadRequest = undefined
      loading.value = false
    }
  }
}

async function remove(videoId: number) {
  const userId = auth.user?.id
  if (!userId || deleteRequest) return
  const request = new AbortController()
  deleteRequest = request
  removing.value = videoId
  error.value = ''
  try {
    await watchHistoryApi.remove(userId, videoId, request.signal)
    if (request.signal.aborted) return
    entries.value = entries.value.filter(entry => entry.videoId !== videoId)
    void reload()
  } catch {
    if (!request.signal.aborted) error.value = '删除观看记录失败，请重试。'
  } finally {
    if (deleteRequest === request) {
      deleteRequest = undefined
      removing.value = undefined
    }
  }
}

watch(() => auth.user?.id, () => {
  loadRequest?.abort()
  deleteRequest?.abort()
  deleteRequest = undefined
  entries.value = []
  error.value = ''
  loading.value = false
  removing.value = undefined
  void reload()
}, { immediate: true, flush: 'sync' })
onMounted(() => window.addEventListener('focus', reload))
onBeforeUnmount(() => {
  loadRequest?.abort()
  deleteRequest?.abort()
  window.removeEventListener('focus', reload)
})
</script>

<template>
  <section class="page-shell library-page" :aria-busy="loading">
    <header class="library-heading">
      <div><h1>观看历史</h1><p>登录同一账号，可在其他设备继续观看。</p></div>
    </header>

    <p v-if="error" class="error-banner" role="alert">
      {{ error }} <button class="ghost-button" @click="reload">重试</button>
    </p>
    <p v-if="loading && entries.length === 0" role="status">正在加载观看历史…</p>
    <EmptyState v-else-if="!error && entries.length === 0" title="还没有观看记录" description="开始播放后，可以在这里找到视频并继续观看。" />
    <div v-if="entries.length" class="library-list">
      <LibraryVideoRow v-for="entry in entries" :key="entry.videoId" :video="{ ...entry, duration: entry.progress.durationMs / 1000 }">
        <p>{{ entry.progress.completed ? '已看完' : `继续观看 · ${formatDuration(entry.progress.positionMs / 1000)}` }}</p>
        <progress :value="entry.progress.completed ? entry.progress.durationMs : entry.progress.positionMs" :max="entry.progress.durationMs" aria-label="观看进度" />
        <template #actions>
          <button class="ghost-button" :disabled="removing !== undefined" @click="remove(entry.videoId)">删除记录</button>
        </template>
      </LibraryVideoRow>
    </div>
  </section>
</template>

<style scoped>
progress { display: block; width: min(100%, 180px); height: 6px; margin-top: 8px; accent-color: var(--pink); }
</style>
