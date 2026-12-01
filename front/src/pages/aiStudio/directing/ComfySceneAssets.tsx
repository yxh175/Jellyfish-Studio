// Jellyfish-Studio: planned assets are a preferred list, not an image restriction.
import { useState } from 'react'
import { Alert, Button, Drawer, Empty, Space } from 'antd'
import { StudioComfyService, type ComfyProductionRead, type ComfySceneAssetRead } from '../../../services/generated'
import { apiErrorMessage } from '../../../services/apiErrorMessage'
import { useUiText } from '../../../uiText'
import { ComfyProjectAssetSelect, comfyAssetKinds } from './ComfyProjectAssetSelect'
import { useWorkspaceDraft } from './WorkspaceDrafts'

export function ComfySceneAssets({ projectId, chapterId, sequenceId, production, historical, onSaved, onClose }: {
  projectId: string; chapterId: string; sequenceId: string; production: ComfyProductionRead; historical: boolean;
  onSaved: (value: ComfyProductionRead) => void; onClose: () => void;
}) {
  const uiText = useUiText()
  const [selected, setSelected] = useState<ComfySceneAssetRead>()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  useWorkspaceDraft({ name: '本场资产', dirty: false, busy, discard: () => undefined })
  const assets = production.assets ?? []
  const save = async (next: ComfySceneAssetRead[]) => {
    if (busy) return
    setBusy(true); setError('')
    try {
      const response = await StudioComfyService.comfySceneAssets({ projectId, chapterId, sequenceId,
        requestBody: { expected_version: production.version ?? 0, assets: next.map(({ kind, entity_id }) => ({ kind, entity_id })) } })
      if (!response.data) throw new Error(uiText('本场资产未返回保存结果，请刷新后核对'))
      onSaved(response.data)
    } catch (cause) { setError(apiErrorMessage(cause)) }
    finally { setBusy(false) }
  }
  return <Drawer title={uiText('规划本场资产')} open width={560} onClose={onClose} closable={!busy} maskClosable={!busy} keyboard={!busy}>
    <p>{uiText('先列出本场角色、场所和道具，选图时优先展示；仍可使用项目其他图片和原生 ComfyUI 选图。')}</p>
    {!historical && <>
      <ComfyProjectAssetSelect projectId={projectId} value={selected} onChange={setSelected} disabled={busy} />
      <Button className="comfy-add-scene-asset" disabled={busy || !selected || assets.some(item => item.kind === selected.kind && item.entity_id === selected.entity_id)}
        onClick={() => selected && void save([...assets, selected])}>{uiText('加入本场资产')}</Button>
    </>}
    {error && <Alert type="error" message={error} action={<Button disabled={busy} onClick={async () => {
      try { const response = await StudioComfyService.comfySceneProduction({ projectId, chapterId, sequenceId }); if (response.data) { onSaved(response.data); setError('') } }
      catch (cause) { setError(apiErrorMessage(cause)) }
    }}>{uiText('刷新状态')}</Button>} />}
    {!assets.length ? <Empty description={uiText('尚未规划本场资产')} /> : <ul className="comfy-planned-assets">{assets.map(asset => <li key={asset.kind+asset.entity_id}>
      <div><strong>{asset.name}</strong><span>{uiText(comfyAssetKinds.find(item => item.value === asset.kind)!.label)}{!asset.available && uiText(' · 已不可用')}</span></div>
      {!historical && <Space><Button disabled={busy} aria-label={uiText('移除本场资产 {{name}}', { name: asset.name })}
        onClick={() => void save(assets.filter(item => item.kind !== asset.kind || item.entity_id !== asset.entity_id))}>{uiText('移除')}</Button></Space>}
    </li>)}</ul>}
    {!historical && <p className="comfy-secondary-text">{uiText('添加和移除会立即保存，不会替换工作流已经选定的参考图片。')}</p>}
  </Drawer>
}
