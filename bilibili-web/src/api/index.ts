import { apiRequest } from './http'
import type {
  CollectionFolder, CollectionItem, CommentItem, CurrentUser, DanmuItem, FollowingFeed, FollowingFeedCursor, LoginResult, SearchVideo,
  AdminVideo, ContentReport, DirectUploadInit, GovernancePage, UploadCheck, UploadMerge, UploadTranscodeTask,
  CreatorAnalytics, UserProfile, VideoCategory, VideoDetail, VideoListItem, VideoPlay,
  CreatorSubmission, NotificationCursor, NotificationPage, NotificationType, SubmissionStatus, VideoResubmission,
} from '@/types/api'

export const userApi = {
  sendCode: (phone: string) => apiRequest<void>({ method: 'POST', url: '/user/sendCode', data: { phone } }),
  login: (data: { username?: string; phone?: string; password?: string; code?: string; terminal: string }) =>
    apiRequest<LoginResult>({ method: 'POST', url: '/user/login', data }),
  register: (data: { phone: string; code: string; username: string; password: string; terminal: string }) =>
    apiRequest<LoginResult>({ method: 'POST', url: '/user/register', data }),
  refresh: () => apiRequest<LoginResult>({ method: 'POST', url: '/user/refresh' }),
  logout: () => apiRequest<void>({ method: 'POST', url: '/user/logout' }),
  me: () => apiRequest<CurrentUser>({ method: 'GET', url: '/user/me' }),
  profile: (userId: number) => apiRequest<UserProfile>({ method: 'GET', url: `/user/profile/${userId}` }),
  notifications: (type: NotificationType, cursor?: NotificationCursor, signal?: AbortSignal) =>
    apiRequest<NotificationPage>({
      method: 'GET', url: '/user/notifications',
      params: { type, beforeTime: cursor?.createdAt, beforeId: cursor?.id }, signal,
    }),
  unreadNotificationCount: (signal: AbortSignal) =>
    apiRequest<number>({ method: 'GET', url: '/user/notifications/unread-count', signal }),
  markNotificationRead: (type: NotificationType, id: number, signal: AbortSignal) =>
    apiRequest<void>({ method: 'PUT', url: `/user/notifications/${type}/${id}/read`, signal }),
  markAllNotificationsRead: (userId: number, signal: AbortSignal) =>
    apiRequest<void>({
      method: 'PUT', url: '/user/notifications/read-all',
      headers: { 'X-Notification-Account': String(userId) }, signal,
    }),
  updateProfile: (data: Partial<Pick<CurrentUser, 'nickname' | 'avatar' | 'gender' | 'birthday' | 'signature'>>) =>
    apiRequest<void>({ method: 'PUT', url: '/user/profile', data }),
}

export const videoApi = {
  list: (params: { page?: number; size?: number; categoryId?: number; sort?: string }, signal?: AbortSignal) =>
    apiRequest<VideoListItem[]>({ method: 'GET', url: '/video/list', params, signal }),
  userList: (userId: number, params: { page?: number; size?: number; sort?: string }) =>
    apiRequest<VideoListItem[]>({ method: 'GET', url: `/video/user/${userId}`, params }),
  following: (size: number, cursor?: FollowingFeedCursor, signal?: AbortSignal) =>
    apiRequest<FollowingFeed>({
      method: 'GET', url: '/video/following',
      params: { size, beforeTime: cursor?.publishedAt, beforeId: cursor?.videoId }, signal,
    }),
  detail: (videoId: number) => apiRequest<VideoDetail>({ method: 'GET', url: `/video/${videoId}` }),
  play: (videoId: number) => apiRequest<VideoPlay>({ method: 'GET', url: `/video/${videoId}/play` }),
  publish: (data: Record<string, unknown>) => apiRequest<{ videoId: number; status: number }>({ method: 'POST', url: '/video/publish', data }),
}

export const categoryApi = {
  list: () => apiRequest<VideoCategory[]>({ method: 'GET', url: '/category/list' }),
}

export const searchApi = {
  search: (params: { keyword: string; categoryId?: number; sort?: string; page?: number; size?: number }, signal?: AbortSignal) =>
    apiRequest<SearchVideo[]>({ method: 'GET', url: '/search', params, signal }),
  hot: (size = 10) => apiRequest<string[]>({ method: 'GET', url: '/search/hot', params: { size } }),
  suggest: (keyword: string, size = 8, signal?: AbortSignal) =>
    apiRequest<string[]>({ method: 'GET', url: '/search/suggest', params: { keyword, size }, signal }),
}

export const socialApi = {
  likeStatus: (targetId: number, targetType = 1) => apiRequest<{ liked: boolean }>({ method: 'GET', url: '/like/status', params: { targetId, targetType } }),
  like: (targetId: number, liked: boolean, targetType = 1) => apiRequest<{ liked: boolean }>({ method: liked ? 'DELETE' : 'POST', url: '/like', data: { targetId, targetType } }),
  followStatus: (userId: number) => apiRequest<{ isFollowing: boolean }>({ method: 'GET', url: `/follow/status/${userId}` }),
  follow: (userId: number, following: boolean) => apiRequest<{ following: boolean }>({ method: following ? 'DELETE' : 'POST', url: `/follow/${userId}` }),
  comments: (videoId: number, params = { page: 1, size: 20, sort: 'hot' }) => apiRequest<CommentItem[]>({ method: 'GET', url: `/comment/list/${videoId}`, params }),
  commentThread: (videoId: number, commentId: number) =>
    apiRequest<CommentItem>({ method: 'GET', url: `/comment/thread/${videoId}/${commentId}` }),
  comment: (data: { videoId: number; content: string; parentId?: number; replyToId?: number }) => apiRequest<{ commentId: number }>({ method: 'POST', url: '/comment', data }),
  collect: (videoId: number, collected: boolean, folderId = 0) => apiRequest<{ collected: boolean }>({ method: collected ? 'DELETE' : 'POST', url: '/collection', data: { videoId, folderId } }),
  collections: (params: { folderId?: number; page: number; size: number }) =>
    apiRequest<CollectionItem[]>({ method: 'GET', url: '/collection/list', params }),
  folders: () => apiRequest<CollectionFolder[]>({ method: 'GET', url: '/collection/folders' }),
}

export const danmuApi = {
  list: (videoId: number) => apiRequest<DanmuItem[]>({ method: 'GET', url: `/danmu/list/${videoId}`, params: { page: 1, size: 500 } }),
  send: (data: { videoId: number; content: string; color: string; position: number; fontSize: number; videoTime: number; requestId: string }) =>
    apiRequest<{ danmuId: number }>({ method: 'POST', url: '/danmu/send', data }),
  websocketTicket: (videoId: number) =>
    apiRequest<{ ticket: string; expiresIn: number }>({ method: 'POST', url: `/danmu/ws-ticket/${videoId}` }),
}

export const uploadApi = {
  check: (data: { fileMd5: string; fileName: string; fileSize: number; totalChunks: number }) => apiRequest<UploadCheck>({ method: 'POST', url: '/upload/check', data }),
  chunk: (data: FormData) => apiRequest<{ chunkIndex: number; uploaded: boolean }>({ method: 'POST', url: '/upload/chunk', data }),
  merge: (data: { uploadId: string; fileMd5: string; fileName: string; totalChunks: number }) => apiRequest<UploadMerge>({ method: 'POST', url: '/upload/merge', data }),
  transcodeStatus: (taskId: string, signal?: AbortSignal) =>
    apiRequest<UploadTranscodeTask>({ method: 'GET', url: `/upload/transcode/${encodeURIComponent(taskId)}`, signal }),
  directInit: (data: { fileName: string; contentType: string; fileSize: number; fileMd5: string }) =>
    apiRequest<DirectUploadInit>({ method: 'POST', url: '/upload/direct/init', data }),
  directComplete: (uploadId: string) => apiRequest<UploadMerge>({ method: 'POST', url: '/upload/direct/complete', data: { uploadId } }),
}

export const governanceApi = {
  report: (data: { targetType: string; targetId: number; reasonCode: string; description?: string }) =>
    apiRequest<{ reportId: number }>({ method: 'POST', url: '/report', data }),
  videos: (params: { status?: number; page?: number; size?: number }) =>
    apiRequest<GovernancePage<AdminVideo>>({ method: 'GET', url: '/admin/content/videos', params }),
  auditVideo: (videoId: number, action: string, remark?: string) =>
    apiRequest<void>({ method: 'POST', url: `/admin/content/videos/${videoId}/audit`, data: { action, remark } }),
  reports: (params: { status?: number; page?: number; size?: number }) =>
    apiRequest<GovernancePage<ContentReport>>({ method: 'GET', url: '/admin/content/reports', params }),
  resolveReport: (reportId: number, action: 'UPHOLD' | 'DISMISS', remark?: string) =>
    apiRequest<void>({ method: 'POST', url: `/admin/content/reports/${reportId}/resolve`, data: { action, remark } }),
}

export const creatorApi = {
  submissions: (params: { status?: SubmissionStatus; page: number; size: number }) =>
    apiRequest<GovernancePage<CreatorSubmission>>({ method: 'GET', url: '/creator/submissions', params }),
  submission: (videoId: number) =>
    apiRequest<CreatorSubmission>({ method: 'GET', url: `/creator/submissions/${videoId}` }),
  resubmit: (videoId: number, data: VideoResubmission) =>
    apiRequest<{ videoId: number; status: SubmissionStatus }>({ method: 'POST', url: `/creator/submissions/${videoId}/resubmit`, data }),
  analytics: (params: { startDate: string; endDate: string; limit?: number }) =>
    apiRequest<CreatorAnalytics>({ method: 'GET', url: '/creator/analytics', params }),
  rebuildAnalytics: (params: { startDate: string; endDate: string; limit?: number }) =>
    apiRequest<CreatorAnalytics>({ method: 'POST', url: '/creator/analytics/rebuild', params }),
}
