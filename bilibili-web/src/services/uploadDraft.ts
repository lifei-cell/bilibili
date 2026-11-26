export interface SubmissionForm {
  title: string
  description: string
  coverUrl: string
  categoryId: number
  tags: string
}

export interface DraftMedia {
  name: string
  size: number
  duration: number
  resolution: string
  fileMd5: string
  sourceUrl: string
  transcodeTaskId?: string
}

export interface UploadDraft {
  form: SubmissionForm
  media?: DraftMedia
}

export function uploadDraftKey(userId: number) {
  return `bilicloud:upload-draft:v1:${userId}`
}

function validForm(value: unknown): value is SubmissionForm {
  if (!value || typeof value !== 'object') return false
  const form = value as Partial<SubmissionForm>
  return typeof form.title === 'string' && typeof form.description === 'string' && typeof form.coverUrl === 'string'
    && typeof form.tags === 'string' && Number.isInteger(form.categoryId)
}

function validMedia(value: unknown): value is DraftMedia {
  if (!value || typeof value !== 'object') return false
  const media = value as Partial<DraftMedia>
  return typeof media.name === 'string' && typeof media.size === 'number' && media.size > 0
    && typeof media.duration === 'number' && Number.isFinite(media.duration) && media.duration >= 0
    && typeof media.resolution === 'string' && typeof media.fileMd5 === 'string' && /^[a-f0-9]{32}$/i.test(media.fileMd5)
    && typeof media.sourceUrl === 'string' && Boolean(media.sourceUrl)
    && (media.transcodeTaskId === undefined || (typeof media.transcodeTaskId === 'string' && Boolean(media.transcodeTaskId)))
}

export function readUploadDraft(userId: number): { raw: string | null; draft?: UploadDraft } {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(uploadDraftKey(userId))
    if (!raw) return { raw }
    const data: unknown = JSON.parse(raw)
    if (!data || typeof data !== 'object') return { raw }
    const candidate = data as Partial<UploadDraft>
    if (!validForm(candidate.form)) return { raw }
    return { raw, draft: { form: candidate.form, media: validMedia(candidate.media) ? candidate.media : undefined } }
  } catch {
    return { raw }
  }
}

type DraftWrite = { status: 'saved'; raw: string | null } | { status: 'changed' | 'unavailable' }

export function writeUploadDraft(userId: number, expected: string | null, draft?: UploadDraft): DraftWrite {
  const key = uploadDraftKey(userId)
  try {
    if (localStorage.getItem(key) !== expected) return { status: 'changed' }
    const raw = draft ? JSON.stringify(draft) : null
    if (raw === null) localStorage.removeItem(key)
    else if (raw !== expected) localStorage.setItem(key, raw)
    return { status: 'saved', raw }
  } catch {
    return { status: 'unavailable' }
  }
}
