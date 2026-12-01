"""Chapter batch planning uses existing durable Tasks and skips completed scenes."""
from hashlib import sha256
import json
from uuid import NAMESPACE_URL, uuid5
from fastapi import HTTPException
from sqlalchemy import func, select
from app.core.contracts.scene_comfy import ComfyRunSubmit
from app.models.directing import Sequence
from app.models.scene_comfy import SceneComfyBatch, SceneComfyProduction, SceneComfyWorkflow, SceneComfyPlan
from app.models.studio import Chapter, FileItem
from app.models.task import Task
from app.services.scene_comfy import configuration, production
from app.services.studio.files import require_available_file


async def require_chapter(db, project_id, chapter_id, *, lock=False):
    query = select(Chapter).where(Chapter.id == chapter_id, Chapter.project_id == project_id)
    chapter = await db.scalar(query.with_for_update() if lock else query)
    if chapter is None:
        raise HTTPException(404, '章节不属于当前项目或已不可用')
    return chapter


async def read_queue(db, project_id, chapter_id):
    await require_chapter(db, project_id, chapter_id)
    scenes = list(await db.scalars(select(Sequence).where(Sequence.chapter_id == chapter_id,
        Sequence.is_current.is_(True)).order_by(Sequence.position, Sequence.id)))
    identities = [scene.id for scene in scenes]
    configs = {row.sequence_id: row for row in await db.scalars(select(SceneComfyWorkflow)
        .where(SceneComfyWorkflow.sequence_id.in_(identities)))}
    states = {row.sequence_id: row for row in await db.scalars(select(SceneComfyProduction)
        .where(SceneComfyProduction.sequence_id.in_(identities)))}
    ranked = select(Task.id, func.row_number().over(partition_by=Task.target_id,
        order_by=(Task.created_at.desc(), Task.id.desc())).label('rank')).where(
        Task.kind == 'comfy_workflow', Task.project_id == project_id,
        Task.target_type == 'directing_sequence', Task.target_id.in_(identities)).subquery()
    latest = {task.target_id: task for task in await db.scalars(select(Task).join(ranked, ranked.c.id == Task.id).where(ranked.c.rank == 1))}
    active = {task.target_id: task for task in await db.scalars(select(Task).where(Task.kind == 'comfy_workflow',
        Task.target_type == 'directing_sequence', Task.target_id.in_(identities), Task.status.in_(['queued', 'running'])))}
    file_ids = {item['file_id'] for config in configs.values() for item in config.bindings}
    available = set(await db.scalars(select(FileItem.id).where(FileItem.id.in_(file_ids), FileItem.type == 'image',
        FileItem.deleted_at.is_(None), FileItem.delete_requested_at.is_(None))))
    rows = []
    for scene in scenes:
        plan = await db.get(SceneComfyPlan, scene.id)
        if plan and plan.canvas_id:
            from app.services.scene_comfy.shot_queue import read_shot_queue
            rows.extend(await read_shot_queue(db, project_id, chapter_id, scene))
            continue
        config, state = configs.get(scene.id), states.get(scene.id)
        task = active.get(scene.id) or latest.get(scene.id)
        readiness = ('unconfigured' if config is None or not config.prompt else
                     'missing_image' if any(item['file_id'] not in available for item in config.bindings) else 'ready')
        rows.append(dict(sequence_id=scene.id, title=scene.title, position=scene.position,
            revision=config.revision if config else 0, production_version=state.version if state else 0,
            completed=await production.is_completed(db, config, state), readiness=readiness,
            active_task_id=active[scene.id].id if scene.id in active else None, task_status=task.status if task else None,
            task_stage=task.stage if task else None, error=task.error_message if task else None))
    return rows


async def batch_decision(db, project_id, chapter_id, batch_id, item):
    await configuration.require_scene(db, project_id, chapter_id, item.sequence_id, editable=True)
    if item.shot_id:
        from app.services.scene_comfy.shot_queue import shot_batch_decision
        return await shot_batch_decision(db, project_id, chapter_id, batch_id, item)
    plan = await db.get(SceneComfyPlan, item.sequence_id, populate_existing=True)
    if plan and plan.canvas_id:
        return dict(sequence_id=item.sequence_id, decision='changed', detail='本场已按分镜制作，请刷新后选择镜头')
    return await legacy_batch_decision(db, project_id, chapter_id, batch_id, item)


async def legacy_batch_decision(db, project_id, chapter_id, batch_id, item):
    """Keep pre-storyboard scene receipts and admission behavior intact."""
    config = await db.get(SceneComfyWorkflow, item.sequence_id, populate_existing=True)
    state = await db.get(SceneComfyProduction, item.sequence_id, populate_existing=True)
    base = dict(sequence_id=item.sequence_id)
    if await production.is_completed(db, config, state):
        return dict(**base, decision='completed', detail='已完成，跳过')
    active = await production.active_task(db, item.sequence_id)
    if active:
        return dict(**base, decision='active', task_id=active.id, detail='已有任务，不重复提交')
    if (item.expected_revision != (config.revision if config else 0)
            or item.expected_production_version != (state.version if state else 0)):
        return dict(**base, decision='changed', detail='配置或标记已变化，请刷新后核对')
    if config is None or not config.prompt:
        return dict(**base, decision='not_ready', detail='尚未保存可执行工作流')
    try:
        for binding in config.bindings:
            await require_available_file(db, file_id=binding['file_id'], expected_type='image')
    except HTTPException:
        return dict(**base, decision='not_ready', detail='参考图片已不可用，请重新选图')
    request_id = uuid5(NAMESPACE_URL, f'comfy-batch:{chapter_id}:{batch_id}:{item.sequence_id}').hex
    accepted = await configuration.submit_run(db, project_id, chapter_id, item.sequence_id,
        ComfyRunSubmit(request_id=request_id, expected_revision=config.revision))
    return dict(**base, decision='queued', task_id=accepted.task_id)


async def submit_batch(db, project_id, chapter_id, body):
    # Serialize receipts at the chapter, and acquire scene locks in a stable order.
    await require_chapter(db, project_id, chapter_id, lock=True)
    # Optional shot fields must not change fingerprints of pre-shot receipts.
    fingerprint = sha256(json.dumps(body.model_dump(exclude_none=True), sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    receipt = await db.get(SceneComfyBatch, (chapter_id, body.request_id), populate_existing=True)
    if receipt:
        if receipt.request_hash != fingerprint:
            raise HTTPException(409, '该批次请求已用于其他内容，请核实原批次')
        return receipt.response
    items = {(item.sequence_id, item.shot_id): item for item in body.items}
    if len(items) != len(body.items):
        raise HTTPException(422, '同一批次不能重复选择制作单元')
    scene_ids = {item.sequence_id for item in body.items}
    scenes = list(await db.scalars(select(Sequence).where(Sequence.id.in_(scene_ids), Sequence.chapter_id == chapter_id,
        Sequence.is_current.is_(True)).order_by(Sequence.position, Sequence.id)))
    if len(scenes) != len(scene_ids):
        raise HTTPException(422, '请选择本章当前场次，历史场次不能进入队列')
    decisions = []
    from app.services.scene_comfy import plans
    for scene in scenes:
        await configuration.require_scene(db, project_id, chapter_id, scene.id, editable=True)
        _, _, document = await plans.adopted_canvas(db, project_id, scene.id, lock=True)
        from app.services.scene_comfy.shot_source import shot_cards
        order = {plans.execution_id(scene.id, document.id, card.id): index for index, card in enumerate(shot_cards(document))} if document else {}
        selected = [item for item in body.items if item.sequence_id == scene.id]
        for item in sorted(selected, key=lambda item, ordering=order: (ordering.get(item.shot_id, -1), item.shot_id or '')):
            decisions.append(await batch_decision(db, project_id, chapter_id, body.request_id, item))
    response = dict(request_id=body.request_id, items=decisions)
    db.add(SceneComfyBatch(chapter_id=chapter_id, request_id=body.request_id, request_hash=fingerprint, response=response))
    await db.flush()
    return response
