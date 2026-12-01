// Jellyfish-Studio: native ComfyUI scene editing with server-owned execution history.
import { createPortal } from 'react-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Collapse, Empty, Input, Modal, Select, Space, Spin, Tag } from 'antd'
import { useUiText } from '../../../uiText'
import { StudioComfyService, type ComfyBinding, type ComfyProductionRead, type ComfyRunRead, type ComfyRunSubmit, type ComfyWorkflowRead } from '../../../services/generated'
import { apiErrorMessage } from '../../../services/apiErrorMessage'
import { buildFileDownloadUrl } from '../assets/utils'
import { useWorkspaceDraft, useWorkspaceDraftStatus } from './WorkspaceDrafts'
import { ComfyAssetPicker } from './ComfyAssetPicker'
import { ComfySceneAssets } from './ComfySceneAssets'
import { ComfyChapterQueue } from './ComfyChapterQueue'
import { editorAddress, nativeBridge, type NativeSnapshot } from './comfyBridge'
import './scene-comfy.css'

const statusLabels: Record<string, string> = { queued: '排队中', running: '运行中', succeeded: '运行成功', failed: '失败', cancelled: '已取消' }
type Props = { projectId: string; chapterId: string; sequenceId: string; historical: boolean; actionHost: HTMLDivElement | null }

export function SceneComfyWorkbench({ projectId, chapterId, sequenceId, historical, actionHost }: Props) {
  const uiText = useUiText()
  const scope = { projectId, chapterId, sequenceId }
  const pendingKey = `comfy-submission:${projectId}:${sequenceId}`
  const [config, setConfig] = useState<ComfyWorkflowRead>()
  const configRef = useRef<ComfyWorkflowRead>()
  const [production, setProduction] = useState<ComfyProductionRead>({})
  const productionRef = useRef<ComfyProductionRead>({})
  const acceptProduction = useCallback((value: ComfyProductionRead) => {
    const previous = productionRef.current
    if ((value.version ?? 0) < (previous.version ?? 0) || (value.workflow_revision ?? 0) < (previous.workflow_revision ?? 0)) return
    productionRef.current = value; setProduction(value)
  }, [])
  const [name, setName] = useState(''), [notes, setNotes] = useState('')
  const [editorUrl, setEditorUrl] = useState('http://127.0.0.1:8188')
  const [connectionUrl, setConnectionUrl] = useState(editorUrl)
  const [connectionOpen, setConnectionOpen] = useState(false)
  const [session, setSession] = useState(() => crypto.randomUUID())
  const [ready, setReady] = useState(false), [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false)
  const [error, setError] = useState(''), [bridgeError, setBridgeError] = useState('')
  const [retry, setRetry] = useState(0)
  const [bindings, setBindings] = useState<ComfyBinding[]>([])
  const [runs, setRuns] = useState<ComfyRunRead[]>([])
  const [runError, setRunError] = useState('')
  const [productionError, setProductionError] = useState('')
  const [picker, setPicker] = useState(false), [workflowOpen, setWorkflowOpen] = useState(false)
  const [assetsOpen, setAssetsOpen] = useState(false), [queueOpen, setQueueOpen] = useState(false)
  const [workflows, setWorkflows] = useState<string[]>([]), [workflowPath, setWorkflowPath] = useState<string>()
  const [pending, setPending] = useState<ComfyRunSubmit | undefined>(() => {
    try { const value = JSON.parse(localStorage.getItem(pendingKey) ?? 'null'); return typeof value?.request_id === 'string' && Number.isInteger(value.expected_revision) ? value : undefined } catch { return undefined }
  })
  const frame = useRef<HTMLIFrameElement>(null)
  const bridge = useRef<ReturnType<typeof nativeBridge>>()
  const operation = useRef(false), mounted = useRef(true)
  const runRef = useRef<() => Promise<void>>()
  const drafts = useWorkspaceDraftStatus()
  const refreshProduction = useCallback(async () => {
    try {
      const response = await StudioComfyService.comfySceneProduction({ projectId, chapterId, sequenceId })
      if (mounted.current && response.data) { acceptProduction(response.data); setProductionError('') }
    } catch (cause) { if (mounted.current) setProductionError(apiErrorMessage(cause)) }
  }, [projectId, chapterId, sequenceId, acceptProduction])
  const refreshRuns = useCallback(async () => {
    try { const response = await StudioComfyService.comfySceneRuns({ projectId, chapterId, sequenceId }); if (mounted.current) { setRuns(response.data ?? []); setRunError('') } }
    catch (cause) { if (mounted.current) setRunError(apiErrorMessage(cause)) }
  }, [projectId, chapterId, sequenceId])
  useEffect(() => {
    mounted.current = true
    void refreshRuns()
    void refreshProduction()
    return () => { mounted.current = false }
  }, [refreshRuns, refreshProduction])
  useEffect(() => {
    if (!production.active_task_id && !runs.some(run => run.status === 'queued' || run.status === 'running')) return
    const timer = window.setTimeout(() => { void refreshRuns(); void refreshProduction() }, 3000)
    return () => clearTimeout(timer)
  }, [runs, production.active_task_id, refreshRuns, refreshProduction])
  useEffect(() => {
    let active = true
    setError('')
    void StudioComfyService.comfySceneRead({ projectId, chapterId, sequenceId }).then(response => {
      if (!active) return
      if (!response.data) throw new Error(uiText('工作流配置读取失败'))
      const value = response.data
      configRef.current = value; setConfig(value); setName(value.name ?? ''); setNotes(value.notes ?? ''); setBindings(value.bindings ?? [])
      acceptProduction(value.production ?? {})
      setEditorUrl(value.editor_url ?? 'http://127.0.0.1:8188'); setConnectionUrl(value.editor_url ?? 'http://127.0.0.1:8188'); setDirty(false)
    }).catch(cause => { if (active) setError(apiErrorMessage(cause)) })
    return () => { active = false }
  }, [projectId, chapterId, sequenceId, retry, uiText, acceptProduction])
  const address = (() => { try { return editorAddress(editorUrl, session) } catch { return undefined } })()
  const hasConfig = !!config, editorOrigin = address?.origin
  useEffect(() => {
    if (!hasConfig || !frame.current || !editorOrigin) return
    let active = true, loading = false
    const client = nativeBridge(frame.current, editorOrigin, session, (type, payload) => {
      if (!active) return
      if (type === 'ready' && !loading) {
        loading = true; setReady(true); setBridgeError('')
        void client.request('load', { sceneId: sequenceId, workflow: configRef.current?.workflow ?? null }).then(() => {
          if (active) setLoaded(true)
        }).catch(cause => { if (active) setBridgeError(apiErrorMessage(cause)) })
      } else if (type === 'changed' && !historical) setDirty(true)
      else if (type === 'run-request' && !historical) void runRef.current?.()
      else if (type === 'bridge-error') setBridgeError(String(payload.error ?? uiText('桥接连接异常')))
    })
    bridge.current = client
    const hello = window.setInterval(() => client.notify('hello'), 2000)
    const warn = window.setTimeout(() => { if (active && !loading) setBridgeError(uiText('尚未连接桥接扩展。请确认 ComfyUI 已启动并加载 Jellyfish 扩展，然后重新连接。')) }, 12000)
    client.notify('hello')
    return () => { active = false; clearInterval(hello); clearTimeout(warn); client.close(); bridge.current = undefined; setReady(false); setLoaded(false) }
    // The saved configuration ref is loaded once per native editor session.
  }, [hasConfig, editorOrigin, session, sequenceId, historical, uiText])

  const save = async () => {
    if (operation.current || !bridge.current || !loaded || historical || pending) return false
    operation.current = true; setBusy(true); setError('')
    try {
      const snapshot = await bridge.current.request<NativeSnapshot>('snapshot')
      const validBindings = bindings.filter(binding => snapshot.prompt[binding.node_id]?.inputs[binding.input_name ?? 'image'] === binding.filename)
      const response = await StudioComfyService.comfySceneSave({ ...scope, requestBody: {
        expected_revision: configRef.current?.revision ?? 0, name: name.trim(), notes, editor_url: editorUrl,
        workflow: snapshot.workflow, prompt: snapshot.prompt, bindings: validBindings,
      } })
      if (!response.data) throw new Error(uiText('保存未返回配置，请重新载入后核对'))
      configRef.current = response.data; setConfig(response.data); setBindings(response.data.bindings ?? []); setDirty(false)
      acceptProduction(response.data.production ?? {})
      const nativeState = await bridge.current.request<{ dirty: boolean }>('mark-saved', { fingerprint: snapshot.fingerprint })
      setDirty(nativeState.dirty)
      return true
    } catch (cause) { if (mounted.current) setError(apiErrorMessage(cause)); return false }
    finally { operation.current = false; if (mounted.current) setBusy(false) }
  }
  const run = async () => {
    if (operation.current || historical || !pending && productionRef.current.active_task_id) return
    let submission = pending
    if (!submission) {
      if (dirty || !configRef.current?.revision) { if (!await save()) return }
      submission = { request_id: crypto.randomUUID(), expected_revision: configRef.current!.revision! }
      try { localStorage.setItem(pendingKey, JSON.stringify(submission)) } catch { setError(uiText('无法保存提交凭据，请允许本地存储后重试')); return }
      setPending(submission)
    }
    operation.current = true; setBusy(true); setError('')
    try {
      await StudioComfyService.comfySceneRun({ ...scope, requestBody: submission })
      localStorage.removeItem(pendingKey); setPending(undefined); await refreshRuns(); await refreshProduction()
    } catch (cause) {
      const status = (cause as { status?: number }).status
      if (status && status >= 400 && status < 500) { localStorage.removeItem(pendingKey); setPending(undefined) }
      setError(apiErrorMessage(cause))
    } finally { operation.current = false; if (mounted.current) setBusy(false) }
  }
  runRef.current = run
  const markCompletion = async () => {
    if (operation.current || historical || pending) return
    const completed = !productionRef.current.completed
    if (dirty && !await save()) return
    operation.current = true; setBusy(true); setError('')
    try {
      const response = await StudioComfyService.comfySceneCompletion({ ...scope, requestBody: {
        expected_revision: configRef.current?.revision ?? 0, expected_version: productionRef.current.version ?? 0,
        completed,
      } })
      if (!response.data) throw new Error(uiText('完成标记未返回保存结果，请刷新后核对'))
      acceptProduction(response.data)
    } catch (cause) { setError(apiErrorMessage(cause)); void refreshProduction() }
    finally { operation.current = false; setBusy(false) }
  }
  useWorkspaceDraft({ name: '场次 ComfyUI 工作流', dirty, busy, save,
    saveBlockedReason: pending ? uiText('请先核实上一次提交') : undefined,
    discard: () => {
      setDirty(false); setName(configRef.current?.name ?? ''); setNotes(configRef.current?.notes ?? ''); setBindings(configRef.current?.bindings ?? [])
      if (bridge.current && loaded) {
        setBusy(true)
        void bridge.current.request('load', { sceneId: sequenceId, workflow: configRef.current?.workflow ?? null })
          .catch(cause => setBridgeError(apiErrorMessage(cause))).finally(() => setBusy(false))
      }
    } })
  const reconnect = () => {
    try { editorAddress(connectionUrl, session); setEditorUrl(connectionUrl.replace(/\/$/, '')); setSession(crypto.randomUUID()); setConnectionOpen(false); setBridgeError(''); setDirty(true) }
    catch (cause) { setError(apiErrorMessage(cause)) }
  }
  const chooseWorkflow = async () => {
    if (!bridge.current) return
    setBusy(true); setError('')
    try { const result = await bridge.current.request<{ files: string[] }>('list-workflows'); setWorkflows(result.files); setWorkflowOpen(true) }
    catch (cause) { setError(apiErrorMessage(cause)) }
    finally { setBusy(false) }
  }
  const loadWorkflow = async () => {
    if (!bridge.current || !workflowPath) return
    setBusy(true); setError('')
    try { await bridge.current.request('load-file', { path: workflowPath }); setName(workflowPath.split('/').pop()!.replace(/\.json$/, '')); setBindings([]); setDirty(true); setWorkflowOpen(false) }
    catch (cause) { setError(apiErrorMessage(cause)) }
    finally { setBusy(false) }
  }
  const insertImage = async (fileId: string, label: string) => {
    if (!bridge.current || operation.current) return
    operation.current = true; setBusy(true); setError('')
    try {
      const url = buildFileDownloadUrl(fileId)
      if (!url) throw new Error(uiText('参考图片地址无效'))
      const response = await fetch(url)
      if (!response.ok) throw new Error(uiText('参考图片读取失败'))
      const blob = await response.blob()
      const result = await bridge.current.request<{ nodeId: string; filename: string }>('insert-image', { fileId, label, mime: blob.type, bytes: await blob.arrayBuffer() })
      setBindings(current => [...current, { file_id: fileId, node_id: result.nodeId, input_name: 'image', filename: result.filename, label }]); setDirty(true); setPicker(false)
    } catch (cause) { setError(apiErrorMessage(cause)) }
    finally { operation.current = false; setBusy(false) }
  }
  const actions = <Space wrap>
    <Button disabled={busy || !ready || historical || !!pending} onClick={() => void chooseWorkflow()}>{uiText('选择本机工作流')}</Button>
    <Button disabled={busy || !loaded || historical || !!pending} onClick={() => setPicker(true)}>{uiText('添加资产图片')}</Button>
    <Button disabled={busy || !loaded || historical || !!pending} loading={busy} onClick={() => void save()}>{uiText('保存本场次')}</Button>
    <Button type="primary" disabled={busy || historical || !pending && (!loaded || !!production.active_task_id)} onClick={() => void run()}>{pending ? uiText('核实提交') : production.completed ? uiText('重新生成本场') : uiText('试跑本场')}</Button>
    <Button disabled={busy || historical || !!pending} onClick={() => drafts.transition(() => setQueueOpen(true))}>{uiText('章节执行队列')}</Button>
    <Button disabled={busy} onClick={() => { setConnectionUrl(editorUrl); setConnectionOpen(true) }}>{uiText('连接设置')}</Button>
  </Space>
  return <div className="scene-comfy-workbench">
    {actionHost ? createPortal(actions, actionHost) : actions}
    {!config && !error && <Spin aria-label={uiText('读取工作流配置')} />}
    {error && <Alert type="error" message={error} action={!config && <Button onClick={() => setRetry(value => value + 1)}>{uiText('重试读取')}</Button>} />}
    {bridgeError && <Alert type="warning" message={bridgeError} action={<Button onClick={() => drafts.transition(() => { setSession(crypto.randomUUID()); setBridgeError('') })}>{uiText('重新连接')}</Button>} />}
    {pending && <Alert type="warning" message={uiText('上次提交尚待核实，请使用原凭据核实；不会重复创建任务。')} />}
    {historical && <Alert type="info" message={uiText('历史场次仅可查看保存的工作流与运行记录')} />}
    {productionError && <Alert type="error" message={productionError} action={<Button onClick={() => void refreshProduction()}>{uiText('刷新状态')}</Button>} />}
    <div className="comfy-config-heading"><Input aria-label={uiText('本场工作流名称')} value={name} disabled={historical || busy || !!pending} maxLength={255} onChange={event => { setName(event.target.value); setDirty(true) }} />
      <Tag color={loaded ? 'success' : undefined}>{loaded ? uiText('原生编辑器已连接') : uiText('等待原生编辑器')}</Tag><span role="status">{dirty ? uiText('有未保存修改') : config?.revision ? uiText('已保存') : uiText('尚未保存')}</span></div>
    <div className="comfy-production-bar" aria-label={uiText('本场生成状态')}>
      <Tag color={production.completed ? 'success' : undefined}>{production.completed ? uiText('已完成') : uiText('未完成')}</Tag>
      {production.active_task_status && <Tag color="processing">{uiText(statusLabels[production.active_task_status] ?? production.active_task_status)}</Tag>}
      <Button disabled={busy || historical || !!pending || !config} onClick={() => void markCompletion()}>{production.completed ? uiText('标记未完成') : uiText('标记已完成')}</Button>
      <Button disabled={busy || !!pending || !config} onClick={() => setAssetsOpen(true)}>{uiText('规划本场资产')} ({production.assets?.length ?? 0})</Button>
      <span className="comfy-secondary-text">{production.active_task_id ? uiText('修改标记不会中断已提交的任务') : uiText('已完成的场次会在批量执行时跳过')}</span>
    </div>
    <Collapse size="small" items={[{ key: 'basis', label: uiText('原文与本场制作说明'), children: <div className="comfy-basis"><p>{config?.source_excerpt || uiText('暂无原文摘录')}</p>
      {config?.source_changed && <Alert type="warning" message={uiText('原文依据已变化，保存前请核对工作流')} />}
      <Input.TextArea aria-label={uiText('本场制作说明')} value={notes} disabled={historical || busy || !!pending} rows={3} onChange={event => { setNotes(event.target.value); setDirty(true) }} placeholder={uiText('记录镜头安排和制作意图；实际提示词在原生节点中编辑')} />
      {!!bindings.length && <div>{uiText('已关联图片：')}{bindings.map(binding => <Tag key={binding.node_id}>{binding.label || uiText('参考图片')}</Tag>)}</div>}
    </div> }]} />
    {config && address && <iframe key={session} ref={frame} className="comfy-native-frame" title={uiText('本场次 ComfyUI 原生工作流')} src={address.url} tabIndex={historical ? -1 : undefined} style={historical || busy ? { pointerEvents: 'none' } : undefined} />}
    <section className="comfy-run-history" aria-label={uiText('本场运行记录')}><div className="comfy-run-heading"><h3>{uiText('运行记录与成果')}</h3><Button onClick={() => { void refreshRuns(); void refreshProduction() }}>{uiText('刷新记录')}</Button></div>
      {runError && <Alert type="error" message={runError} />}
      {!runs.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={uiText('尚无运行记录；保存配置后可试跑本场')} /> : runs.map(item => <article key={item.task_id} className="comfy-run-item">
        <div><strong>{item.name}</strong><Tag color={item.status === 'failed' ? 'error' : item.status === 'succeeded' ? 'success' : undefined}>{uiText(statusLabels[item.status] ?? item.status)}</Tag><span>{new Date(item.created_at + (item.created_at.endsWith('Z') ? '' : 'Z')).toLocaleString()}</span><span>{uiText('配置版本')} {item.revision}</span></div>
        {item.stage === 'submission_unknown' && <Alert type="warning" message={uiText('ComfyUI 受理结果不明，请核对原队列；系统不会自动重复发送')} />}
        {item.error && <Alert type="error" message={item.error} />}
        <div className="comfy-artifacts">{item.artifacts?.map(artifact => <div key={artifact.file_id}>{artifact.available ? <>
          {artifact.media_type === 'video' ? <video controls preload="metadata" src={buildFileDownloadUrl(artifact.file_id)} /> : artifact.media_type === 'audio' ? <audio controls src={buildFileDownloadUrl(artifact.file_id)} /> : <img src={buildFileDownloadUrl(artifact.file_id)} alt={artifact.name} />}
          <a href={buildFileDownloadUrl(artifact.file_id)} target="_blank" rel="noreferrer">{artifact.name}</a></> : <span>{uiText('成果文件已不可用')}</span>}</div>)}</div>
      </article>)}
    </section>
    <Modal title={uiText('连接本机 ComfyUI')} open={connectionOpen} onCancel={() => setConnectionOpen(false)} onOk={() => drafts.transition(reconnect)} okText={uiText('连接')} cancelText={uiText('取消')}>
      <label>{uiText('浏览器编辑器地址')}<Input aria-label={uiText('浏览器编辑器地址')} value={connectionUrl} onChange={event => setConnectionUrl(event.target.value)} /></label>
      <p>{uiText('请启动本机 ComfyUI 并加载 Jellyfish 桥接扩展。后台执行地址由服务端 COMFYUI_URL 配置。')}</p>
    </Modal>
    <Modal title={uiText('选择本机工作流')} open={workflowOpen} onCancel={() => setWorkflowOpen(false)} onOk={() => drafts.transition(() => void loadWorkflow())} confirmLoading={busy} okButtonProps={{ disabled: !workflowPath }} okText={uiText('作为本场副本打开')} cancelText={uiText('取消')}>
      <Select className="comfy-workflow-select" showSearch optionFilterProp="label" aria-label={uiText('本机已保存工作流')} value={workflowPath} onChange={setWorkflowPath} options={workflows.map(path => ({ value: path, label: path }))} />
      {!workflows.length && <Empty description={uiText('本机暂无已保存工作流，也可直接在原生编辑器中打开或创建')} />}
    </Modal>
    {picker && <ComfyAssetPicker projectId={projectId} sceneAssets={production.assets ?? []} busy={busy}
      onPlan={() => { setPicker(false); setAssetsOpen(true) }} onClose={() => setPicker(false)} onSelect={insertImage} />}
    {assetsOpen && <ComfySceneAssets {...{ projectId, chapterId, sequenceId, production, historical }} onSaved={acceptProduction} onClose={() => setAssetsOpen(false)} />}
    {queueOpen && <ComfyChapterQueue {...{ projectId, chapterId }} onClose={() => setQueueOpen(false)} onChanged={() => { void refreshRuns(); void refreshProduction() }} />}
  </div>
}
