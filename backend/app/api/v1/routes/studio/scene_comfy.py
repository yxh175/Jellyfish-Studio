"""Jellyfish-Studio: native ComfyUI scene configuration and execution endpoints."""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from app.dependencies import get_db
from app.schemas.common import ApiResponse, success_response
from app.core.contracts.scene_comfy import ComfyWorkflowRead, ComfyWorkflowSave, ComfyRunSubmit, ComfyRunAccepted, ComfyRunRead
from app.services.scene_comfy import configuration

router = APIRouter(prefix='/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy', tags=['studio/comfy'])


@router.get('', response_model=ApiResponse[ComfyWorkflowRead], operation_id='comfy_scene_read')
async def read(project_id: str, chapter_id: str, sequence_id: str, db: AsyncSession = Depends(get_db)):
    return success_response(await configuration.read_configuration(db, project_id, chapter_id, sequence_id))


@router.put('', response_model=ApiResponse[ComfyWorkflowRead], operation_id='comfy_scene_save')
async def save(project_id: str, chapter_id: str, sequence_id: str, body: ComfyWorkflowSave, db: AsyncSession = Depends(get_db)):
    return success_response(await configuration.save_configuration(db, project_id, chapter_id, sequence_id, body))


@router.post('/runs', response_model=ApiResponse[ComfyRunAccepted], operation_id='comfy_scene_run')
async def submit(project_id: str, chapter_id: str, sequence_id: str, body: ComfyRunSubmit, db: AsyncSession = Depends(get_db)):
    return success_response(await configuration.submit_run(db, project_id, chapter_id, sequence_id, body))


@router.get('/runs', response_model=ApiResponse[list[ComfyRunRead]], operation_id='comfy_scene_runs')
async def history(project_id: str, chapter_id: str, sequence_id: str, db: AsyncSession = Depends(get_db)):
    return success_response(await configuration.list_runs(db, project_id, chapter_id, sequence_id))
