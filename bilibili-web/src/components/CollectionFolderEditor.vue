<script setup lang="ts">
import { ref } from 'vue'
import type { CollectionFolderInput } from '@/api/collections'
import type { CollectionFolder } from '@/types/api'

const props = defineProps<{ folder?: CollectionFolder; saving: boolean; error: string }>()
const emit = defineEmits<{ save: [input: CollectionFolderInput]; cancel: [] }>()
const name = ref(props.folder?.name ?? '')
const description = ref(props.folder?.description ?? '')

function submit() {
  if (!props.saving && name.value.trim()) {
    emit('save', { name: name.value.trim(), description: description.value.trim() })
  }
}
</script>

<template>
  <form class="folder-editor" @submit.prevent="submit">
    <h2>{{ folder ? '编辑收藏夹' : '新建收藏夹' }}</h2>
    <label class="field">收藏夹名称<input v-model="name" maxlength="50" required :disabled="saving" /></label>
    <label class="field">简介（选填）<textarea v-model="description" rows="2" maxlength="200" :disabled="saving" /></label>
    <p v-if="error" class="error-banner" role="alert">{{ error }}</p>
    <div class="folder-editor-actions">
      <button class="ghost-button" type="button" :disabled="saving" @click="emit('cancel')">取消</button>
      <button class="primary-button" type="submit" :disabled="saving || !name.trim()">
        {{ saving ? '保存中…' : '保存' }}
      </button>
    </div>
  </form>
</template>

<style scoped>
.folder-editor { display: grid; gap: 12px; margin-bottom: 18px; padding: 18px; border: 1px solid var(--line); border-radius: 12px; background: #fff; }
.folder-editor h2 { margin: 0; font-size: 17px; }
.folder-editor textarea { resize: vertical; }
.folder-editor .error-banner { margin: 0; }
.folder-editor-actions { display: flex; justify-content: flex-end; gap: 8px; }
</style>
