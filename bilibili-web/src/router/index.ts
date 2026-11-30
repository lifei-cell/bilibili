import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    { path: '/search', name: 'search', component: () => import('@/views/SearchView.vue') },
    { path: '/video/:id', name: 'video', component: () => import('@/views/VideoView.vue') },
    { path: '/auth', name: 'auth', component: () => import('@/views/AuthView.vue') },
    { path: '/following', name: 'following', component: () => import('@/views/FollowingFeedView.vue'), meta: { auth: true } },
    { path: '/notifications', name: 'notifications', component: () => import('@/views/NotificationsView.vue'), meta: { auth: true } },
    { path: '/history', name: 'history', component: () => import('@/views/WatchHistoryView.vue'), meta: { auth: true } },
    { path: '/watch-later', name: 'watch-later', component: () => import('@/views/WatchLaterView.vue'), meta: { auth: true } },
    { path: '/collections', name: 'collections', component: () => import('@/views/CollectionsView.vue'), meta: { auth: true } },
    { path: '/upload', name: 'upload', component: () => import('@/views/UploadView.vue'), meta: { auth: true } },
    { path: '/creator/analytics', name: 'creator-analytics', component: () => import('@/views/CreatorAnalyticsView.vue'), meta: { auth: true } },
    { path: '/creator/submissions', name: 'creator-submissions', component: () => import('@/views/CreatorSubmissionsView.vue'), meta: { auth: true } },
    { path: '/admin', name: 'admin', component: () => import('@/views/AdminView.vue'), meta: { auth: true, admin: true } },
    { path: '/space/:id?', name: 'profile', component: () => import('@/views/ProfileView.vue') },
    { path: '/:pathMatch(.*)*', component: () => import('@/views/NotFoundView.vue') },
  ],
})

router.beforeEach(async (to) => {
  if (!to.meta.auth) return
  const auth = useAuthStore()
  await auth.hydrate()
  if (!auth.isLoggedIn) {
    return { name: 'auth', query: { redirect: to.fullPath } }
  }
  if (to.meta.admin && auth.user?.role !== 'admin') return { name: 'home' }
})

export default router
