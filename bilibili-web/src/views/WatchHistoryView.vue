<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import EmptyState from '@/components/EmptyState.vue'
import LibraryVideoRow from '@/components/LibraryVideoRow.vue'
import { readWatchHistory, removeWatchHistoryEntry, watchHistoryKey } from '@/services/watchHistory'
import type { WatchHistoryEntry } from '@/services/watchHistory'
import { useAuthStore } from '@/stores/auth'
import { formatDuration } from '@/utils/format'

const auth = useAuthStore()
const entries = ref<WatchHistoryEntry[]>([])
const error = ref('')

function reload() {
  entries.value = auth.user ? readWatchHistory(auth.user.id) : []
}

function remove(videoId: number) {
  if (!auth.user) return
  if (removeWatchHistoryEntry(auth.user.id, videoId)) {
    error.value = ''
    reload()
  } else {
    error.value = '无法更新当前浏览器的观看历史'
  }
}

function onStorage(event: StorageEvent) {
  if (auth.user && (event.key === watchHistoryKey(auth.user.id) || event.key === null)) reload()
}

watch(() => auth.user?.id, reload, { immediate: true })
onMounted(() => window.addEventListener('storage', onStorage))
onBeforeUnmount(() => window.removeEventListener('storage', onStorage))
</script>

<template>
  <section class="page-shell library-page">
    <header class="library-heading">
      <div><h1>观看历史</h1><p>观看记录保存在当前浏览器。</p></div>
    </header>

    <p v-if="error" class="error-banner" role="alert">{{ error }}</p>
    <EmptyState v-if="entries.length === 0" title="还没有观看记录" description="开始播放后，可以在这里找到视频并继续观看。" />
    <div v-else class="library-list">
      <LibraryVideoRow v-for="entry in entries" :key="entry.videoId" :video="entry">
        <p>{{ entry.completed ? '已看完' : `继续观看 · ${formatDuration(entry.position)}` }}</p>
        <progress :value="entry.completed ? entry.duration : entry.position" :max="entry.duration" aria-label="观看进度" />
        <template #actions>
          <button class="ghost-button" @click="remove(entry.videoId)">删除记录</button>
        </template>
      </LibraryVideoRow>
    </div>
  </section>
</template>

<style scoped>
progress { display: block; width: min(100%, 180px); height: 6px; margin-top: 8px; accent-color: var(--pink); }
</style>
