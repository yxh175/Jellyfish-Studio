"""Jellyfish-Studio: native ComfyUI scene configuration and execution endpoints."""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from app.dependencies import get_db
from app.schemas.common import ApiResponse, success_response
from app.core.contracts.scene_comfy import ComfyWorkflowRead, ComfyWorkflowSave, ComfyRunSubmit, ComfyRunAccepted, ComfyRunRead
from app.services.scene_comfy import configuration
from app.services.scene_comfy import production, queue
from app.core.contracts.scene_comfy import (
    ComfyProductionRead, ComfyCompletionUpdate, ComfyAssetsUpdate,
    ComfyQueueItem, ComfyBatchSubmit, ComfyBatchRead,
)

router = APIRouter(prefix='/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy', tags=['studio/comfy'])
chapter_router = APIRouter(prefix='/projects/{project_id}/directing/chapters/{chapter_id}/comfy', tags=['studio/comfy'])


@router.get('/production', response_model=ApiResponse[ComfyProductionRead], operation_id='comfy_scene_production')
async def production_read(project_id: str, chapter_id: str, sequence_id: str, db: AsyncSession = Depends(get_db)):
    await configuration.require_scene(db, project_id, chapter_id, sequence_id)
    return success_response(await production.read_production(db, project_id, sequence_id))


@router.put('/production', response_model=ApiResponse[ComfyProductionRead], operation_id='comfy_scene_completion')
async def completion(project_id: str, chapter_id: str, sequence_id: str, body: ComfyCompletionUpdate, db: AsyncSession = Depends(get_db)):
    return success_response(await production.update_completion(db, project_id, chapter_id, sequence_id, body))


@router.put('/assets', response_model=ApiResponse[ComfyProductionRead], operation_id='comfy_scene_assets')
async def assets(project_id: str, chapter_id: str, sequence_id: str, body: ComfyAssetsUpdate, db: AsyncSession = Depends(get_db)):
    return success_response(await production.update_assets(db, project_id, chapter_id, sequence_id, body))


@chapter_router.get('/queue', response_model=ApiResponse[list[ComfyQueueItem]], operation_id='comfy_chapter_queue')
async def queue_read(project_id: str, chapter_id: str, db: AsyncSession = Depends(get_db)):
    return success_response(await queue.read_queue(db, project_id, chapter_id))


@chapter_router.post('/queue', response_model=ApiResponse[ComfyBatchRead], operation_id='comfy_chapter_batch')
async def queue_submit(project_id: str, chapter_id: str, body: ComfyBatchSubmit, db: AsyncSession = Depends(get_db)):
    return success_response(await queue.submit_batch(db, project_id, chapter_id, body))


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
