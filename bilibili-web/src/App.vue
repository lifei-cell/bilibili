<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Bell, Clock3, ListVideo, Menu, Upload, UsersRound, X } from 'lucide-vue-next'
import { categoryApi } from '@/api'
import VideoSearchField from '@/components/VideoSearchField.vue'
import { useAuthStore } from '@/stores/auth'
import { useNotificationStore } from '@/stores/notifications'
import { avatarFallback, categories, replaceCategories } from '@/utils/format'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const notifications = useNotificationStore()
const keyword = ref('')
const mobileOpen = ref(false)
const isImmersive = computed(() => route.name === 'auth')
const notificationLabel = computed(() => notifications.unreadCount
  ? `站内消息，${notifications.unreadCount} 条未读`
  : '站内消息')
const unreadBadge = computed(() => notifications.unreadCount > 99 ? '99+' : notifications.unreadCount)

function submitSearch(value: string) {
  void router.push({ name: 'search', query: { keyword: value } })
}

watch(() => route.fullPath, () => {
  if (route.name === 'search') keyword.value = typeof route.query.keyword === 'string' ? route.query.keyword : ''
}, { immediate: true })

onMounted(async () => {
  window.addEventListener('focus', notifications.refreshUnread)
  await auth.hydrate()
  try {
    replaceCategories((await categoryApi.list()).data || [])
  } catch {
    // Keep the built-in list while the backend is unavailable.
  }
})

onBeforeUnmount(() => window.removeEventListener('focus', notifications.refreshUnread))
watch(() => route.name, (name) => {
  if (name === 'notifications') void notifications.refreshUnread()
})
</script>

<template>
  <header v-if="!isImmersive" class="site-header">
    <div class="header-inner">
      <RouterLink class="brand" to="/" aria-label="BiliCloud 首页">
        <span class="brand-mark">B</span><span>BiliCloud</span>
      </RouterLink>

      <nav class="main-nav">
        <RouterLink to="/">首页</RouterLink>
        <RouterLink :to="{ name: 'search', query: { sort: 'hot' } }">热门</RouterLink>
        <a href="#categories">频道</a>
      </nav>

      <VideoSearchField v-model="keyword" class="header-search" compact @search="submitSearch" />

      <div class="header-actions">
        <RouterLink class="following-entry" to="/following" aria-label="关注动态"><UsersRound :size="18" aria-hidden="true" />关注</RouterLink>
        <template v-if="auth.isLoggedIn">
          <RouterLink v-if="auth.user?.role === 'admin'" class="icon-button admin-entry" to="/admin">治理后台</RouterLink>
          <RouterLink class="icon-button creator-entry" to="/creator/analytics">数据中心</RouterLink>
          <RouterLink class="avatar-link" :to="`/space/${auth.user?.id}`">
            <img :src="auth.user?.avatar || avatarFallback(auth.user?.nickname || auth.user?.username)" alt="头像" />
          </RouterLink>
          <RouterLink class="icon-button notifications-entry" to="/notifications" title="站内消息" :aria-label="notificationLabel">
            <Bell :size="20" aria-hidden="true" />
            <span v-if="unreadBadge" class="unread-badge" aria-hidden="true">{{ unreadBadge }}</span>
          </RouterLink>
          <RouterLink class="icon-button" to="/history" aria-label="观看历史" title="观看历史"><Clock3 :size="20" /></RouterLink>
          <RouterLink class="icon-button" to="/watch-later" aria-label="稍后再看" title="稍后再看"><ListVideo :size="20" aria-hidden="true" /></RouterLink>
        </template>
        <RouterLink v-else class="login-button" to="/auth">登录</RouterLink>
        <RouterLink class="upload-button" to="/upload"><Upload :size="18" />投稿</RouterLink>
        <button class="mobile-toggle" aria-label="导航菜单" :aria-expanded="mobileOpen" @click="mobileOpen = !mobileOpen"><X v-if="mobileOpen" /><Menu v-else /></button>
      </div>
    </div>
    <div v-if="mobileOpen" class="mobile-menu">
      <RouterLink to="/" @click="mobileOpen = false">首页</RouterLink>
      <RouterLink :to="{ name: 'search' }" @click="mobileOpen = false">搜索视频</RouterLink>
      <RouterLink to="/following" @click="mobileOpen = false">关注动态</RouterLink>
      <RouterLink v-if="auth.isLoggedIn" class="mobile-notifications" to="/notifications" :aria-label="notificationLabel" @click="mobileOpen = false">
        站内消息 <span v-if="unreadBadge" class="unread-badge" aria-hidden="true">{{ unreadBadge }}</span>
      </RouterLink>
      <RouterLink v-if="auth.isLoggedIn" to="/history" @click="mobileOpen = false">观看历史</RouterLink>
      <RouterLink v-if="auth.isLoggedIn" to="/watch-later" @click="mobileOpen = false">稍后再看</RouterLink>
      <RouterLink v-for="item in categories.slice(0, 6)" :key="item.id" :to="{ name: 'search', query: { categoryId: item.id } }" @click="mobileOpen = false">{{ item.name }}</RouterLink>
    </div>
  </header>

  <main :class="{ 'main-content': !isImmersive }">
    <RouterView />
  </main>

  <footer v-if="!isImmersive" class="site-footer">
    <div><span class="brand-mark brand-mark--small">B</span><strong>BiliCloud</strong></div>
    <p>分享每一份热爱，让创作被更多人看见。</p>
    <span>基于 Vue 3 · 接入 Bilibili Cloud API</span>
  </footer>
</template>
