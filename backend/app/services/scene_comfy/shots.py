"""One native workflow instance per authoritative storyboard shot card."""
from copy import deepcopy
from fastapi import HTTPException
from sqlalchemy import select
from app.config import settings
from app.models.scene_comfy import ShotComfyWorkflow, ShotComfySubmission, SceneComfyProduction
from app.models.task import Task
from app.services.scene_comfy import configuration, production, plans
from app.services.scene_comfy.shot_source import shot_cards, source_token, source_values
from app.services.studio.files import require_available_file
from app.services.task_service import TaskService, utcnow


def sync_mode(row, plan, document, card):
    if row is None or row.source_token != source_token(plan, document, card):
        return 'pending'
    return row.sync_mode


async def context(db, project_id, chapter_id, sequence_id, shot_id, *, editable=False):
    scene = await configuration.require_scene(db, project_id, chapter_id, sequence_id, editable=editable)
    plan, canvas, document = await plans.adopted_canvas(db, project_id, sequence_id, lock=editable)
    if not canvas:
        raise HTTPException(409, '本场制作画布已不可用，请重新选择')
    card = next((card for card in shot_cards(document) if plans.execution_id(sequence_id, canvas.id, card.id) == shot_id), None)
    if card is None:
        raise HTTPException(404, '镜头不属于当前制作画布或已删除')
    row = await db.get(ShotComfyWorkflow, shot_id, populate_existing=True)
    return scene, plan, document, card, row


async def active_task(db, shot_id):
    return await db.scalar(select(Task).where(Task.kind == 'comfy_workflow', Task.target_type == 'directing_shot',
        Task.target_id == shot_id, Task.status.in_(['queued', 'running'])).order_by(Task.created_at, Task.id).limit(1))


async def read_state(db, project_id, sequence_id, row, plan, document, card):
    identity = plans.execution_id(sequence_id, document.id, card.id)
    active = await active_task(db, identity)
    completed = sync_mode(row, plan, document, card) != 'pending' and await production.is_completed(db, row, row)
    scene_state = await db.get(SceneComfyProduction, sequence_id, populate_existing=True)
    return dict(version=row.version if row else 0, workflow_revision=row.revision if row else 0,
        completed=completed, completed_at=row.completed_at.isoformat() if completed and row.completed_at else None,
        completed_task_id=row.completed_task_id if completed else None,
        active_task_id=active.id if active else None, active_task_status=active.status if active else None,
        assets=await production.read_assets(db, project_id, scene_state))


async def read_configuration(db, project_id, chapter_id, sequence_id, shot_id):
    scene, plan, document, card, row = await context(db, project_id, chapter_id, sequence_id, shot_id)
    values = source_values(document, card)
    result = dict(sequence_id=sequence_id, shot_id=shot_id, card_id=card.id, canvas_id=document.id,
        name=row.name if row else card.name, source_excerpt=values['prompt'], source_token=source_token(plan, document, card),
        source_changed=sync_mode(row, plan, document, card) == 'pending', editable=scene.is_current,
        sync_mode=sync_mode(row, plan, document, card), source_unresolved=values['unresolved'],
        duration_seconds=values['duration_seconds'], production=await read_state(db, project_id, sequence_id, row, plan, document, card))
    if row:
        result.update({key: getattr(row, key) for key in ('revision', 'editor_url', 'notes', 'workflow', 'prompt', 'bindings', 'parameter_bindings')})
    return result


def validate_parameters(body, values):
    seen = set()
    for binding in body.parameter_bindings:
        key = (binding.node_id, binding.input_name)
        node = body.prompt.get(binding.node_id)
        if key in seen or not node or node['class_type'] != binding.class_type or binding.input_name not in node['inputs']:
            raise HTTPException(422, '映射节点或输入已变化，请重新选择同步位置')
        seen.add(key)
        current = node['inputs'][binding.input_name]
        if isinstance(current, (list, dict, bool)) or current is None:
            raise HTTPException(422, '请选择可直接编辑的文字或数值输入，已连线输入请在原生工作流中调整')
        if body.sync_mode == 'synced' and (values[binding.source] is None or current != values[binding.source]):
            raise HTTPException(409, '工作流参数与当前镜头不一致，请重新同步或明确保留原生参数')
    if body.sync_mode == 'synced' and (not seen or values['unresolved']):
        raise HTTPException(422, '请选择同步输入，并先处理镜头中不可用的引用；也可明确保留原生参数')


async def save_configuration(db, project_id, chapter_id, sequence_id, shot_id, body):
    _, plan, document, card, row = await context(db, project_id, chapter_id, sequence_id, shot_id, editable=True)
    if (row.revision if row else 0) != body.expected_revision or body.source_token != source_token(plan, document, card):
        raise HTTPException(409, '镜头或工作流已变化，请保留草稿并重新载入核对')
    if not body.name.strip():
        raise HTTPException(422, '请输入工作流名称')
    await configuration.validate_bindings(db, project_id, body)
    values = source_values(document, card)
    validate_parameters(body, values)
    before = (production.input_fingerprint(row), row.source_token, row.sync_mode) if row else None
    if row is None:
        row = ShotComfyWorkflow(id=shot_id, sequence_id=sequence_id, canvas_id=document.id, card_id=card.id,
            revision=0, version=0, generation_epoch=0)
        db.add(row)
    for key in ('editor_url', 'notes', 'workflow', 'prompt'):
        setattr(row, key, deepcopy(getattr(body, key)))
    row.name = body.name.strip()
    row.bindings = [binding.model_dump() for binding in body.bindings]
    row.parameter_bindings = [binding.model_dump() for binding in body.parameter_bindings]
    row.source_token, row.source_excerpt, row.sync_mode = body.source_token, values['prompt'], body.sync_mode
    row.revision += 1
    if before != (production.input_fingerprint(row), row.source_token, row.sync_mode):
        production.clear_completion(row)
    await configuration.protect_bindings(db, project_id, chapter_id, f'comfy-shot-config:{shot_id}', body.bindings)
    await db.flush()
    return await read_configuration(db, project_id, chapter_id, sequence_id, shot_id)


async def update_completion(db, project_id, chapter_id, sequence_id, shot_id, body):
    _, plan, document, card, row = await context(db, project_id, chapter_id, sequence_id, shot_id, editable=True)
    if row is None or row.revision != body.expected_revision or row.version != body.expected_version:
        raise HTTPException(409, '请先保存镜头工作流并刷新完成状态')
    if body.completed and sync_mode(row, plan, document, card) == 'pending':
        raise HTTPException(409, '请先同步镜头或明确保留原生参数')
    production.clear_completion(row)
    if body.completed:
        row.completed_fingerprint = production.input_fingerprint(row)
        row.completed_at = utcnow()
    await db.flush()
    return await read_state(db, project_id, sequence_id, row, plan, document, card)


async def submit_run(db, project_id, chapter_id, sequence_id, shot_id, body):
    await configuration.require_scene(db, project_id, chapter_id, sequence_id)
    # An adopted canvas may change after an uncertain response; the receipt still
    # identifies the original task and must be checked before current admission.
    existing = await db.get(ShotComfyWorkflow, shot_id)
    if existing is None or existing.sequence_id != sequence_id:
        raise HTTPException(404, '镜头配置不存在')
    receipt = await db.get(ShotComfySubmission, (shot_id, body.request_id))
    if receipt:
        if receipt.revision != body.expected_revision:
            raise HTTPException(409, '该请求已用于其他配置版本')
        return dict(task_id=receipt.task_id, revision=receipt.revision)
    scene, plan, document, card, row = await context(db, project_id, chapter_id, sequence_id, shot_id, editable=True)
    if row.revision != body.expected_revision or not row.prompt:
        raise HTTPException(409, '请先保存可执行镜头工作流')
    if sync_mode(row, plan, document, card) == 'pending':
        raise HTTPException(409, '镜头内容已变化，请同步或明确保留原生参数后执行')
    if await active_task(db, shot_id):
        raise HTTPException(409, '本镜头已有任务，请等待结束后再提交')
    for binding in row.bindings:
        await require_available_file(db, file_id=binding['file_id'], expected_type='image')
    if await production.is_completed(db, row, row):
        production.clear_completion(row)
    snapshot = dict(comfy_url=settings.comfyui_url.rstrip('/'), name=row.name, revision=row.revision,
        input_fingerprint=production.input_fingerprint(row), generation_epoch=row.generation_epoch,
        sequence_id=sequence_id, chapter_id=chapter_id, canvas_id=document.id, card_id=card.id,
        source_token=row.source_token, sync_mode=row.sync_mode, parameter_bindings=row.parameter_bindings,
        workflow=row.workflow, prompt=row.prompt, bindings=row.bindings, source_excerpt=row.source_excerpt, notes=row.notes)
    task = await TaskService(db).submit(kind='comfy_workflow', snapshot=snapshot, title=f'ComfyUI · {scene.title} · {card.name}',
        target_type='directing_shot', target_id=shot_id, project_id=project_id, execution_mode='remote', queue_timeout_seconds=7*86400,
        inputs=[(f"comfy.{binding['node_id']}.{binding['input_name']}", index, binding['file_id']) for index, binding in enumerate(row.bindings)])
    db.add(ShotComfySubmission(shot_id=shot_id, request_id=body.request_id, revision=row.revision, task_id=task.id))
    await db.flush()
    return dict(task_id=task.id, revision=row.revision)


async def task_is_current(db, task):
    """Recheck live planning and execution snapshots at the HTTP boundary."""
    try:
        scene, plan, document, card, row = await context(db, task.project_id, task.input_snapshot['chapter_id'],
            task.input_snapshot['sequence_id'], task.target_id)
    except HTTPException:
        return False, None
    snapshot = task.input_snapshot
    current = (scene.is_current and row is not None and sync_mode(row, plan, document, card) != 'pending'
        and snapshot.get('source_token') == source_token(plan, document, card)
        and snapshot.get('generation_epoch') == row.generation_epoch
        and snapshot.get('input_fingerprint') == production.input_fingerprint(row))
    return current, row


async def skip_before_submission(db, task):
    current, row = await task_is_current(db, task)
    return not current or await production.is_completed(db, row, row)


async def complete_task(db, task):
    current, row = await task_is_current(db, task)
    if not current or task.status != 'succeeded' or row.completed_task_id == task.id:
        return
    row.completed_fingerprint = production.input_fingerprint(row)
    row.completed_at, row.completed_task_id = utcnow(), task.id
    row.version += 1
    await db.flush()
