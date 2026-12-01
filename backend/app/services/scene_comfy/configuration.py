"""Scene ownership, isolated workflow drafts, input protection and task receipts."""
from copy import deepcopy
from fastapi import HTTPException
from sqlalchemy import delete, select
from app.config import settings
from app.core.contracts.scene_comfy import ComfyRunAccepted, ComfyWorkflowRead
from app.models.directing import Sequence
from app.models.scene_comfy import SceneComfySubmission, SceneComfyWorkflow, SceneComfyPlan
from app.models.studio import Chapter, FileItem, FileUsage
from app.models.task import Task, TaskOutput
from app.services.studio.files import require_available_file
from app.services.studio.entity_specs import entity_spec
from app.services.task_service import TaskService
from app.services.scene_comfy import production


async def require_scene(db, project_id, chapter_id, sequence_id, *, editable=False):
    """Lock the scene as the common serialization point for saves and submissions."""
    scene = await db.scalar(select(Sequence).join(Chapter, Chapter.id == Sequence.chapter_id).where(
        Sequence.id == sequence_id, Chapter.id == chapter_id, Chapter.project_id == project_id).with_for_update())
    if scene is None:
        raise HTTPException(404, '此场次不属于当前章节或已不可用')
    if editable and not scene.is_current:
        raise HTTPException(409, '历史场次仅可查看工作流和成果')
    return scene


async def read_configuration(db, project_id, chapter_id, sequence_id):
    scene = await require_scene(db, project_id, chapter_id, sequence_id)
    row = await db.get(SceneComfyWorkflow, sequence_id)
    if row is None:
        return ComfyWorkflowRead(sequence_id=sequence_id, name=scene.title, source_excerpt=scene.source_text, editable=scene.is_current,
            production=await production.read_production(db, project_id, sequence_id))
    return ComfyWorkflowRead(sequence_id=sequence_id, revision=row.revision, name=row.name, editor_url=row.editor_url,
        notes=row.notes, workflow=row.workflow, prompt=row.prompt, bindings=row.bindings, source_excerpt=row.source_excerpt,
        source_changed=row.source_excerpt != scene.source_text, editable=scene.is_current,
        production=await production.read_production(db, project_id, sequence_id, row))


async def project_owns_image(db, project_id, file_id):
    """Imported asset copies may have image membership without a FileUsage row."""
    if await db.scalar(select(FileUsage.id).where(FileUsage.file_id == file_id, FileUsage.project_id == project_id).limit(1)):
        return True
    for kind in ('character', 'scene', 'prop', 'costume', 'actor'):
        spec = entity_spec(kind)
        if await db.scalar(select(spec.image_model.id).join(spec.model,
                spec.model.id == getattr(spec.image_model, spec.id_field)).where(
                spec.image_model.file_id == file_id, spec.model.project_id == project_id).limit(1)):
            return True
    return False


async def save_configuration(db, project_id, chapter_id, sequence_id, body):
    scene = await require_scene(db, project_id, chapter_id, sequence_id, editable=True)
    row = await db.get(SceneComfyWorkflow, sequence_id, populate_existing=True)
    previous_fingerprint = production.input_fingerprint(row)
    if (row.revision if row else 0) != body.expected_revision:
        raise HTTPException(409, '本场配置已在其他窗口更新，请保留草稿并重新载入后核对')
    if not body.name.strip():
        raise HTTPException(422, '请输入工作流名称')
    await validate_bindings(db, project_id, body)
    values = dict(name=body.name.strip(), editor_url=body.editor_url, notes=body.notes,
        workflow=deepcopy(body.workflow), prompt=deepcopy(body.prompt),
        bindings=[binding.model_dump() for binding in body.bindings], source_excerpt=scene.source_text)
    if row is None:
        row = SceneComfyWorkflow(sequence_id=sequence_id, revision=1, **values)
        db.add(row)
    else:
        for field, value in values.items():
            setattr(row, field, value)
        row.revision += 1
    if previous_fingerprint != production.input_fingerprint(row):
        production.clear_completion(await production.state_for_write(db, sequence_id))
    await protect_bindings(db, project_id, chapter_id, f'comfy-config:{sequence_id}', body.bindings)
    await db.flush()
    return await read_configuration(db, project_id, chapter_id, sequence_id)


async def validate_bindings(db, project_id, body):
    """Native image bindings share the same ownership and input validation."""
    keys = set()
    for binding in body.bindings:
        key = (binding.node_id, binding.input_name)
        if key in keys:
            raise HTTPException(422, '同一图片输入不能重复绑定')
        keys.add(key)
        value = body.prompt.get(binding.node_id, {}).get('inputs', {}).get(binding.input_name)
        if value != binding.filename:
            raise HTTPException(422, '参考图片在工作流中已变化，请重新选用后保存')
        await require_available_file(db, file_id=binding.file_id, expected_type='image')
        if not await project_owns_image(db, project_id, binding.file_id):
            raise HTTPException(422, '请选择当前项目中的图片或资产')


async def protect_bindings(db, project_id, chapter_id, source_ref, bindings):
    """Keep imported reference files while the saved execution instance uses them."""
    await db.execute(delete(FileUsage).where(FileUsage.source_ref == source_ref, FileUsage.project_id == project_id))
    for file_id in {binding.file_id for binding in bindings}:
        db.add(FileUsage(file_id=file_id, project_id=project_id, chapter_id=chapter_id, usage_kind='api', source_ref=source_ref))


async def submit_run(db, project_id, chapter_id, sequence_id, body):
    scene = await require_scene(db, project_id, chapter_id, sequence_id)
    receipt = await db.get(SceneComfySubmission, (sequence_id, body.request_id))
    if receipt:
        if receipt.revision != body.expected_revision:
            raise HTTPException(409, '该请求已用于其他版本，请核实原任务')
        return ComfyRunAccepted(task_id=receipt.task_id, revision=receipt.revision)
    if not scene.is_current:
        raise HTTPException(409, '历史场次不能发起新任务')
    plan = await db.get(SceneComfyPlan, sequence_id, populate_existing=True)
    if plan and plan.canvas_id:
        raise HTTPException(409, '本场已采用分镜制作，请按镜头执行；也可切回原有整场配置')
    row = await db.get(SceneComfyWorkflow, sequence_id)
    if row is None or row.revision != body.expected_revision:
        raise HTTPException(409, '请先保存并核对本场工作流配置')
    if not row.prompt:
        raise HTTPException(422, '本场尚无执行节点，请先配置工作流再试跑')
    if await production.active_task(db, sequence_id):
        raise HTTPException(409, '本场已有排队或运行中的任务，请等待结束后再提交')
    for binding in row.bindings:
        await require_available_file(db, file_id=binding['file_id'], expected_type='image')
    state = await production.state_for_write(db, sequence_id)
    if await production.is_completed(db, row, state):
        production.clear_completion(state)
    snapshot = dict(comfy_url=settings.comfyui_url.rstrip('/'), name=row.name, revision=row.revision,
        input_fingerprint=production.input_fingerprint(row), generation_epoch=state.generation_epoch,
        chapter_id=chapter_id, workflow=row.workflow, prompt=row.prompt, bindings=row.bindings,
        source_excerpt=row.source_excerpt, notes=row.notes)
    task = await TaskService(db).submit(kind='comfy_workflow', snapshot=snapshot, title=f'ComfyUI · {scene.title}',
        target_type='directing_sequence', target_id=sequence_id, project_id=project_id, execution_mode='remote',
        queue_timeout_seconds=7 * 86400,
        inputs=[(f"comfy.{binding['node_id']}.{binding['input_name']}", index, binding['file_id']) for index, binding in enumerate(row.bindings)])
    db.add(SceneComfySubmission(sequence_id=sequence_id, request_id=body.request_id, revision=row.revision, task_id=task.id))
    await db.flush()
    return ComfyRunAccepted(task_id=task.id, revision=row.revision)


async def list_runs(db, project_id, chapter_id, sequence_id, *, target_type='directing_sequence', target_id=None):
    await require_scene(db, project_id, chapter_id, sequence_id)
    rows = list(await db.scalars(select(Task).where(Task.kind == 'comfy_workflow', Task.project_id == project_id,
        Task.target_type == target_type, Task.target_id == (target_id or sequence_id)).order_by(Task.created_at.desc(), Task.id.desc()).limit(50)))
    outputs = {}
    if rows:
        for task_id, file in (await db.execute(select(TaskOutput.task_id, FileItem).join(FileItem, FileItem.id == TaskOutput.file_id)
                .where(TaskOutput.task_id.in_([row.id for row in rows])).order_by(TaskOutput.ordinal))).all():
            outputs.setdefault(task_id, []).append(dict(file_id=file.id, name=file.name, media_type=file.type,
                available=file.deleted_at is None and file.delete_requested_at is None))
    return [dict(task_id=row.id, name=row.input_snapshot.get('name', ''), revision=row.input_snapshot.get('revision', 0),
        status=row.status, stage=row.stage, progress=row.progress, prompt_id=row.provider_task_id,
        created_at=row.created_at.isoformat(), error=row.error_message, artifacts=outputs.get(row.id, [])) for row in rows]
