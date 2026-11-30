<script setup lang="ts">
import { ListPlus, ListVideo } from 'lucide-vue-next'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { watchLaterApi } from '@/api/watchLater'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{ videoId: number }>()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const saved = ref<boolean | null>(null)
const busy = ref(false)
const error = ref('')
let request: AbortController | undefined

async function refresh() {
  const account = auth.user?.id
  if (!account || request) return
  const current = new AbortController()
  request = current
  busy.value = true
  error.value = ''
  try {
    const result = await watchLaterApi.contains(account, props.videoId, current.signal)
    if (!current.signal.aborted) saved.value = result.data
  } catch {
    if (!current.signal.aborted) error.value = '无法加载稍后再看状态。'
  } finally {
    finish(current)
  }
}

function finish(current: AbortController) {
  if (request === current) {
    request = undefined
    busy.value = false
  }
}

async function toggle() {
  const account = auth.user?.id
  if (!account) {
    await router.push({ name: 'auth', query: { redirect: route.fullPath } })
    return
  }
  if (request) return
  if (saved.value === null) {
    await refresh()
    return
  }
  const current = new AbortController()
  const adding = !saved.value
  request = current
  busy.value = true
  error.value = ''
  try {
    const operation = adding ? watchLaterApi.add : watchLaterApi.remove
    await operation(account, props.videoId, current.signal)
    if (!current.signal.aborted) saved.value = adding
  } catch {
    if (!current.signal.aborted) error.value = adding ? '加入失败，请重试。' : '移除失败，请重试。'
  } finally {
    finish(current)
  }
}

watch([() => auth.user?.id, () => props.videoId], () => {
  request?.abort()
  request = undefined
  saved.value = null
  busy.value = false
  error.value = ''
  void refresh()
}, { immediate: true, flush: 'sync' })

onMounted(() => window.addEventListener('focus', refresh))
onBeforeUnmount(() => {
  request?.abort()
  window.removeEventListener('focus', refresh)
})
</script>

<template>
  <div class="watch-later-action">
    <button type="button" :disabled="busy" :aria-pressed="saved === true" @click="toggle">
      <ListVideo v-if="saved" :size="22" aria-hidden="true" />
      <ListPlus v-else :size="22" aria-hidden="true" />
      <span>{{ saved ? '已加入稍后再看' : '稍后再看' }}</span>
    </button>
    <small v-if="error" role="status">{{ error }}</small>
  </div>
</template>

<style scoped>
button { display: flex; align-items: center; gap: 7px; border: 0; background: transparent; color: #626875; }
button:hover, button[aria-pressed='true'] { color: var(--pink); }
button:disabled { cursor: wait; opacity: .65; }
small { display: block; margin-top: 4px; color: var(--muted); font-size: 12px; }
</style>
