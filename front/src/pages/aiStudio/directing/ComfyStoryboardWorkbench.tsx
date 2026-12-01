import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Empty, Input, InputNumber, Modal, Select, Space, Spin, Table, Tag } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, PlusOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { StudioComfyService as Comfy, StudioDirectingService, type ComfyPlanRead, type ComfyShotCreate, type SceneCanvasCreate } from '../../../services/generated'
import { apiErrorMessage } from '../../../services/apiErrorMessage'
import { useUiText } from '../../../uiText'
import { sceneCanvasLocation } from './chapterNavigation'
import { useWorkspaceDraft, useWorkspaceDraftStatus } from './WorkspaceDrafts'
import { SceneComfyWorkbench, type SceneComfyProps } from './SceneComfyWorkbench'

type Pending = { kind: 'canvas'; body: SceneCanvasCreate } | { kind: 'shot'; canvasId: string; body: ComfyShotCreate }
function pendingCommand(key: string): Pending | undefined {
  try { const value = JSON.parse(localStorage.getItem(key) ?? 'null'); return value?.body?.request_id && ['canvas', 'shot'].includes(value.kind) ? value : undefined } catch { return undefined }
}

export function ComfyStoryboardWorkbench(props: SceneComfyProps) {
  const { projectId, chapterId, sequenceId, historical } = props
  const scope = { projectId, chapterId, sequenceId }
  const commandKey = `comfy-plan-command:${projectId}:${sequenceId}`
  const [pending, setPending] = useState<Pending | undefined>(() => pendingCommand(commandKey))
  const uiText = useUiText(), navigate = useNavigate(), drafts = useWorkspaceDraftStatus()
  const [plan, setPlan] = useState<ComfyPlanRead>(), [selected, setSelected] = useState<string>()
  const [choice, setChoice] = useState<string>(), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [planConflict, setPlanConflict] = useState(false)
  const [adding, setAdding] = useState(false), [name, setName] = useState(''), [description, setDescription] = useState(''), [duration, setDuration] = useState<number | null>(null)
  const mounted = useRef(true), operation = useRef(false)
  const planRef = useRef<ComfyPlanRead>(), selectedRef = useRef<string>(), draftsRef = useRef(drafts)
  selectedRef.current = selected; draftsRef.current = drafts
  const accept = useCallback((value: ComfyPlanRead, explicit = false) => {
    const previous = planRef.current, currentShot = selectedRef.current
    const identityChanged = previous && (previous.canvas_id !== value.canvas_id || currentShot && !value.shots?.some(item => item.id === currentShot))
    if (!explicit && identityChanged && draftsRef.current.names.length) { setPlanConflict(true); return }
    planRef.current = value; setPlanConflict(false)
    setPlan(value); setChoice(value.canvas_id ?? '')
    setSelected(previous => value.shots?.some(item => item.id === previous) ? previous : value.shots?.[0]?.id)
  }, [])
  const refresh = useCallback(async () => {
    try {
      const response = await Comfy.comfyPlanRead({ projectId, chapterId, sequenceId })
      if (mounted.current && response.data) { accept(response.data); setError('') }
    } catch (cause) { if (mounted.current) setError(apiErrorMessage(cause)) }
  }, [projectId, chapterId, sequenceId, accept])
  useEffect(() => { mounted.current = true; void refresh(); return () => { mounted.current = false } }, [refresh])
  useEffect(() => {
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])
  useEffect(() => {
    if (planConflict || !plan?.shots?.some(item => item.production.active_task_id)) return
    const timer = window.setTimeout(() => void refresh(), 3000)
    return () => clearTimeout(timer)
  }, [plan, refresh, planConflict])
  useWorkspaceDraft({ name: '分镜制作计划', dirty: adding && !!(name || description || duration), busy, discard: () => setAdding(false) })
  const mutate = async (action: () => Promise<{ data?: ComfyPlanRead | null }>) => {
    if (operation.current) return
    operation.current = true; setBusy(true); setError('')
    try { const result = await action(); if (!result.data) throw new Error(uiText('制作计划保存结果待核实，请刷新状态')); accept(result.data, true) }
    catch (cause) { setError(apiErrorMessage(cause)) }
    finally { operation.current = false; setBusy(false) }
  }
  const choose = () => void drafts.transition(() => void mutate(() => Comfy.comfyPlanSelect({ ...scope, requestBody: { expected_version: plan?.version ?? 0, canvas_id: choice || null } })))
  const clearPending = () => { localStorage.removeItem(commandKey); setPending(undefined) }
  const sendCommand = async <T,>(command: Pending, action: () => Promise<T>) => {
    localStorage.setItem(commandKey, JSON.stringify(command)); setPending(command)
    try { const result = await action(); clearPending(); return result }
    catch (cause) { const status = (cause as { status?: number }).status; if (status && status >= 400 && status < 500) clearPending(); throw cause }
  }
  const createCanvas = () => void drafts.transition(() => void mutate(async () => {
    const command: Pending = pending?.kind === 'canvas' ? pending : { kind: 'canvas', body: { request_id: crypto.randomUUID(), name: '手动分镜计划' } }
    return sendCommand(command, async () => {
      const response = await StudioDirectingService.directingSceneCanvasCreate({ ...scope, requestBody: command.body })
      if (!response.data) throw new Error(uiText('画布创建结果待核实，请使用原请求核实创建'))
      return Comfy.comfyPlanSelect({ ...scope, requestBody: { expected_version: plan?.version ?? 0, canvas_id: response.data.id } })
    })
  }))
  const add = async () => {
    if (plan?.canvas_revision === null || plan?.canvas_revision === undefined || !name.trim() && pending?.kind !== 'shot') return
    await mutate(async () => {
      const command: Pending = pending?.kind === 'shot' ? pending : { kind: 'shot', canvasId: plan.canvas_id!, body: { request_id: crypto.randomUUID(), expected_canvas_id: plan.canvas_id!, expected_canvas_revision: plan.canvas_revision!, name: name.trim(), description, duration_seconds: duration } }
      if (command.canvasId !== plan.canvas_id) throw new Error(uiText('请先采用原制作画布，再核实镜头添加'))
      const response = await sendCommand(command, () => Comfy.comfyPlanAddShot({ ...scope, requestBody: command.body }))
      if (response.data) { setAdding(false); setName(''); setDescription(''); setDuration(null); const shots = response.data.shots ?? []; setSelected(shots[shots.length - 1]?.id) }
      return response
    })
  }
  const reorder = (index: number, offset: number) => void drafts.transition(() => {
    const order = plan!.shots!.map(item => item.card_id)
    ;[order[index], order[index + offset]] = [order[index + offset], order[index]]
    void mutate(() => Comfy.comfyPlanShotOrder({ ...scope, requestBody: { request_id: crypto.randomUUID(), expected_canvas_id: plan!.canvas_id!, expected_canvas_revision: plan!.canvas_revision!, card_ids: order } }))
  })
  return <div className="scene-comfy-workbench">
    {error && <Alert type="error" message={error} action={<Button onClick={() => void refresh()}>{uiText('刷新计划')}</Button>} />}
    {planConflict && <Alert type="warning" message={uiText('其他窗口已更换制作画布或移除当前镜头，当前草稿已保留。处理草稿后刷新计划。')}
      action={<Button onClick={() => drafts.transition(() => void refresh())}>{uiText('核对计划变化')}</Button>} />}
    {pending && <Alert type="warning" message={uiText(pending.kind === 'canvas' ? '上次画布创建待核实，请使用“核实创建画布”查询原请求。' : '上次镜头添加待核实，请使用“核实添加镜头”查询原请求。')} />}
    {!plan && !error && <Spin aria-label={uiText('读取分镜制作计划')} />}
    {plan && <>
      <div className="comfy-plan-heading"><div><strong>{uiText('分镜制作计划')}</strong><p className="comfy-secondary-text">{uiText('先在画布确定镜头，再为每个镜头配置一次 ComfyUI 执行。')}</p></div>
        {plan.canvas_id && <span role="status">{uiText('已完成 {{done}} / {{total}} 个镜头', { done: plan.completed ?? 0, total: plan.shots?.length ?? 0 })}</span>}
      </div>
      <Space wrap className="comfy-plan-controls"><Select aria-label={uiText('制作画布')} className="comfy-plan-select" disabled={busy || historical || !!pending} value={choice}
        onChange={setChoice} options={[{ value: '', label: uiText('整场工作流（原有配置）') }, ...(plan.canvases ?? []).map(item => ({ value: item.id, label: item.name }))]} />
        <Button disabled={busy || historical || !!pending || choice === (plan.canvas_id ?? '')} onClick={choose}>{uiText('采用所选画布')}</Button>
        <Button disabled={busy || historical || pending?.kind === 'shot'} onClick={createCanvas}>{uiText(pending?.kind === 'canvas' ? '核实创建画布' : '新建手动分镜画布')}</Button>
        <Button disabled={busy} onClick={() => drafts.transition(() => void refresh())}>{uiText('刷新计划')}</Button>
      </Space>
      {!plan.available && <Alert type="warning" message={uiText('采用的制作画布已不可用，请重新选择；旧工作流与成果仍保留。')} />}
      {plan.canvas_id && plan.available && <>
        <div className="comfy-run-heading"><Space wrap><Button onClick={() => drafts.transition(() => navigate(sceneCanvasLocation(projectId, chapterId, sequenceId, plan.canvas_id!)))}>{uiText('打开分镜画布编辑')}</Button>
          <Button icon={<PlusOutlined />} disabled={busy || historical || pending?.kind === 'canvas'} onClick={() => pending?.kind === 'shot' ? void add() : drafts.transition(() => { setAdding(true); setName(''); setDescription(''); setDuration(null) })}>{uiText(pending?.kind === 'shot' ? '核实添加镜头' : '手动添加镜头')}</Button></Space>
          <span className="comfy-secondary-text">{uiText('排序决定批量执行顺序')}</span></div>
        <Table size="small" rowKey="id" pagination={false} dataSource={plan.shots} scroll={{ x: 600 }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={uiText('画布还没有镜头，可直接手动添加，无需 AI 生成。')} /> }}
          rowSelection={{ type: 'radio', selectedRowKeys: selected ? [selected] : [], onChange: keys => drafts.transition(() => setSelected(String(keys[0]))), getCheckboxProps: row => ({ 'aria-label': uiText('配置镜头 {{name}}', { name: row.name }) }) }}
          columns={[
            { title: uiText('镜头'), key: 'name', render: (_, row) => <Button type="link" onClick={() => drafts.transition(() => setSelected(row.id))}>{row.position + 1}. {row.name}</Button> },
            { title: uiText('时长'), key: 'duration', width: 85, render: (_, row) => row.duration_seconds ? `${row.duration_seconds}s` : uiText('待定') },
            { title: uiText('状态'), key: 'status', render: (_, row) => <Space wrap><Tag color={row.production.completed ? 'success' : undefined}>{uiText(row.production.completed ? '已完成' : '未完成')}</Tag>
              {row.production.active_task_id ? <Tag color="processing">{uiText(row.production.active_task_status === 'running' ? '运行中' : '排队中')}</Tag> : <span className="comfy-secondary-text">{uiText(row.sync_mode === 'pending' ? '待同步确认' : row.sync_mode === 'override' ? '采用原生参数' : '已同步')}</span>}</Space> },
            { title: uiText('顺序'), key: 'order', width: 100, render: (_, row) => <Space size={0}><Button type="text" icon={<ArrowUpOutlined />} aria-label={uiText('上移镜头 {{name}}', { name: row.name })} disabled={busy || historical || row.position === 0} onClick={() => reorder(row.position, -1)} />
              <Button type="text" icon={<ArrowDownOutlined />} aria-label={uiText('下移镜头 {{name}}', { name: row.name })} disabled={busy || historical || row.position === plan.shots!.length - 1} onClick={() => reorder(row.position, 1)} /></Space> },
          ]} />
      </>}
      {(!plan.canvas_id || plan.available && selected) && <SceneComfyWorkbench {...props} key={selected ?? 'legacy'} shotId={plan.canvas_id ? selected : undefined}
        sourcePending={plan.shots?.find(shot => shot.id === selected)?.sync_mode === 'pending'} onChanged={() => void refresh()} />}
    </>}
    <Modal open={adding} title={uiText('手动添加镜头')} confirmLoading={busy} closable={!busy} maskClosable={!busy} keyboard={!busy}
      onCancel={() => drafts.transition(() => setAdding(false))} onOk={() => void add()} okText={uiText('添加到分镜画布')} cancelText={uiText('取消')} okButtonProps={{ disabled: !name.trim() }}>
      <div className="comfy-sync-fields"><label>{uiText('镜头名称')}<Input aria-label={uiText('镜头名称')} value={name} maxLength={255} disabled={busy} onChange={event => setName(event.target.value)} /></label>
        <label>{uiText('画面与动作描述')}<Input.TextArea aria-label={uiText('画面与动作描述')} value={description} maxLength={20000} rows={4} disabled={busy} onChange={event => setDescription(event.target.value)} /></label>
        <label>{uiText('预计时长（秒）')}<InputNumber aria-label={uiText('预计时长（秒）')} value={duration} min={0.1} max={3600} disabled={busy} onChange={setDuration} /></label></div>
      <p className="comfy-secondary-text">{uiText('镜头会成为画布中的镜头设计卡；角色关系、摄影和运镜等可继续在画布编辑。')}</p>
    </Modal>
  </div>
}
