<script setup lang="ts">
import { ArrowRight, Film } from 'lucide-vue-next'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { waitForWatchHistoryWrites, watchHistoryApi } from '@/api/watchHistory'
import type { WatchHistoryEntry } from '@/api/watchHistory'
import { importLegacyWatchHistory } from '@/services/watchHistory'
import { useAuthStore } from '@/stores/auth'
import { formatDuration } from '@/utils/format'

const auth = useAuthStore()
const entries = ref<WatchHistoryEntry[]>([])
let request: AbortController | undefined

async function refresh() {
  const userId = auth.user?.id
  if (!userId || request) return

  const current = new AbortController()
  request = current
  try {
    await waitForWatchHistoryWrites(userId)
    if (current.signal.aborted) return
    await importLegacyWatchHistory(userId).catch(() => undefined)
    if (current.signal.aborted) return
    const result = await watchHistoryApi.list(userId, current.signal, { unfinished: true, limit: 4 })
    if (!current.signal.aborted) entries.value = result.data
  } catch {
    if (!current.signal.aborted) entries.value = []
  } finally {
    if (request === current) request = undefined
  }
}

watch(() => auth.user?.id, () => {
  request?.abort()
  request = undefined
  entries.value = []
  void refresh()
}, { immediate: true, flush: 'sync' })

onMounted(() => window.addEventListener('focus', refresh))
onBeforeUnmount(() => {
  request?.abort()
  window.removeEventListener('focus', refresh)
})
</script>

<template>
  <section v-if="entries.length" class="continue-watching" aria-labelledby="continue-watching-heading">
    <div class="section-heading shelf-heading">
      <h2 id="continue-watching-heading">继续观看</h2>
      <RouterLink :to="{ name: 'history' }" class="history-link">
        查看观看历史 <ArrowRight :size="16" aria-hidden="true" />
      </RouterLink>
    </div>
    <div class="shelf-grid">
      <RouterLink
        v-for="entry in entries" :key="entry.videoId"
        :to="{ name: 'video', params: { id: entry.videoId } }"
        :aria-label="entry.title"
        class="resume-card"
      >
        <div class="resume-cover">
          <img v-if="entry.coverUrl" :src="entry.coverUrl" alt="" loading="lazy" />
          <Film v-else :size="28" aria-hidden="true" />
          <progress :value="entry.progress.positionMs" :max="entry.progress.durationMs" aria-label="观看进度" />
        </div>
        <h3>{{ entry.title }}</h3>
        <p>已看 {{ formatDuration(entry.progress.positionMs / 1000) }}</p>
      </RouterLink>
    </div>
  </section>
</template>

<style scoped>
.shelf-heading { align-items: center; }
.history-link { display: inline-flex; align-items: center; gap: 5px; }
.shelf-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.resume-card { min-width: 0; }
.resume-cover {
  position: relative; display: grid; place-items: center; overflow: hidden;
  aspect-ratio: 16 / 9; border-radius: 10px; background: #eff1f5; color: var(--muted);
}
.resume-cover img { width: 100%; height: 100%; object-fit: cover; }
.resume-cover progress {
  position: absolute; inset: auto 0 0; width: 100%; height: 5px;
  appearance: none; border: 0; background: #dce0e8; accent-color: var(--pink);
}
.resume-cover progress::-webkit-progress-bar { background: #dce0e8; }
.resume-cover progress::-webkit-progress-value { background: var(--pink); }
.resume-card h3 { margin: 8px 0 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; }
.resume-card p { margin: 0; color: var(--muted); font-size: 13px; }
.resume-card:hover h3 { color: var(--pink); }
@media (max-width: 720px) { .shelf-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; } }
</style>
