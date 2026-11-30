// Jellyfish-Studio: explicitly choose a concrete project asset image or project file.
import { useEffect, useState } from 'react'
import { Alert, Button, Drawer, Empty, Select, Spin, Tabs } from 'antd'
import { StudioEntitiesService, type FileRead } from '../../../services/generated'
import { useUiText } from '../../../uiText'
import { FileLibraryImagePicker } from '../assets/components/FileLibraryImagePicker'
import { readResourceImages, type ResourcePicture } from '../assets/resourceImages'
import { buildFileDownloadUrl } from '../assets/utils'
import { apiErrorMessage } from '../../../services/apiErrorMessage'
import type { ResourceKind } from '../assets/components/ResourceEditorDrawer'

const kinds = [{ value: 'character', label: '角色' }, { value: 'scene', label: '场所' }, { value: 'prop', label: '道具' }, { value: 'costume', label: '服装' }, { value: 'actor', label: '演员' }]
export function ComfyAssetPicker({ projectId, onClose, onSelect, busy }: { projectId: string; onClose: () => void; onSelect: (id: string, name: string) => Promise<void>; busy: boolean }) {
  const uiText = useUiText()
  const [kind, setKind] = useState<ResourceKind>('character')
  const [assets, setAssets] = useState<{ id: string; name: string }[]>([])
  const [selected, setSelected] = useState<{ id: string; name: string }>()
  const [images, setImages] = useState<ResourcePicture[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true); setError(''); setSelected(undefined); setImages([])
    void StudioEntitiesService.listEntitiesApiV1StudioEntitiesEntityTypeGet({ entityType: kind, projectId, pageSize: 100 })
      .then(response => { if (active) setAssets((response.data?.items ?? []) as { id: string; name: string }[]) })
      .catch(cause => { if (active) setError(apiErrorMessage(cause)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [kind, projectId, retry])
  useEffect(() => {
    if (!selected) return
    let active = true
    setLoading(true); setError(''); setImages([])
    void readResourceImages(kind, selected.id).then(value => { if (active) setImages(value.filter(image => image.file_id)) })
      .catch(cause => { if (active) setError(apiErrorMessage(cause)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [kind, selected, retry])
  return <Drawer title={uiText('选择场次参考图片')} open width={560} onClose={onClose} maskClosable={!busy} closable={!busy} keyboard={!busy}>
    <p>{uiText('选中的具体图片会作为独立图片节点加入本场工作流，请连接到需要的输入。')}</p>
    <Tabs items={[{ key: 'assets', label: uiText('项目资产'), children: <div className="comfy-asset-choices">
      <Select aria-label={uiText('资产类别')} value={kind} disabled={busy} options={kinds.map(item => ({ ...item, label: uiText(item.label) }))} onChange={setKind} />
      <Select aria-label={uiText('选择资产')} value={selected?.id} disabled={busy || loading} showSearch optionFilterProp="label" placeholder={uiText('选择项目中的角色或资产')}
        options={assets.map(asset => ({ value: asset.id, label: asset.name }))} onChange={id => setSelected(assets.find(asset => asset.id === id))} />
      {loading ? <Spin aria-label={uiText('读取资产图片')} /> : selected && !images.length ? <Empty description={uiText('此资产暂无图片，请先上传或准备图片')} /> : <div className="comfy-asset-images">
        {images.map(image => <Button key={image.id} disabled={busy} onClick={() => void onSelect(image.file_id!, selected!.name)}><img src={buildFileDownloadUrl(image.file_id!)} alt={selected?.name ?? ''} /><span>{image.view_angle}{image.is_primary ? uiText(' · 主图') : ''}</span></Button>)}
      </div>}
      {error && <Alert type="error" message={error} action={<Button onClick={() => setRetry(value => value + 1)}>{uiText('重试')}</Button>} />}
    </div> }, { key: 'files', label: uiText('项目文件'), children: <FileLibraryImagePicker projectId={projectId} disabled={busy} onSelect={(id: string, file: FileRead) => void onSelect(id, file.name)} /> }]} />
  </Drawer>
}
