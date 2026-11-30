<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import { Search } from 'lucide-vue-next'
import { searchApi } from '@/api'

const props = defineProps<{ compact?: boolean; autofocus?: boolean }>()
const keyword = defineModel<string>({ required: true })
const emit = defineEmits<{ search: [keyword: string] }>()
const suggestions = ref<string[]>([])
const active = ref(-1)
const open = ref(false)
const maxKeywordLength = 200
const listId = useId()
const optionId = (index: number) => `${listId}-${index}`

watch([() => keyword.value.trim(), open], ([value, enabled], _, onCleanup) => {
  suggestions.value = []
  active.value = -1
  if (!enabled || !value || value.length > maxKeywordLength) return

  const controller = new AbortController()
  const timer = window.setTimeout(async () => {
    try {
      const { data } = await searchApi.suggest(value, 8, controller.signal)
      if (!controller.signal.aborted) suggestions.value = data
    } catch {
      // Suggestions are optional. The user can still submit the typed query.
    }
  }, 250)
  onCleanup(() => {
    window.clearTimeout(timer)
    controller.abort()
  })
}, { flush: 'sync' })

function submit(value = keyword.value) {
  open.value = false
  const query = value.trim()
  if (query || !props.compact) {
    keyword.value = query
    emit('search', query)
  }
}

function onInput(event: InputEvent) {
  if (!event.isComposing) open.value = true
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    open.value = false
    return
  }

  const count = suggestions.value.length
  if (event.key === 'Enter' && active.value >= 0) {
    event.preventDefault()
    submit(suggestions.value[active.value])
  }
  if (count && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault()
    active.value = event.key === 'ArrowDown'
      ? (active.value + 1) % count
      : (active.value <= 0 ? count - 1 : active.value - 1)
    document.getElementById(optionId(active.value))?.scrollIntoView({ block: 'nearest' })
  }
}
</script>

<template>
  <form
    class="video-search"
    :class="{ 'video-search--compact': compact }"
    :aria-label="compact ? '顶部搜索' : '视频搜索'"
    role="search"
    @submit.prevent="submit()"
  >
    <Search v-if="!compact" :size="21" class="search-icon" aria-hidden="true" />
    <input
      v-model="keyword"
      :autofocus="autofocus"
      :placeholder="compact ? '搜索你感兴趣的视频' : '输入视频标题或标签'"
      :aria-label="compact ? '站内搜索' : '搜索视频'"
      :aria-expanded="suggestions.length > 0"
      :aria-controls="suggestions.length ? listId : undefined"
      :aria-activedescendant="active >= 0 ? optionId(active) : undefined"
      role="combobox"
      aria-autocomplete="list"
      autocomplete="off"
      :maxlength="maxKeywordLength"
      @input="onInput"
      @focus="open = true"
      @blur="open = false"
      @compositionstart="open = false"
      @keydown="onKeydown"
    />
    <button v-if="compact" type="submit" class="search-submit" aria-label="提交搜索">
      <Search :size="19" aria-hidden="true" />
    </button>
    <button v-else type="submit" class="primary-button">搜索</button>
    <ul v-if="suggestions.length" :id="listId" class="suggestions" role="listbox" aria-label="搜索建议">
      <li
        v-for="(title, index) in suggestions"
        :id="optionId(index)"
        :key="title"
        :aria-selected="index === active"
        role="option"
        @pointerdown.prevent
        @click="submit(title)"
      >
        {{ title }}
      </li>
    </ul>
  </form>
</template>

<style scoped>
.video-search {
  position: relative;
  width: min(650px, 100%);
  height: 54px;
  margin: auto;
  padding: 5px 6px 5px 18px;
  display: flex;
  align-items: center;
  gap: 10px;
  border: 1px solid transparent;
  border-radius: 14px;
  background: #fff;
  box-shadow: var(--shadow);
}
.video-search--compact {
  width: auto;
  height: 42px;
  margin: 0 0 0 auto;
  padding: 4px 5px 4px 0;
  gap: 0;
  border-color: #dedfe5;
  border-radius: 12px;
  background: #f5f6f8;
  box-shadow: none;
}
.video-search:focus-within { border-color: #ff9aae; background: #fff; box-shadow: 0 0 0 3px rgba(255,92,124,.08); }
.video-search input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; }
.video-search--compact input { padding: 0 12px; font-size: 14px; }
.search-icon { flex: none; color: #7b8190; }
.search-submit { flex: 0 0 48px; height: 32px; border: 0; border-radius: 9px; color: #5c6270; background: #fff; display: grid; place-items: center; }
.suggestions {
  position: absolute;
  z-index: 2;
  inset: calc(100% + 6px) 0 auto;
  max-height: min(270px, 48vh);
  overflow-y: auto;
  margin: 0;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #fff;
  box-shadow: var(--shadow);
  list-style: none;
  text-align: start;
}
.suggestions li { padding: 9px 12px; border-radius: 8px; cursor: pointer; overflow-wrap: anywhere; }
.suggestions li[aria-selected='true'], .suggestions li:hover { background: var(--pink-soft); color: #a82643; }
</style>
