export interface ApiResult<T> {
  success: boolean
  errorMsg: string | null
  data: T
  total: number | null
}

export interface UserInfo {
  id: number
  username: string
  nickname: string
  avatar: string
  role: string
}

export interface CurrentUser extends UserInfo {
  phone: string
  gender: number
  birthday: string
  signature: string
}

export interface UserProfile {
  id: number
  username: string
  nickname: string
  avatar: string
  signature: string
  videoCount: number
  followerCount: number
  followingCount: number
  isFollowing: boolean
}

export interface LoginResult { token: string; expiresIn: number; user: UserInfo }

export interface VideoCategory {
  id: number
  parentId: number
  name: string
  sort: number
}

export interface VideoListItem {
  id: number
  title: string
  coverUrl: string
  duration: number
  authorName: string
  viewCount: number
  danmuCount: number
  createTime: string
}

export interface FollowingFeedCursor {
  publishedAt: string
  videoId: number
}

export interface FollowingFeed {
  items: (Omit<VideoListItem, 'createTime'> & { publishedAt: string })[]
  nextCursor: FollowingFeedCursor | null
}

export type NotificationType = 'reply' | 'review'

export interface NotificationCursor {
  createdAt: string
  id: number
}

export interface NotificationItem {
  id: number
  videoId: number
  videoTitle: string
  actorName?: string | null
  body?: string | null
  reviewStatus?: 1 | 2 | null
  createdAt: string
  read: boolean
}

export interface NotificationPage {
  items: NotificationItem[]
  nextCursor: NotificationCursor | null
}

export interface VideoAuthor { id: number; nickname: string; avatar: string }
export interface VideoStats {
  viewCount: number
  likeCount: number
  collectCount: number
  danmuCount: number
  commentCount: number
}

export interface VideoDetail {
  id: number
  title: string
  description: string
  coverUrl: string
  duration: number
  categoryId: number
  tags: string[]
  author: VideoAuthor
  stats: VideoStats
}

export interface VideoPlay {
  videoId: number
  defaultQuality: string
  qualities: { quality: string; url: string }[]
  playToken: string
}

export interface SearchVideo {
  id: number
  title: string
  description: string
  tags: string[]
  categoryId: number
  userId: number
  viewCount: number
  likeCount: number
  createTime: string
}

export interface CommentReply {
  id: number
  userId: number
  nickname: string
  avatar: string
  replyToId: number
  replyToNickname: string
  content: string
  likeCount: number
  createTime: string
}

export interface CommentItem {
  id: number
  userId: number
  nickname: string
  avatar: string
  content: string
  likeCount: number
  createTime: string
  replies: CommentReply[]
}

export interface DanmuItem {
  id: number
  userId: number
  content: string
  color: string
  position: number
  fontSize: number
  videoTime: number // seconds
  sendTime: string
}

export interface CollectionFolder {
  id: number
  name: string
  isPublic: boolean
  description: string | null
  coverUrl: string | null
  videoCount: number
}

export interface CollectionItem {
  id: number
  videoId: number
  folderId: number
  title: string
  coverUrl: string | null
  authorName: string
  duration: number
}

export interface UploadCheck {
  instant: boolean
  videoId: number | null
  sourceUrl: string | null
  uploadId: string
  uploadedChunks: number[]
}

export interface UploadMerge {
  sourceUrl: string
  fileMd5: string
  transcodeTaskId: string
  transcodeStatus: 'waiting' | 'processing' | 'completed' | 'failed'
}

export interface UploadTranscodeTask {
  taskId: string
  status: 'waiting' | 'processing' | 'completed' | 'failed'
  retryCount: number
  errorMessage: string | null
  outputUrl: string | null
  coverUrl: string | null
  nextRetryTime: string | null
}

export interface DirectUploadInit {
  uploadId: string
  uploadUrl: string
  expiresIn: number
  contentType: string
}

export interface GovernancePage<T> { records: T[]; total: number }
export interface AdminVideo {
  id: number; userId: number; authorName: string; title: string; coverUrl: string; playUrl: string
  status: number; auditRemark: string; riskLevel: 'LOW' | 'MEDIUM' | 'HIGH'; createTime: string
}

export type SubmissionStatus = 0 | 1 | 2 | 3

export interface CreatorSubmission {
  id: number
  title: string
  description: string | null
  coverUrl: string | null
  tags: string[]
  status: SubmissionStatus
  auditRemark: string | null
  updateTime: string
}

export type VideoResubmission = { title: string; description: string; tags: string[] }
export interface ContentReport {
  id: number; reporterId: number; reporterName: string; targetType: string; targetId: number
  reasonCode: string; description: string; evidenceUrl: string; status: number; createTime: string
}

export interface CreatorMetricTotal {
  viewCount: number
  likeCount: number
  collectCount: number
  commentCount: number
  danmuCount: number
}

export interface CreatorDailyTrend extends CreatorMetricTotal { date: string }

export interface CreatorTopVideo extends CreatorMetricTotal {
  videoId: number
  title: string
  coverUrl: string
}

export interface CreatorAnalytics {
  startDate: string
  endDate: string
  totals: CreatorMetricTotal
  trend: CreatorDailyTrend[]
  topVideos: CreatorTopVideo[]
  lastAggregatedAt: string | null
}
