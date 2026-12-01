// Jellyfish-Studio: keep queue selection and retry receipts deterministic.
import type { ComfyBatchSubmit, ComfyQueueItem } from '../../../services/generated'

export function queueIdentity(row: { sequence_id: string; shot_id?: string | null }) {
  return row.shot_id ? `${row.sequence_id}:${row.shot_id}` : row.sequence_id
}

export function canQueueScene(row: ComfyQueueItem) {
  return !row.completed && row.readiness === 'ready' && !row.active_task_id
}

export function readBatchReceipt(value: string | null): ComfyBatchSubmit | undefined {
  try {
    const body = JSON.parse(value ?? 'null')
    if (typeof body?.request_id !== 'string' || !body.request_id || !Array.isArray(body.items) || !body.items.length) return
    if (body.items.some((item: Record<string, unknown>) => !item || typeof item.sequence_id !== 'string'
      || !Number.isInteger(item.expected_revision) || Number(item.expected_revision) < 0
      || !Number.isInteger(item.expected_production_version) || Number(item.expected_production_version) < 0)) return
    return body
  } catch { return undefined }
}

export function makeBatch(items: ComfyQueueItem[], identities: string[], requestId: string): ComfyBatchSubmit {
  const selected = new Set(identities)
  return { request_id: requestId, items: items.filter(item => selected.has(queueIdentity(item))).map(item => ({
    sequence_id: item.sequence_id, ...(item.shot_id ? { shot_id: item.shot_id, source_token: item.source_token } : {}), expected_revision: item.revision, expected_production_version: item.production_version,
  })) }
}
