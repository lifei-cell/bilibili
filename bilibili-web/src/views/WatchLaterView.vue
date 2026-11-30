<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { watchLaterApi } from '@/api/watchLater'
import type { WatchLaterEntry } from '@/api/watchLater'
import EmptyState from '@/components/EmptyState.vue'
import LibraryVideoRow from '@/components/LibraryVideoRow.vue'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const items = ref<WatchLaterEntry[]>([])
const nextCursor = ref<string | null>(null)
const loading = ref(false)
const removing = ref<number>()
const error = ref('')
let request: AbortController | undefined

async function load(append = false) {
  if (request || (append && !nextCursor.value)) return
  const account = auth.user?.id
  if (!account) return

  const current = new AbortController()
  request = current
  error.value = ''
  loading.value = true
  try {
    const result = await watchLaterApi.list(account, append ? nextCursor.value : null, current.signal)
    if (current.signal.aborted) return
    items.value = append ? [...items.value, ...result.data.items] : result.data.items
    nextCursor.value = result.data.nextCursor
  } catch {
    if (!current.signal.aborted) error.value = '暂时无法加载清单，请重试。'
  } finally {
    if (request === current) {
      request = undefined
      loading.value = false
    }
  }
}

async function remove(videoId: number) {
  const account = auth.user?.id
  if (!account || request) return

  const current = new AbortController()
  request = current
  removing.value = videoId
  error.value = ''
  try {
    await watchLaterApi.remove(account, videoId, current.signal)
    if (!current.signal.aborted) items.value = items.value.filter(item => item.videoId !== videoId)
  } catch {
    if (!current.signal.aborted) error.value = '移除失败，请重试。'
  } finally {
    if (request === current) {
      request = undefined
      removing.value = undefined
    }
  }
}

watch(() => auth.user?.id, () => {
  request?.abort()
  request = undefined
  items.value = []
  nextCursor.value = null
  loading.value = false
  removing.value = undefined
  error.value = ''
  void load()
}, { immediate: true, flush: 'sync' })

onBeforeUnmount(() => request?.abort())
</script>

<template>
  <section class="page-shell library-page" :aria-busy="loading">
    <header class="library-heading">
      <h1>稍后再看</h1>
      <button class="ghost-button" type="button" :disabled="loading || removing !== undefined" @click="load()">刷新</button>
    </header>

    <p v-if="error" class="error-banner" role="alert">{{ error }}</p>
    <p v-if="loading && items.length === 0" role="status">正在加载清单…</p>
    <EmptyState v-else-if="!error && !items.length && !nextCursor" title="清单还是空的" description="在视频页点「稍后再看」，就能把想看的视频留在这里。" />

    <div v-if="items.length" class="library-list">
      <LibraryVideoRow v-for="item in items" :key="item.videoId" :video="item">
        <template #actions>
          <button class="ghost-button" type="button" :disabled="loading || removing !== undefined" @click="remove(item.videoId)">
            {{ removing === item.videoId ? '移除中…' : '移除' }}
          </button>
        </template>
      </LibraryVideoRow>
    </div>

    <div v-if="nextCursor" class="library-pagination">
      <button class="ghost-button" type="button" :disabled="loading || removing !== undefined" @click="load(true)">加载更多</button>
    </div>
  </section>
</template>

<style scoped>
.library-pagination { display: flex; justify-content: center; margin-top: 18px; }
</style>
