import { useState } from 'react'
import { Alert, Button, Drawer, Select, Space } from 'antd'
import type { ComfyParameterBinding, ComfyShotRead } from '../../../services/generated'
import { apiErrorMessage } from '../../../services/apiErrorMessage'
import { useUiText } from '../../../uiText'
import type { nativeBridge, NativeSnapshot } from './comfyBridge'
import { useWorkspaceDraft } from './WorkspaceDrafts'

export type NativeInput = ComfyParameterBinding & { label: string; value: string | number }
export type EditableInputs = { inputs: NativeInput[]; fingerprint: string }
type Mapping = ComfyParameterBinding
export const sourceLabel = { prompt: '镜头描述', duration_seconds: '预计时长（秒）' }
export function syncEdits(config: ComfyShotRead, bindings: Mapping[], inputs: NativeInput[]) {
  return bindings.map(binding => {
    const target = inputs.find(item => item.node_id === binding.node_id && item.input_name === binding.input_name && item.class_type === binding.class_type)
    const value = binding.source === 'prompt' ? config.source_excerpt : config.duration_seconds
    if (!target || value === null || value === undefined || typeof value !== typeof target.value) throw new Error('映射位置不可用或类型不符，请重新选择；时长需要填写明确秒数')
    return { ...binding, value, previous: target.value, label: target.label }
  })
}

export function ComfyShotSync({ config, native, initial, onClose, onApply }: {
  config: ComfyShotRead; native: ReturnType<typeof nativeBridge>; initial: EditableInputs;
  onClose: () => void; onApply: (snapshot: NativeSnapshot | undefined, bindings: Mapping[], mode: 'synced' | 'override') => void;
}) {
  const uiText = useUiText()
  const [bindings, setBindings] = useState<Mapping[]>(config.parameter_bindings ?? [])
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const selected = (source: Mapping['source']) => bindings.find(item => item.source === source)
  const key = (item: Pick<Mapping, 'node_id' | 'input_name'>) => JSON.stringify([item.node_id, item.input_name])
  const change = (source: Mapping['source'], value?: string) => {
    const target = initial.inputs.find(item => key(item) === value)
    setBindings(current => [...current.filter(item => item.source !== source), ...(target ? [{ source, node_id: target.node_id, input_name: target.input_name, class_type: target.class_type }] : [])]); setError('')
  }
  useWorkspaceDraft({ name: '镜头参数同步', dirty: false, busy, discard: () => undefined })
  let changes: ReturnType<typeof syncEdits> = [], previewError = ''
  try { changes = syncEdits(config, bindings, initial.inputs) } catch (cause) { previewError = apiErrorMessage(cause) }
  const apply = async () => {
    setBusy(true); setError('')
    try {
      const snapshot = await native.request<NativeSnapshot>('apply-inputs', { fingerprint: initial.fingerprint, inputs: changes })
      onApply(snapshot, bindings, 'synced')
    } catch (cause) { setError(apiErrorMessage(cause)) }
    finally { setBusy(false) }
  }
  return <Drawer open title={uiText('同步镜头到 ComfyUI')} width={650} onClose={onClose} closable={!busy} maskClosable={!busy} keyboard={!busy}
    footer={<Space wrap><Button type="primary" loading={busy} disabled={busy || !!previewError || !bindings.length || config.source_unresolved} onClick={() => void apply()}>{uiText('应用到所选输入')}</Button>
      <Button disabled={busy || !!previewError} onClick={() => onApply(undefined, bindings, 'override')}>{uiText('保留原生参数并确认')}</Button></Space>}>
    <p>{uiText('选择工作流中接收镜头描述和时长的输入。确认后仅修改所选输入，保存后才能加入执行队列。')}</p>
    {config.source_unresolved && <Alert type="warning" message={uiText('镜头包含不可用的引用，请在画布修正，或核对后保留原生参数。')} />}
    {(error || previewError) && <Alert type="error" message={error || previewError} />}
    <div className="comfy-sync-fields">{(['prompt', 'duration_seconds'] as const).map(source => <label key={source}><strong>{uiText(sourceLabel[source])}</strong>
      <Select allowClear className="comfy-workflow-select" aria-label={uiText(sourceLabel[source] + '同步位置')} value={selected(source) ? key(selected(source)!) : undefined}
        placeholder={uiText('选择接收输入；可留空')} onChange={value => change(source, value)} disabled={busy}
        options={initial.inputs.filter(item => typeof item.value === (source === 'prompt' ? 'string' : 'number')).map(item => ({ value: key(item), label: item.label }))} />
    </label>)}</div>
    {!initial.inputs.length && <Alert type="info" message={uiText('当前工作流没有可直接编辑的文字或数值输入。可先在原生编辑器添加节点，或保留原生参数。')} />}
    {changes.map(change => <section className="comfy-sync-diff" key={key(change)}><h3>{uiText(sourceLabel[change.source])} → {change.label}</h3>
      <div><span>{uiText('当前原生值')}</span><pre>{String(change.previous)}</pre></div>
      <div><span>{uiText('镜头规划值')}</span><pre>{String(change.value)}</pre></div></section>)}
    <p className="comfy-secondary-text">{uiText('参考图片通过“添加资产图片”传入原生画布，再连接到所需节点；可从本场、项目或文件中选择。模型和采样参数继续在原生工作流中调整。')}</p>
  </Drawer>
}
