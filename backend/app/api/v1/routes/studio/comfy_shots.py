"""Thin transport for storyboard-driven native ComfyUI execution."""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from app.dependencies import get_db
from app.schemas.common import ApiResponse, success_response
from app.core.contracts.comfy_shots import (
    ComfyPlanRead, ComfyPlanSelect, ComfyQuickShotCreate, ComfyShotCreate, ComfyShotOrder, ComfyShotRead, ComfyShotSave,
)
from app.core.contracts.scene_comfy import ComfyCompletionUpdate, ComfyProductionRead, ComfyRunAccepted, ComfyRunRead, ComfyRunSubmit
from app.services.scene_comfy import plans, shots, configuration

router = APIRouter(prefix='/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy', tags=['studio/comfy'])


@router.get('/plan', response_model=ApiResponse[ComfyPlanRead], operation_id='comfy_plan_read')
async def plan_read(project_id: str, chapter_id: str, sequence_id: str, db: AsyncSession = Depends(get_db)):
    return success_response(await plans.read_plan(db, project_id, chapter_id, sequence_id))


@router.put('/plan', response_model=ApiResponse[ComfyPlanRead], operation_id='comfy_plan_select')
async def plan_select(project_id: str, chapter_id: str, sequence_id: str, body: ComfyPlanSelect, db: AsyncSession = Depends(get_db)):
    return success_response(await plans.select_plan(db, project_id, chapter_id, sequence_id, body))


@router.post('/plan/shots', response_model=ApiResponse[ComfyPlanRead], operation_id='comfy_plan_add_shot')
async def add_shot(project_id: str, chapter_id: str, sequence_id: str, body: ComfyShotCreate, db: AsyncSession = Depends(get_db)):
    return success_response(await plans.mutate_shots(db, project_id, chapter_id, sequence_id, body))


@router.put('/plan/order', response_model=ApiResponse[ComfyPlanRead], operation_id='comfy_plan_shot_order')
async def order(project_id: str, chapter_id: str, sequence_id: str, body: ComfyShotOrder, db: AsyncSession = Depends(get_db)):
    return success_response(await plans.mutate_shots(db, project_id, chapter_id, sequence_id, body, reorder=True))


@router.post('/plan/quick-shots', response_model=ApiResponse[ComfyPlanRead], operation_id='comfy_plan_quick_add_shot')
async def quick_add_shot(project_id: str, chapter_id: str, sequence_id: str, body: ComfyQuickShotCreate, db: AsyncSession = Depends(get_db)):
    return success_response(await plans.quick_add_shot(db, project_id, chapter_id, sequence_id, body))


@router.get('/shots/{shot_id}', response_model=ApiResponse[ComfyShotRead], operation_id='comfy_shot_read')
async def read(project_id: str, chapter_id: str, sequence_id: str, shot_id: str, db: AsyncSession = Depends(get_db)):
    return success_response(await shots.read_configuration(db, project_id, chapter_id, sequence_id, shot_id))


@router.put('/shots/{shot_id}', response_model=ApiResponse[ComfyShotRead], operation_id='comfy_shot_save')
async def save(project_id: str, chapter_id: str, sequence_id: str, shot_id: str, body: ComfyShotSave, db: AsyncSession = Depends(get_db)):
    return success_response(await shots.save_configuration(db, project_id, chapter_id, sequence_id, shot_id, body))


@router.get('/shots/{shot_id}/production', response_model=ApiResponse[ComfyProductionRead], operation_id='comfy_shot_production')
async def production(project_id: str, chapter_id: str, sequence_id: str, shot_id: str, db: AsyncSession = Depends(get_db)):
    result = await shots.read_configuration(db, project_id, chapter_id, sequence_id, shot_id)
    return success_response(result['production'])


@router.put('/shots/{shot_id}/production', response_model=ApiResponse[ComfyProductionRead], operation_id='comfy_shot_completion')
async def completion(project_id: str, chapter_id: str, sequence_id: str, shot_id: str, body: ComfyCompletionUpdate, db: AsyncSession = Depends(get_db)):
    return success_response(await shots.update_completion(db, project_id, chapter_id, sequence_id, shot_id, body))


@router.post('/shots/{shot_id}/runs', response_model=ApiResponse[ComfyRunAccepted], operation_id='comfy_shot_run')
async def run(project_id: str, chapter_id: str, sequence_id: str, shot_id: str, body: ComfyRunSubmit, db: AsyncSession = Depends(get_db)):
    return success_response(await shots.submit_run(db, project_id, chapter_id, sequence_id, shot_id, body))


@router.get('/shots/{shot_id}/runs', response_model=ApiResponse[list[ComfyRunRead]], operation_id='comfy_shot_runs')
async def runs(project_id: str, chapter_id: str, sequence_id: str, shot_id: str, db: AsyncSession = Depends(get_db)):
    # History remains accessible even after switching the adopted canvas.
    await configuration.require_scene(db, project_id, chapter_id, sequence_id)
    from app.models.scene_comfy import ShotComfyWorkflow
    from fastapi import HTTPException
    row = await db.get(ShotComfyWorkflow, shot_id)
    if row and row.sequence_id != sequence_id:
        raise HTTPException(404, '镜头不属于本场')
    return success_response(await configuration.list_runs(db, project_id, chapter_id, sequence_id, target_type='directing_shot', target_id=shot_id))
