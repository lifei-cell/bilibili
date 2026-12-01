<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { collectionApi, type CollectionFolderInput } from '@/api/collections'
import CollectionFolderEditor from '@/components/CollectionFolderEditor.vue'
import EmptyState from '@/components/EmptyState.vue'
import LibraryVideoRow from '@/components/LibraryVideoRow.vue'
import { useAuthStore } from '@/stores/auth'
import type { CollectionFolder, CollectionItem } from '@/types/api'

const auth = useAuthStore()
const pageSize = 12
const folders = ref<CollectionFolder[]>([])
const items = ref<CollectionItem[]>([])
const folderId = ref<number>()
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const error = ref('')
const removalError = ref('')
const removing = ref(false)
const editor = ref<{ folder?: CollectionFolder }>()
const editError = ref('')
const saving = ref(false)
const busy = computed(() => loading.value || removing.value || saving.value)
const selectedFolder = computed(() => folders.value.find(folder => folder.id === folderId.value))
let session = new AbortController()

async function load(targetPage = page.value) {
  if (!auth.isLoggedIn) return
  const { signal } = session
  loading.value = true
  error.value = ''
  removalError.value = ''
  page.value = targetPage
  try {
    const [folderResult, listResult] = await Promise.all([
      collectionApi.folders(signal),
      collectionApi.list({ folderId: folderId.value, page: targetPage, size: pageSize }, signal),
    ])
    if (signal.aborted) return
    folders.value = folderResult.data
    items.value = listResult.data
    total.value = listResult.total ?? listResult.data.length
  } catch (cause) {
    if (!signal.aborted) error.value = cause instanceof Error ? cause.message : '收藏加载失败'
  } finally {
    if (!signal.aborted) loading.value = false
  }
}

async function remove(item: CollectionItem) {
  const account = auth.user?.id
  if (!account || busy.value) return
  const { signal } = session
  removing.value = true
  removalError.value = ''
  try {
    await collectionApi.setSaved(account, item.videoId, item.folderId, false, signal)
    if (!signal.aborted) await load(items.value.length === 1 && page.value > 1 ? page.value - 1 : page.value)
  } catch (cause) {
    if (!signal.aborted) removalError.value = cause instanceof Error ? cause.message : '移除收藏失败'
  } finally {
    if (!signal.aborted) removing.value = false
  }
}

function openEditor(folder?: CollectionFolder) {
  editError.value = ''
  editor.value = { folder }
}

async function saveFolder(data: CollectionFolderInput) {
  const account = auth.user?.id
  if (!account || !editor.value || busy.value) return
  const { signal } = session
  const existing = editor.value.folder
  saving.value = true
  editError.value = ''
  try {
    let id = existing?.id
    if (id === undefined) id = (await collectionApi.createFolder(account, data, signal)).data.id
    else await collectionApi.updateFolder(account, id, data, signal)
    if (signal.aborted) return
    folderId.value = id
    editor.value = undefined
    await load(existing ? page.value : 1)
  } catch (cause) {
    if (!signal.aborted) editError.value = cause instanceof Error ? cause.message : '收藏夹保存失败'
  } finally {
    if (!signal.aborted) saving.value = false
  }
}

watch(() => auth.user?.id, () => {
  session.abort()
  session = new AbortController()
  folders.value = []
  items.value = []
  editor.value = undefined
  folderId.value = undefined
  page.value = 1
  total.value = 0
  loading.value = false
  removing.value = false
  saving.value = false
  error.value = ''
  removalError.value = ''
  void load(1)
}, { immediate: true, flush: 'sync' })

onBeforeUnmount(() => session.abort())
</script>

<template>
  <section class="page-shell library-page">
    <header class="library-heading">
      <h1>我的收藏</h1>
      <div v-if="auth.isLoggedIn" class="folder-tools">
        <label class="library-filter">
          收藏夹
          <select v-model="folderId" :disabled="busy || Boolean(editor)" @change="load(1)">
            <option :value="undefined">全部收藏</option>
            <option v-for="folder in folders" :key="folder.id" :value="folder.id">{{ folder.name }}</option>
          </select>
        </label>
        <button v-if="selectedFolder && selectedFolder.id !== 0" class="ghost-button" type="button" :disabled="busy || Boolean(editor)" @click="openEditor(selectedFolder)">编辑收藏夹</button>
        <button class="soft-button" type="button" :disabled="busy || Boolean(editor)" @click="openEditor()">新建收藏夹</button>
      </div>
    </header>

    <CollectionFolderEditor
      v-if="editor"
      :folder="editor.folder"
      :saving="saving"
      :error="editError"
      @save="saveFolder"
      @cancel="editor = undefined"
    />
    <p v-else-if="selectedFolder?.description" class="folder-description">{{ selectedFolder.description }}</p>

    <RouterLink v-if="!auth.isLoggedIn" class="primary-button" :to="{ name: 'auth', query: { redirect: '/collections' } }">重新登录</RouterLink>
    <p v-else-if="loading" role="status">正在加载收藏…</p>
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
            <button class="ghost-button" :disabled="busy || Boolean(editor)" @click="remove(item)">移除收藏</button>
          </template>
        </LibraryVideoRow>
      </div>
    </template>
    <nav v-if="!loading && !error && (page > 1 || total > pageSize)" class="library-pagination" aria-label="收藏分页">
      <button class="ghost-button" :disabled="page === 1 || busy || Boolean(editor)" @click="load(page - 1)">上一页</button>
      <span>第 {{ page }} 页</span>
      <button class="ghost-button" :disabled="page * pageSize >= total || busy || Boolean(editor)" @click="load(page + 1)">下一页</button>
    </nav>
  </section>
</template>

<style scoped>
.folder-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.folder-description { color: var(--muted); white-space: pre-wrap; overflow-wrap: anywhere; }
.library-filter { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--muted); font-size: 14px; }
.library-filter select { max-width: min(240px, 75vw); padding: 8px; border: 1px solid var(--line); border-radius: 6px; background: #fff; color: inherit; }
.library-pagination { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
</style>
