<script setup lang="ts">
import { Bookmark, Check } from 'lucide-vue-next'
import { onBeforeUnmount, ref, useId, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { collectionApi } from '@/api/collections'
import { useAuthStore } from '@/stores/auth'
import type { CollectionFolder } from '@/types/api'

const props = defineProps<{ videoId: number }>()
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const picker = ref<HTMLDialogElement>()
const titleId = useId()
const saved = ref<number[]>([])
const folders = ref<CollectionFolder[]>([])
const loading = ref(false)
const changing = ref<number>()
const error = ref('')
let request: AbortController | undefined

function startRequest() {
  request?.abort()
  request = new AbortController()
  return request
}

async function refresh(includeFolders: boolean) {
  if (!auth.user || changing.value !== undefined) return
  const current = startRequest()
  const { signal } = current
  const videoId = props.videoId
  loading.value = includeFolders
  error.value = ''
  try {
    const [status, list] = await Promise.all([
      collectionApi.status(videoId, signal),
      includeFolders ? collectionApi.folders(signal) : undefined,
    ])
    if (signal.aborted) return
    saved.value = status.data
    if (list) folders.value = list.data
  } catch {
    if (!signal.aborted && includeFolders) error.value = '收藏夹加载失败，请重试。'
  } finally {
    if (request === current) {
      request = undefined
      loading.value = false
    }
  }
}

function openPicker() {
  if (!auth.user) {
    void router.push({ name: 'auth', query: { redirect: route.fullPath } })
    return
  }
  if (changing.value !== undefined || !picker.value || picker.value.open) return
  picker.value.showModal()
  folders.value = []
  void refresh(true)
}

async function toggleFolder(folderId: number) {
  const account = auth.user?.id
  if (!account || loading.value || changing.value !== undefined) return
  const current = startRequest()
  const { signal } = current
  const add = !saved.value.includes(folderId)
  changing.value = folderId
  error.value = ''
  try {
    const { data } = await collectionApi.setSaved(account, props.videoId, folderId, add, signal)
    if (signal.aborted) return
    const remaining = saved.value.filter(id => id !== folderId)
    saved.value = data.collected ? [...remaining, folderId] : remaining
  } catch (cause) {
    if (!signal.aborted) error.value = cause instanceof Error ? cause.message : '收藏状态更新失败，请重试。'
  } finally {
    if (request === current) {
      request = undefined
      changing.value = undefined
    }
  }
}

watch([() => auth.user?.id, () => props.videoId], () => {
  request?.abort()
  request = undefined
  if (picker.value?.open) picker.value.close()
  saved.value = []
  folders.value = []
  loading.value = false
  changing.value = undefined
  error.value = ''
  void refresh(false)
}, { immediate: true, flush: 'sync' })

onBeforeUnmount(() => request?.abort())
</script>

<template>
  <div>
    <button
      type="button"
      class="collection-trigger"
      aria-haspopup="dialog"
      :class="{ 'collection-trigger--saved': saved.length > 0 }"
      :disabled="changing !== undefined"
      @click="openPicker"
    >
      <Bookmark :size="22" :fill="saved.length ? 'currentColor' : 'none'" aria-hidden="true" />
      <span>{{ saved.length ? '已收藏' : '收藏' }}</span>
    </button>
    <Teleport to="body">
      <dialog ref="picker" class="collection-picker" :aria-labelledby="titleId">
        <header>
          <h2 :id="titleId">收藏到</h2>
          <button class="ghost-button" type="button" autofocus @click="picker?.close()">关闭</button>
        </header>
        <p v-if="loading" role="status">正在加载收藏夹…</p>
        <p v-if="error" class="error-banner" role="alert">{{ error }}</p>
        <button v-if="!loading && !folders.length && error" class="soft-button" type="button" @click="refresh(true)">重试加载</button>
        <div v-if="folders.length" class="folder-choices">
          <button
            v-for="folder in folders"
            :key="folder.id"
            type="button"
            :disabled="changing !== undefined"
            :aria-pressed="saved.includes(folder.id)"
            @click="toggleFolder(folder.id)"
          >
            <span>{{ folder.name }}</span>
            <span v-if="changing === folder.id" role="status">保存中…</span>
            <Check v-else-if="saved.includes(folder.id)" :size="18" aria-hidden="true" />
          </button>
        </div>
        <RouterLink class="text-button" to="/collections" @click="picker?.close()">管理我的收藏</RouterLink>
      </dialog>
    </Teleport>
  </div>
</template>

<style scoped>
.collection-trigger { display: flex; align-items: center; gap: 7px; border: 0; background: transparent; color: #626875; }
.collection-trigger:hover, .collection-trigger.collection-trigger--saved { color: var(--pink); }
.collection-picker { width: min(420px, calc(100vw - 32px)); max-height: 80vh; padding: 18px; border: 1px solid var(--line); border-radius: 14px; color: var(--text); box-shadow: var(--shadow); }
.collection-picker::backdrop { background: rgb(23 28 38 / 45%); }
.collection-picker header { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.collection-picker h2 { margin: 0; font-size: 18px; }
.collection-picker .text-button { display: inline-block; margin-top: 16px; }
.folder-choices { display: grid; gap: 6px; margin-top: 12px; }
.folder-choices button { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 42px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; background: #fff; color: var(--text); text-align: start; overflow-wrap: anywhere; }
.folder-choices button[aria-pressed='true'] { color: #a82643; background: var(--pink-soft); }
.folder-choices button:disabled { cursor: wait; }
.folder-choices svg { flex: none; }
</style>
