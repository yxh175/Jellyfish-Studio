"""Scene completion and planned assets, independent of runtime task status."""
from hashlib import sha256
import json
from fastapi import HTTPException
from sqlalchemy import select
from app.models.directing import Sequence
from app.models.scene_comfy import SceneComfyProduction, SceneComfyWorkflow, SceneComfyPlan
from app.models.studio import FileItem
from app.models.task import Task, TaskOutput
from app.services.studio.entity_specs import entity_spec
from app.services.task_service import utcnow


def input_fingerprint(config):
    """Ignore graph layout, node titles, scene notes and editor addresses."""
    value = None if config is None else {
        'prompt': {key: {'class_type': node['class_type'], 'inputs': node['inputs']}
                   for key, node in config.prompt.items()},
        'bindings': sorted((item['node_id'], item.get('input_name', 'image'), item['file_id'], item['filename'])
                           for item in config.bindings),
    }
    return sha256(json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()


async def state_for_write(db, sequence_id):
    """Caller holds the Sequence row lock, also used by saves and submissions."""
    state = await db.get(SceneComfyProduction, sequence_id, populate_existing=True)
    if state is None:
        state = SceneComfyProduction(sequence_id=sequence_id, version=0, generation_epoch=0, assets=[])
        db.add(state)
        await db.flush()
    return state


def clear_completion(state):
    """An explicit reset invalidates late completion, even if inputs later revert."""
    state.generation_epoch += 1
    state.version += 1
    state.completed_fingerprint = state.completed_at = state.completed_task_id = None


async def is_completed(db, config, state):
    if state is None or state.completed_fingerprint != input_fingerprint(config):
        return False
    if not state.completed_task_id:
        return True
    outputs = list(await db.scalars(select(FileItem).join(TaskOutput, TaskOutput.file_id == FileItem.id)
        .where(TaskOutput.task_id == state.completed_task_id)))
    return bool(outputs) and all(file.deleted_at is None and file.delete_requested_at is None for file in outputs)


async def active_task(db, sequence_id):
    return await db.scalar(select(Task).where(Task.kind == 'comfy_workflow', Task.target_type == 'directing_sequence',
        Task.target_id == sequence_id, Task.status.in_(['queued', 'running'])).order_by(Task.created_at, Task.id).limit(1))


async def read_assets(db, project_id, state):
    assets = []
    for ref in state.assets if state else []:
        entity = await db.get(entity_spec(ref['kind']).model, ref['entity_id'])
        available = entity is not None and entity.project_id == project_id
        assets.append(dict(**ref, name=entity.name if available else '资产已不可用', available=available))
    return assets


async def read_production(db, project_id, sequence_id, config=None):
    config = config or await db.get(SceneComfyWorkflow, sequence_id)
    state = await db.get(SceneComfyProduction, sequence_id, populate_existing=True)
    active = await active_task(db, sequence_id)
    completed = await is_completed(db, config, state)
    return dict(version=state.version if state else 0, workflow_revision=config.revision if config else 0,
        completed=completed, completed_at=state.completed_at.isoformat() if completed and state.completed_at else None,
        completed_task_id=state.completed_task_id if completed else None,
        active_task_id=active.id if active else None, active_task_status=active.status if active else None,
        assets=await read_assets(db, project_id, state))


async def update_completion(db, project_id, chapter_id, sequence_id, body):
    from app.services.scene_comfy.configuration import require_scene
    await require_scene(db, project_id, chapter_id, sequence_id, editable=True)
    config = await db.get(SceneComfyWorkflow, sequence_id)
    state = await state_for_write(db, sequence_id)
    if body.expected_revision != (config.revision if config else 0) or body.expected_version != state.version:
        raise HTTPException(409, '配置或完成标记已变化，请刷新状态后核对')
    clear_completion(state)
    if body.completed:
        state.completed_fingerprint = input_fingerprint(config)
        state.completed_at = utcnow()
    await db.flush()
    return await read_production(db, project_id, sequence_id, config)


async def update_assets(db, project_id, chapter_id, sequence_id, body):
    from app.services.scene_comfy.configuration import require_scene
    await require_scene(db, project_id, chapter_id, sequence_id, editable=True)
    state = await state_for_write(db, sequence_id)
    if state.version != body.expected_version:
        raise HTTPException(409, '本场资产或完成标记已变化，请刷新后重试')
    seen = set()
    for ref in body.assets:
        key = (ref.kind, ref.entity_id)
        if key in seen:
            raise HTTPException(422, '本场资产不能重复选择')
        seen.add(key)
        entity = await db.get(entity_spec(ref.kind).model, ref.entity_id)
        if entity is None or entity.project_id != project_id:
            raise HTTPException(422, '请选择当前项目中的角色或资产')
    state.assets = [ref.model_dump() for ref in body.assets]
    state.version += 1
    await db.flush()
    return await read_production(db, project_id, sequence_id)


async def complete_task(db, task):
    """Only the exact submitted generation can complete the current scene."""
    if task.target_type == 'directing_shot':
        from app.services.scene_comfy import shots
        await shots.complete_task(db, task)
        return
    await db.scalar(select(Sequence).where(Sequence.id == task.target_id).with_for_update())
    config = await db.get(SceneComfyWorkflow, task.target_id, populate_existing=True)
    state = await state_for_write(db, task.target_id)
    snapshot = task.input_snapshot
    if (task.status != 'succeeded' or snapshot.get('generation_epoch') != state.generation_epoch
            or snapshot.get('input_fingerprint') != input_fingerprint(config)):
        return
    if state.completed_task_id == task.id and state.completed_fingerprint == snapshot['input_fingerprint']:
        return
    state.completed_fingerprint = snapshot['input_fingerprint']
    state.completed_at = utcnow()
    state.completed_task_id = task.id
    state.version += 1
    await db.flush()


async def skip_completed_before_submission(db, task):
    """A manual completion mark can skip queued work before the HTTP boundary."""
    if task.target_type == 'directing_shot':
        from app.services.scene_comfy import shots
        return await shots.skip_before_submission(db, task)
    scene = await db.scalar(select(Sequence).where(Sequence.id == task.target_id).with_for_update())
    plan = await db.get(SceneComfyPlan, task.target_id, populate_existing=True)
    config = await db.get(SceneComfyWorkflow, task.target_id, populate_existing=True)
    state = await db.get(SceneComfyProduction, task.target_id, populate_existing=True)
    return scene is None or not scene.is_current or bool(plan and plan.canvas_id) or await is_completed(db, config, state)
