// Jellyfish-Studio: shared project-scoped search for scene planning and image picking.
import { useEffect, useState } from 'react'
import { Alert, Button, Select } from 'antd'
import { StudioEntitiesService, type ComfySceneAssetRead } from '../../../services/generated'
import { apiErrorMessage } from '../../../services/apiErrorMessage'
import { useUiText } from '../../../uiText'

export const comfyAssetKinds = [
  { value: 'character', label: '角色' }, { value: 'scene', label: '场所' },
  { value: 'prop', label: '道具' }, { value: 'costume', label: '服装' }, { value: 'actor', label: '演员' },
] as const
export type ComfyAssetKind = ComfySceneAssetRead['kind']

export function ComfyProjectAssetSelect({ projectId, value, onChange, disabled }: {
  projectId: string;
  value?: ComfySceneAssetRead; onChange: (asset?: ComfySceneAssetRead) => void; disabled: boolean;
}) {
  const uiText = useUiText()
  const [kind, setKind] = useState<ComfyAssetKind>('character')
  const [query, setQuery] = useState(''), [retry, setRetry] = useState(0)
  const [items, setItems] = useState<ComfySceneAssetRead[]>([])
  const [loading, setLoading] = useState(false), [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    const timer = window.setTimeout(() => {
      void StudioEntitiesService.listEntitiesApiV1StudioEntitiesEntityTypeGet({ entityType: kind, projectId, q: query || undefined, pageSize: 100 })
        .then(response => {
          if (active) setItems((response.data?.items ?? []).map(item => {
            const asset = item as { id: string; name: string }
            return { kind, entity_id: asset.id, name: asset.name, available: true }
          }))
        }).catch(cause => { if (active) setError(apiErrorMessage(cause)) })
        .finally(() => { if (active) setLoading(false) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [kind, query, projectId, retry])
  const options = [...items]
  if (value?.kind === kind && !options.some(item => item.entity_id === value.entity_id)) options.unshift(value)
  return <div className="comfy-asset-choices">
    <Select aria-label={uiText('资产类别')} value={kind} disabled={disabled} options={comfyAssetKinds.map(item => ({ ...item, label: uiText(item.label) }))}
      onChange={next => { setKind(next); setQuery(''); onChange(undefined); setItems([]) }} />
    <Select aria-label={uiText('选择资产')} placeholder={uiText('搜索项目角色或资产')} value={value?.kind === kind ? value.entity_id : undefined}
      showSearch filterOption={false} onSearch={setQuery} loading={loading} disabled={disabled}
      options={options.map(item => ({ value: item.entity_id, label: item.name }))}
      onChange={id => onChange(options.find(item => item.entity_id === id))} />
    {error && <Alert type="error" message={error} action={<Button onClick={() => setRetry(value => value + 1)}>{uiText('重试')}</Button>} />}
  </div>
}
