<script setup lang="ts">
import { Film } from 'lucide-vue-next'
import { formatDuration } from '@/utils/format'

defineProps<{
  video: {
    videoId: number
    title: string
    coverUrl: string | null
    authorName: string
    duration: number
  }
}>()
</script>

<template>
  <article class="library-row">
    <RouterLink class="library-video" :to="{ name: 'video', params: { id: video.videoId } }" :aria-label="video.title">
      <div class="library-cover">
        <img v-if="video.coverUrl" :src="video.coverUrl" alt="" loading="lazy" />
        <Film v-else :size="24" aria-hidden="true" />
        <span>{{ formatDuration(video.duration) }}</span>
      </div>
      <div class="library-description">
        <h2>{{ video.title }}</h2>
        <p>{{ video.authorName }}</p>
        <slot />
      </div>
    </RouterLink>
    <slot name="actions" />
  </article>
</template>

<style scoped>
.library-row { display: flex; align-items: center; gap: 12px; padding: 12px; border: 1px solid var(--line); border-radius: 12px; background: #fff; }
.library-video { display: flex; align-items: center; flex: 1; min-width: 0; gap: 14px; }
.library-cover { position: relative; flex: 0 0 clamp(84px, 20vw, 160px); aspect-ratio: 16 / 9; display: grid; place-items: center; overflow: hidden; border-radius: 7px; background: #f1f3f6; color: var(--muted); }
.library-cover img { width: 100%; height: 100%; object-fit: cover; }
.library-cover span { position: absolute; bottom: 5px; right: 5px; padding: 2px 4px; border-radius: 4px; background: #272934; color: white; font-size: 11px; }
.library-description { min-width: 0; }
.library-description h2 { margin: 0; overflow-wrap: anywhere; font-size: 16px; }
.library-description p, :slotted(p) { margin: 6px 0 0; color: var(--muted); font-size: 13px; }
.library-video:hover h2 { color: var(--pink); }
@media (max-width: 540px) {
  .library-row { flex-wrap: wrap; }
  .library-video { flex-basis: 100%; }
}
</style>
