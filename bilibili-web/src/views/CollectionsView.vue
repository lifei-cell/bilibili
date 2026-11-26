<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { socialApi } from '@/api'
import EmptyState from '@/components/EmptyState.vue'
import LibraryVideoRow from '@/components/LibraryVideoRow.vue'
import type { CollectionFolder, CollectionItem } from '@/types/api'

const pageSize = 12
const folders = ref<CollectionFolder[]>([])
const items = ref<CollectionItem[]>([])
const folderId = ref<number>()
const page = ref(1)
const total = ref(0)
const loading = ref(true)
const error = ref('')
const removalError = ref('')
const removing = ref(false)

async function load(targetPage = page.value) {
  loading.value = true
  error.value = ''
  removalError.value = ''
  page.value = targetPage
  try {
    const [folderResult, listResult] = await Promise.all([
      socialApi.folders(),
      socialApi.collections({ folderId: folderId.value, page: targetPage, size: pageSize }),
    ])
    folders.value = folderResult.data
    items.value = listResult.data
    total.value = listResult.total ?? listResult.data.length
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '收藏加载失败'
  } finally {
    loading.value = false
  }
}

async function remove(item: CollectionItem) {
  removing.value = true
  removalError.value = ''
  try {
    await socialApi.collect(item.videoId, true, item.folderId)
    await load(items.value.length === 1 && page.value > 1 ? page.value - 1 : page.value)
  } catch (cause) {
    removalError.value = cause instanceof Error ? cause.message : '移除收藏失败'
  } finally {
    removing.value = false
  }
}

onMounted(() => void load())
</script>

<template>
  <section class="page-shell library-page">
    <header class="library-heading">
      <h1>我的收藏</h1>
      <label class="library-filter">
        收藏夹
        <select v-model="folderId" :disabled="loading || removing" @change="load(1)">
          <option :value="undefined">全部收藏</option>
          <option v-for="folder in folders" :key="folder.id" :value="folder.id">{{ folder.name }}</option>
        </select>
      </label>
    </header>

    <p v-if="loading" role="status">正在加载收藏…</p>
    <div v-else-if="error" class="error-banner" role="alert">
      {{ error }} <button class="soft-button" @click="load()">重试</button>
    </div>
    <EmptyState v-else-if="items.length === 0" title="这里还没有收藏" description="在视频页点击收藏，即可在这里找到视频。" />
    <template v-else>
      <p v-if="removalError" class="error-banner" role="alert">{{ removalError }}</p>
      <div class="library-list">
        <LibraryVideoRow v-for="item in items" :key="item.id" :video="item">
          <p v-if="folderId === undefined">{{ folders.find(folder => folder.id === item.folderId)?.name }}</p>
          <template #actions>
            <button class="ghost-button" :disabled="removing" @click="remove(item)">移除收藏</button>
          </template>
        </LibraryVideoRow>
      </div>
    </template>
    <nav v-if="!loading && !error && (page > 1 || total > pageSize)" class="library-pagination" aria-label="收藏分页">
      <button class="ghost-button" :disabled="page === 1 || removing" @click="load(page - 1)">上一页</button>
      <span>第 {{ page }} 页</span>
      <button class="ghost-button" :disabled="page * pageSize >= total || removing" @click="load(page + 1)">下一页</button>
    </nav>
  </section>
</template>

<style scoped>
.library-filter { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--muted); font-size: 14px; }
.library-filter select { max-width: min(240px, 75vw); padding: 8px; border: 1px solid var(--line); border-radius: 6px; background: #fff; color: inherit; }
.library-pagination { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
</style>
