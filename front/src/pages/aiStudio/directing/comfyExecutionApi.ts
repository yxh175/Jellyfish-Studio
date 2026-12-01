import { StudioComfyService as Comfy, type ComfyCompletionUpdate, type ComfyRunSubmit, type ComfyShotSave, type ComfyWorkflowSave } from '../../../services/generated'

export type ComfyScope = { projectId: string; chapterId: string; sequenceId: string }
export function comfyExecutionApi(scope: ComfyScope, shotId?: string) {
  return {
    read: () => shotId ? Comfy.comfyShotRead({ ...scope, shotId }) : Comfy.comfySceneRead(scope),
    production: () => shotId ? Comfy.comfyShotProduction({ ...scope, shotId }) : Comfy.comfySceneProduction(scope),
    runs: () => shotId ? Comfy.comfyShotRuns({ ...scope, shotId }) : Comfy.comfySceneRuns(scope),
    save: (body: ComfyWorkflowSave, shot?: Pick<ComfyShotSave, 'source_token' | 'sync_mode' | 'parameter_bindings'>) =>
      shotId && shot ? Comfy.comfyShotSave({ ...scope, shotId, requestBody: { ...body, ...shot } }) : Comfy.comfySceneSave({ ...scope, requestBody: body }),
    run: (requestBody: ComfyRunSubmit) => shotId ? Comfy.comfyShotRun({ ...scope, shotId, requestBody }) : Comfy.comfySceneRun({ ...scope, requestBody }),
    completion: (requestBody: ComfyCompletionUpdate) => shotId ? Comfy.comfyShotCompletion({ ...scope, shotId, requestBody }) : Comfy.comfySceneCompletion({ ...scope, requestBody }),
  }
}
