"""Shot queue projections and admission share the live adopted canvas."""
from uuid import NAMESPACE_URL, uuid5
from fastapi import HTTPException
from sqlalchemy import select
from app.core.contracts.scene_comfy import ComfyRunSubmit
from app.models.scene_comfy import ShotComfyWorkflow
from app.models.task import Task
from app.services.scene_comfy import plans, shots
from app.services.scene_comfy.shot_source import source_token, shot_cards
from app.services.studio.files import require_available_file


async def read_shot_queue(db, project_id, chapter_id, scene):
    result = await plans.read_plan(db, project_id, chapter_id, scene.id)
    if not result['available']:
        return [dict(sequence_id=scene.id, title=scene.title, position=scene.position, revision=0,
            production_version=0, completed=False, readiness='missing_canvas')]
    plan, _, document = await plans.adopted_canvas(db, project_id, scene.id)
    cards = {card.id: card for card in shot_cards(document)}
    rows = []
    for item in result['shots']:
        row = await db.get(ShotComfyWorkflow, item['id'])
        state = item['production']
        task = await db.scalar(select(Task).where(Task.kind == 'comfy_workflow', Task.target_type == 'directing_shot',
            Task.target_id == item['id']).order_by(Task.created_at.desc(), Task.id.desc()).limit(1))
        ready = 'unconfigured' if row is None or not row.prompt else 'sync_required' if item['sync_mode'] == 'pending' else 'ready'
        if ready == 'ready':
            try:
                for binding in row.bindings:
                    await require_available_file(db, file_id=binding['file_id'], expected_type='image')
            except HTTPException:
                ready = 'missing_image'
        rows.append(dict(sequence_id=scene.id, title=scene.title, position=scene.position, shot_id=item['id'],
            shot_name=item['name'], shot_position=item['position'], source_token=source_token(plan, document, cards[item['card_id']]),
            revision=row.revision if row else 0, production_version=state['version'], completed=state['completed'], readiness=ready,
            active_task_id=state['active_task_id'], task_status=state['active_task_status'] or (task.status if task else None),
            task_stage=task.stage if task else None, error=task.error_message if task else None))
    return rows


async def shot_batch_decision(db, project_id, chapter_id, batch_id, item):  # pylint: disable=too-many-return-statements
    base = dict(sequence_id=item.sequence_id, shot_id=item.shot_id)
    try:
        _, plan, document, card, row = await shots.context(db, project_id, chapter_id, item.sequence_id, item.shot_id, editable=True)
    except HTTPException as exc:
        if exc.status_code not in (404, 409):
            raise
        return dict(**base, decision='changed', detail='制作画布或镜头名单已变化')
    state = await shots.read_state(db, project_id, item.sequence_id, row, plan, document, card)
    if state['completed']:
        return dict(**base, decision='completed', detail='镜头已完成，跳过')
    if state['active_task_id']:
        return dict(**base, decision='active', task_id=state['active_task_id'], detail='本镜头已有任务')
    if (item.source_token != source_token(plan, document, card) or item.expected_revision != (row.revision if row else 0)
            or item.expected_production_version != state['version']):
        return dict(**base, decision='changed', detail='镜头或配置已变化，请刷新后核对')
    if row is None or not row.prompt or shots.sync_mode(row, plan, document, card) == 'pending':
        return dict(**base, decision='not_ready', detail='请先保存并确认镜头参数')
    try:
        for binding in row.bindings:
            await require_available_file(db, file_id=binding['file_id'], expected_type='image')
    except HTTPException:
        return dict(**base, decision='not_ready', detail='参考图片已不可用')
    request_id = uuid5(NAMESPACE_URL, f'comfy-shot-batch:{chapter_id}:{batch_id}:{item.shot_id}').hex
    accepted = await shots.submit_run(db, project_id, chapter_id, item.sequence_id, item.shot_id,
        ComfyRunSubmit(request_id=request_id, expected_revision=row.revision))
    return dict(**base, decision='queued', task_id=accepted['task_id'])
