"""Explicitly adopt a scene canvas; hand-authored cards use normal canvas saves."""
from uuid import NAMESPACE_URL, uuid5
from fastapi import HTTPException
from app.core.contracts.comfy_shots import ComfyPlanSelect, ComfyShotCreate
from app.core.contracts.directing.scene_canvas import SceneCanvasCreate
from app.models.scene_comfy import SceneComfyPlan, ShotComfyWorkflow
from app.schemas.generation_canvas import CanvasDocument, CanvasSave, ShotDesignCard
from app.services.directing.scene_canvas import SceneCanvasService
from app.services.generation_canvas.store import CanvasStore
from app.services.scene_comfy.configuration import require_scene
from app.services.scene_comfy.shot_source import shot_cards, source_values, digest


def execution_id(sequence_id, canvas_id, card_id):
    return uuid5(NAMESPACE_URL, f'comfy-shot:{sequence_id}:{canvas_id}:{card_id}').hex


async def adopted_canvas(db, project_id, sequence_id, *, lock=False):
    plan = await db.get(SceneComfyPlan, sequence_id, populate_existing=True)
    if not plan or not plan.canvas_id:
        return plan, None, None
    try:
        canvas = await CanvasStore(db, project_id).get(plan.canvas_id, lock=lock)
    except HTTPException as exc:
        if exc.status_code == 404:
            return plan, None, None
        raise
    if canvas.sequence_id != sequence_id:
        return plan, None, None
    document = CanvasDocument.model_validate(canvas.document)
    document._comfy_versions = canvas.comfy_source_versions or {}  # pylint: disable=protected-access
    return plan, canvas, document


async def read_plan(db, project_id, chapter_id, sequence_id):
    from app.services.scene_comfy import shots
    scene = await require_scene(db, project_id, chapter_id, sequence_id)
    available = await SceneCanvasService(db, project_id).read_canvases(chapter_id, sequence_id)
    choices = [dict(id=row.id, name=row.name) for row in available.canvases if row.can_open]
    plan, canvas, document = await adopted_canvas(db, project_id, sequence_id)
    result = dict(version=plan.version if plan else 0, canvas_id=plan.canvas_id if plan else None,
        canvas_revision=canvas.revision if canvas else None, editable=scene.is_current,
        available=not plan or not plan.canvas_id or canvas is not None, canvases=choices, shots=[], completed=0)
    if document:
        for position, card in enumerate(shot_cards(document)):
            identity = execution_id(sequence_id, canvas.id, card.id)
            row = await db.get(ShotComfyWorkflow, identity, populate_existing=True)
            state = await shots.read_state(db, project_id, sequence_id, row, plan, document, card)
            values = source_values(document, card)
            result['shots'].append(dict(id=identity, card_id=card.id, name=card.name or f'镜头 {position+1}',
                position=position, source_text=values['prompt'], duration_seconds=values['duration_seconds'],
                sync_mode=shots.sync_mode(row, plan, document, card), production=state))
            result['completed'] += int(state['completed'])
    return result


async def select_plan(db, project_id, chapter_id, sequence_id, body):
    await require_scene(db, project_id, chapter_id, sequence_id, editable=True)
    plan = await db.get(SceneComfyPlan, sequence_id, populate_existing=True)
    if (plan.version if plan else 0) != body.expected_version:
        raise HTTPException(409, '制作画布已在其他窗口变化，请刷新后核对')
    if body.canvas_id:
        available = await SceneCanvasService(db, project_id).read_canvases(chapter_id, sequence_id)
        if not any(row.id == body.canvas_id and row.can_open for row in available.canvases):
            raise HTTPException(422, '请选择本场已可打开的分镜画布')
        canvas = await CanvasStore(db, project_id).get(body.canvas_id, lock=True)
        if canvas.sequence_id != sequence_id:
            raise HTTPException(422, '分镜画布不属于本场')
    if plan is None:
        plan = SceneComfyPlan(sequence_id=sequence_id, version=0)
        db.add(plan)
    if plan.canvas_id != body.canvas_id:
        plan.canvas_id = body.canvas_id
        plan.version += 1
    await db.flush()
    return await read_plan(db, project_id, chapter_id, sequence_id)


async def mutate_shots(db, project_id, chapter_id, sequence_id, body, *, reorder=False, receipt_fields=None):
    await require_scene(db, project_id, chapter_id, sequence_id, editable=True)
    _, canvas, document = await adopted_canvas(db, project_id, sequence_id, lock=True)
    if not canvas:
        raise HTTPException(409, '请先选择本场制作画布')
    if canvas.id != body.expected_canvas_id:
        raise HTTPException(409, '采用的制作画布已变化，请刷新后核对')
    store = CanvasStore(db, project_id)
    command_hash = digest(dict(reorder=reorder, body=body.model_dump()))
    receipt = await store.save_receipt(canvas.id, body.request_id)
    if receipt:
        if receipt.get('comfy_command_hash') != command_hash:
            raise HTTPException(409, '该请求已用于其他镜头编辑，请刷新后核对')
        return await read_plan(db, project_id, chapter_id, sequence_id)
    if reorder:
        identities = [card.id for card in shot_cards(document)]
        if len(body.card_ids) != len(set(body.card_ids)) or set(body.card_ids) != set(identities):
            raise HTTPException(409, '镜头名单已变化，请刷新后排序')
        document.shot_order = body.card_ids
    else:
        card_id = uuid5(NAMESPACE_URL, f'comfy-manual-shot:{canvas.id}:{body.request_id}').hex
        field = lambda text: dict(text=text, state='fact' if text else 'empty', authorship='user')
        card = ShotDesignCard(id=card_id, name=body.name.strip(), shot_id=card_id,
            visible_result=field(body.description),
            estimated_duration=field(f'{body.duration_seconds:g} 秒' if body.duration_seconds else ''))
        if not card.name:
            raise HTTPException(422, '请输入镜头名称')
        document.cards.append(card)
    command = CanvasSave(request_id=body.request_id, expected_revision=body.expected_canvas_revision, document=document.model_dump())
    await store.save(canvas.id, command, receipt_fields={**(receipt_fields or {}), 'comfy_command_hash': command_hash})
    return await read_plan(db, project_id, chapter_id, sequence_id)


async def quick_add_shot(db, project_id, chapter_id, sequence_id, body):
    """Create/adopt/add in one transaction; replay never re-adopts an old plan."""
    service = SceneCanvasService(db, project_id)
    # Canvas creation locks chapter then scene. Acquire the same order even when
    # the request ultimately adds a card to an existing plan.
    await service._scene(chapter_id, sequence_id, lock=True)  # pylint: disable=protected-access
    await require_scene(db, project_id, chapter_id, sequence_id, editable=True)
    store = CanvasStore(db, project_id)
    identity = store.command_digest({'project': project_id, 'scene': sequence_id, 'request': body.request_id})
    canvas_id = body.expected_canvas_id or uuid5(NAMESPACE_URL, f'scene-blank-canvas:{identity}').hex
    command_hash = digest(body.model_dump())
    receipt = await store.save_receipt(canvas_id, body.request_id)
    if receipt:
        if receipt.get('comfy_quick_hash') != command_hash:
            raise HTTPException(409, '该请求已用于其他镜头编辑，请刷新后核对')
        return await read_plan(db, project_id, chapter_id, sequence_id)
    plan = await db.get(SceneComfyPlan, sequence_id, populate_existing=True)
    if (plan.version if plan else 0) != body.expected_plan_version or (plan.canvas_id if plan else None) != body.expected_canvas_id:
        raise HTTPException(409, '分镜方案已变化，请刷新镜头列表后重试')
    revision = body.expected_canvas_revision
    if not body.expected_canvas_id:
        try:
            canvas = await service.create_canvas(chapter_id, sequence_id, SceneCanvasCreate(request_id=body.request_id, name='手动分镜计划'))
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        await select_plan(db, project_id, chapter_id, sequence_id, ComfyPlanSelect(expected_version=body.expected_plan_version, canvas_id=canvas.id))
        revision = canvas.revision
    if revision is None:
        raise HTTPException(422, '请提供当前镜头列表修订')
    command = ComfyShotCreate(**body.model_dump(exclude={'expected_plan_version', 'expected_canvas_id', 'expected_canvas_revision'}),
        expected_canvas_id=canvas_id, expected_canvas_revision=revision)
    return await mutate_shots(db, project_id, chapter_id, sequence_id, command, receipt_fields={'comfy_quick_hash': command_hash})
