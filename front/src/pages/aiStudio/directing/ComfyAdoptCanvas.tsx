import { useState } from 'react'
import { Alert } from 'antd'
import { useNavigate } from 'react-router-dom'
import { StudioComfyService } from '../../../services/generated'
import { WorkbenchButton } from '../../../components/workbench/WorkbenchButton'
import { apiErrorMessage } from '../../../services/apiErrorMessage'
import { useUiText } from '../../../uiText'
import { workbenchManagementLocation } from './chapterNavigation'

export function ComfyAdoptCanvas({ projectId, chapterId, sequenceId, canvasId, disabled, requestLeave }: {
  projectId: string; chapterId: string; sequenceId: string; canvasId: string; disabled: boolean; requestLeave: () => Promise<boolean>;
}) {
  const uiText = useUiText(), navigate = useNavigate()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const adopt = async () => {
    if (!await requestLeave()) return
    setBusy(true); setError('')
    try {
      const scope = { projectId, chapterId, sequenceId }
      const plan = (await StudioComfyService.comfyPlanRead(scope)).data
      if (!plan) throw new Error(uiText('制作计划读取失败，请重试'))
      await StudioComfyService.comfyPlanSelect({ ...scope, requestBody: { expected_version: plan.version ?? 0, canvas_id: canvasId } })
      navigate(workbenchManagementLocation(projectId, chapterId, sequenceId, 'comfy'))
    } catch (cause) { setError(apiErrorMessage(cause)) }
    finally { setBusy(false) }
  }
  return <><WorkbenchButton disabled={disabled || busy} loading={busy} onClick={() => void adopt()}>{uiText('用于 ComfyUI 制作')}</WorkbenchButton>
    {error && <Alert type="error" message={error} />}</>
}
