// Jellyfish-Studio: prefer scene assets while keeping project and native image choices.
import { useEffect, useState } from 'react'
import type { PointerEvent, ReactNode } from 'react'
import { Alert, Button, Drawer, Empty, Select, Spin, Tabs } from 'antd'
import { type ComfySceneAssetRead, type FileRead } from '../../../services/generated'
import { useUiText } from '../../../uiText'
import { FileLibraryImagePicker } from '../assets/components/FileLibraryImagePicker'
import { readResourceImages, type ResourcePicture } from '../assets/resourceImages'
import { buildFileDownloadUrl } from '../assets/utils'
import { apiErrorMessage } from '../../../services/apiErrorMessage'
import { ComfyProjectAssetSelect, comfyAssetKinds } from './ComfyProjectAssetSelect'

function AssetImages({ selected, onSelect, busy, onPointerDragStart }: {
  selected?: ComfySceneAssetRead; onSelect: (id: string, name: string) => Promise<void>; busy: boolean;
  onPointerDragStart?: (event: PointerEvent<HTMLElement>, id: string, name: string) => void;
}) {
  const uiText = useUiText()
  const [images, setImages] = useState<ResourcePicture[]>([])
  const [loading, setLoading] = useState(false), [error, setError] = useState(''), [retry, setRetry] = useState(0)
  const kind = selected?.kind, identity = selected?.entity_id
  useEffect(() => {
    let active = true
    setImages([]); setError('')
    if (!kind || !identity) { setLoading(false); return }
    setLoading(true)
    void readResourceImages(kind, identity).then(value => { if (active) setImages(value.filter(image => image.file_id)) })
      .catch(cause => { if (active) setError(apiErrorMessage(cause)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [kind, identity, retry])
  if (!selected) return null
  return <>
    {loading ? <Spin aria-label={uiText('读取资产图片')} /> : error ? <Alert type="error" message={error} action={<Button onClick={() => setRetry(value => value + 1)}>{uiText('重试')}</Button>} />
      : !images.length ? <Empty description={uiText('此资产暂无图片，请先上传或准备图片')} /> : <div className="comfy-asset-images">
        {images.map(image => <Button key={image.id} disabled={busy} onPointerDown={event => { if (!busy) onPointerDragStart?.(event, image.file_id!, selected.name) }} onClick={() => void onSelect(image.file_id!, selected.name)}>
          <img draggable={false} src={buildFileDownloadUrl(image.file_id!)} alt={selected.name} /><span>{image.view_angle}{image.is_primary ? uiText(' · 主图') : ''}</span>
        </Button>)}
      </div>}
  </>
}

export function ComfyAssetPicker({ projectId, sceneAssets, onPlan, onClose, onSelect, busy, targetControl, inline, onPointerDragStart }: {
  projectId: string; sceneAssets: ComfySceneAssetRead[]; onPlan: () => void;
  onClose: () => void; onSelect: (id: string, name: string) => Promise<void>; busy: boolean;
  targetControl?: ReactNode;
  inline?: boolean;
  onPointerDragStart?: (event: PointerEvent<HTMLElement>, id: string, name: string) => void;
}) {
  const uiText = useUiText()
  const [sceneKey, setSceneKey] = useState<string>()
  const [projectAsset, setProjectAsset] = useState<ComfySceneAssetRead>()
  const available = sceneAssets.filter(asset => asset.available)
  const selectedScene = available.find(asset => asset.kind+':'+asset.entity_id === sceneKey) ?? available[0]
  const content = <>
    {targetControl}
    <Tabs items={[
      { key: 'scene', label: uiText('本场资产'), children: <div className="comfy-asset-choices">
        {!available.length ? <Empty description={uiText('尚无可用的本场资产，可先规划，也可使用项目资产和文件')} /> : <Select
          aria-label={uiText('选择本场资产')} placeholder={uiText('选择本场角色或资产')} value={selectedScene ? selectedScene.kind+':'+selectedScene.entity_id : undefined} disabled={busy}
          onChange={setSceneKey} options={available.map(asset => ({ value: asset.kind+':'+asset.entity_id,
            label: `${asset.name} · ${uiText(comfyAssetKinds.find(item => item.value === asset.kind)!.label)}` }))} />}
        <Button disabled={busy} onClick={onPlan}>{uiText('规划本场资产')}</Button>
        <AssetImages selected={selectedScene} onSelect={onSelect} busy={busy} onPointerDragStart={onPointerDragStart} />
      </div> },
      { key: 'project', label: uiText('项目资产'), children: <div className="comfy-asset-choices">
        <ComfyProjectAssetSelect projectId={projectId} value={projectAsset} onChange={setProjectAsset} disabled={busy} />
        <AssetImages selected={projectAsset} onSelect={onSelect} busy={busy} onPointerDragStart={onPointerDragStart} />
      </div> },
      { key: 'files', label: uiText('项目文件'), children: <FileLibraryImagePicker projectId={projectId} disabled={busy} onImagePointerDown={onPointerDragStart} onSelect={(id: string, file: FileRead) => void onSelect(id, file.name)} /> },
    ]} />
  </>
  return inline ? content : <Drawer title={uiText('选择场次参考图片')} open width={560} onClose={onClose} maskClosable={!busy} closable={!busy} keyboard={!busy}>{content}</Drawer>
}
