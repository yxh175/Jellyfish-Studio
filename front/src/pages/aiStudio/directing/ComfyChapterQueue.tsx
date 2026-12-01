// Jellyfish-Studio: saved scene plans become durable tasks, with a replayable batch receipt.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Drawer, Empty, Space, Table, Tag } from 'antd'
import { StudioComfyService, type ComfyBatchRead, type ComfyBatchSubmit, type ComfyQueueItem } from '../../../services/generated'
import { apiErrorMessage } from '../../../services/apiErrorMessage'
import { useUiText } from '../../../uiText'
import { useWorkspaceDraft } from './WorkspaceDrafts'
import { canQueueScene, makeBatch, readBatchReceipt, queueIdentity } from './comfyQueue'

const taskLabels: Record<string, string> = { queued: '排队中', running: '运行中', succeeded: '运行成功', failed: '运行失败', cancelled: '已取消' }
const decisionLabels = { queued: '已加入队列', completed: '已完成，跳过', active: '已有任务，不重复提交', not_ready: '配置未就绪', changed: '配置已变化，请刷新' }

export function ComfyChapterQueue({ projectId, chapterId, onClose, onChanged }: {
  projectId: string; chapterId: string; onClose: () => void; onChanged: () => void;
}) {
  const uiText = useUiText()
  const receiptKey = `comfy-batch:${projectId}:${chapterId}`
  const [items, setItems] = useState<ComfyQueueItem[]>([]), [selected, setSelected] = useState<string[]>([])
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [result, setResult] = useState<ComfyBatchRead>()
  const [pending, setPending] = useState<ComfyBatchSubmit | undefined>(() => { try { return readBatchReceipt(localStorage.getItem(receiptKey)) } catch { return undefined } })
  const mounted = useRef(true), initialized = useRef(false), submitting = useRef(false)
  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const response = await StudioComfyService.comfyChapterQueue({ projectId, chapterId })
      if (!mounted.current) return
      const rows = response.data ?? []
      setItems(rows); setError('')
      if (!initialized.current) { setSelected(rows.filter(canQueueScene).slice(0, 200).map(queueIdentity)); initialized.current = true }
      else setSelected(previous => previous.filter(id => rows.some(row => queueIdentity(row) === id && canQueueScene(row))))
    } catch (cause) { if (mounted.current) setError(apiErrorMessage(cause)) }
    finally { if (mounted.current) setLoading(false) }
  }, [projectId, chapterId])
  useEffect(() => { mounted.current = true; void refresh(); return () => { mounted.current = false } }, [refresh])
  useEffect(() => {
    if (!items.some(item => item.active_task_id)) return
    const timer = window.setTimeout(() => void refresh(), 3000)
    return () => clearTimeout(timer)
  }, [items, refresh])
  useWorkspaceDraft({ name: '章节 ComfyUI 执行队列', dirty: false, busy, discard: () => undefined })
  const submit = async () => {
    if (submitting.current) return
    submitting.current = true; setBusy(true); setError('')
    try {
      const body = pending ?? makeBatch(items, selected, crypto.randomUUID())
      if (!body.items.length || body.items.length > 200) throw new Error(uiText('请选择 1 至 200 个制作单元'))
      localStorage.setItem(receiptKey, JSON.stringify(body)); setPending(body)
      const response = await StudioComfyService.comfyChapterBatch({ projectId, chapterId, requestBody: body })
      if (!response.data) throw new Error(uiText('批次响应不完整，请使用原凭据核实提交'))
      localStorage.removeItem(receiptKey); setPending(undefined); setResult(response.data); setSelected([])
      onChanged(); await refresh()
    } catch (cause) {
      const status = (cause as { status?: number }).status
      if (status && status >= 400 && status < 500) { localStorage.removeItem(receiptKey); setPending(undefined) }
      setError(apiErrorMessage(cause))
    } finally { submitting.current = false; if (mounted.current) setBusy(false) }
  }
  const decisions = new Map(result?.items.map(item => [queueIdentity(item), item]))
  return <Drawer title={uiText('章节执行队列')} open width={880} onClose={onClose} maskClosable={!busy} closable={!busy} keyboard={!busy}
    footer={<div className="comfy-queue-footer"><span>{uiText('已选择 {{count}} 个制作单元', { count: selected.length })}</span><Space wrap>
      <Button disabled={busy || !!pending} onClick={() => setSelected(items.filter(canQueueScene).slice(0, 200).map(queueIdentity))}>{uiText('选择未完成镜头')}</Button>
      <Button type="primary" disabled={busy || !pending && (!selected.length || loading)} loading={busy} onClick={() => void submit()}>{pending ? uiText('核实上次批次') : uiText('执行所选未完成项')}</Button>
    </Space></div>}>
    <p>{uiText('仅执行已保存的配置，按场次和镜头顺序串行运行；已完成自动跳过，失败不会无限重试。')}</p>
    <div className="comfy-run-heading"><span className="comfy-secondary-text">{uiText('每个制作单元对应一次完整工作流执行')}</span><Button disabled={busy} onClick={() => { setResult(undefined); void refresh() }}>{uiText('刷新状态')}</Button></div>
    {pending && <Alert type="warning" message={uiText('上次批次受理结果待核实，将使用原凭据重查，避免重复执行。')} />}
    {error && <Alert type="error" message={error} />}
    {result && <Alert type={result.items.some(item => item.decision === 'queued') ? 'success' : 'warning'} message={uiText('已新增 {{queued}} 个任务，跳过或暂未执行 {{skipped}} 个制作单元', {
      queued: result.items.filter(item => item.decision === 'queued').length,
      skipped: result.items.filter(item => item.decision !== 'queued').length,
    })} />}
    <Table className="comfy-queue-table" rowKey={queueIdentity} size="small" loading={loading} dataSource={items} pagination={false} scroll={{ x: 620 }}
      locale={{ emptyText: <Empty description={uiText('本章暂无当前场次')} /> }}
      rowSelection={{ selectedRowKeys: selected, onChange: keys => setSelected(keys.map(String)), getCheckboxProps: row => ({
        disabled: busy || !!pending || !canQueueScene(row), 'aria-label': uiText('选择场次 {{name}}', { name: row.title }),
      }) }} columns={[
        { title: uiText('场次'), key: 'scene', width: 210, render: (_, row) => <span>{row.position + 1}. {row.title}{row.shot_id && <><br /><strong>{(row.shot_position ?? 0) + 1}. {row.shot_name}</strong></>}</span> },
        { title: uiText('生成标记'), key: 'completion', width: 100, render: (_, row) => <Tag color={row.completed ? 'success' : undefined}>{row.completed ? uiText('已完成') : uiText('未完成')}</Tag> },
        { title: uiText('执行状态'), key: 'status', width: 140, render: (_, row) => row.task_stage === 'submission_unknown' ? uiText('等待核实') : row.task_status ? uiText(taskLabels[row.task_status] ?? row.task_status) : uiText('尚未运行') },
        { title: uiText('检查与提交结果'), key: 'detail', render: (_, row) => {
          const decision = decisions.get(queueIdentity(row))
          if (decision && decision.decision !== 'queued') return decision.detail || uiText(decisionLabels[decision.decision])
          if (row.readiness === 'unconfigured') return uiText('尚未保存可执行工作流')
          if (row.readiness === 'sync_required') return uiText('镜头已变化，待同步确认')
          if (row.readiness === 'missing_canvas') return uiText('制作画布已不可用')
          if (row.readiness === 'missing_image') return uiText('参考图片已不可用')
          return row.completed ? uiText('已完成，跳过') : row.error || (row.active_task_id ? uiText('已有任务，不重复提交') : uiText('已保存，可提交'))
        } },
      ]} />
  </Drawer>
}
