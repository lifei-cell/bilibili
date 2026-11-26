import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readUploadDraft, uploadDraftKey, writeUploadDraft } from './uploadDraft'
import type { UploadDraft } from './uploadDraft'

const draft: UploadDraft = {
  form: { title: '投稿草稿', description: '简介', coverUrl: '', categoryId: 8, tags: '测试' },
  media: {
    name: 'demo.webm', size: 500, duration: 2, resolution: '480P',
    fileMd5: 'a'.repeat(32), sourceUrl: 'source/demo.webm', transcodeTaskId: 'task-1',
  },
}

describe('submission draft storage', () => {
  beforeEach(() => localStorage.clear())

  it('restores an uploaded draft only for the matching account and clears it on request', () => {
    expect(writeUploadDraft(11, null, draft).status).toBe('saved')
    const restored = readUploadDraft(11)
    expect(restored.draft).toEqual(draft)
    expect(readUploadDraft(12)).toEqual({ raw: null })
    expect(writeUploadDraft(11, restored.raw)).toEqual({ status: 'saved', raw: null })
    expect(readUploadDraft(11)).toEqual({ raw: null })
  })

  it('preserves form fields when media data is corrupt and tolerates malformed storage', () => {
    localStorage.setItem(uploadDraftKey(11), 'broken')
    expect(readUploadDraft(11)).toEqual({ raw: 'broken' })
    localStorage.setItem(uploadDraftKey(11), 'null')
    expect(readUploadDraft(11).draft).toBeUndefined()
    localStorage.setItem(uploadDraftKey(11), JSON.stringify({ ...draft, form: {} }))
    expect(readUploadDraft(11).draft).toBeUndefined()
    localStorage.setItem(uploadDraftKey(11), JSON.stringify({ ...draft, media: { ...draft.media, fileMd5: 'invalid' } }))
    expect(readUploadDraft(11).draft).toEqual({ form: draft.form, media: undefined })
  })

  it('keeps a newer tab’s draft when an older page tries to update or clear it', () => {
    writeUploadDraft(11, null, draft)
    const older = readUploadDraft(11)
    const newer = { ...draft, form: { ...draft.form, title: '新标题' } }
    writeUploadDraft(11, older.raw, newer)
    expect(writeUploadDraft(11, older.raw, draft)).toEqual({ status: 'changed' })
    expect(writeUploadDraft(11, older.raw)).toEqual({ status: 'changed' })
    expect(readUploadDraft(11).draft).toEqual(newer)
  })

  it('returns unavailable when the browser refuses to write', () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Storage unavailable')
    })
    try {
      expect(writeUploadDraft(11, null, draft)).toEqual({ status: 'unavailable' })
    } finally {
      storage.mockRestore()
    }
  })
})
