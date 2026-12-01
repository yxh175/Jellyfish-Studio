"""Manual shot plans, source epochs, native mapping and selective queues."""
from copy import deepcopy
from hashlib import sha256
import json
import pytest
from sqlalchemy import select
from app.core.contracts.generation_canvas import ReferenceDesignField
from app.models.generation_canvas import GenerationCanvas
from app.models.directing import Sequence
from app.models.task import Task
from app.models.scene_comfy import SceneComfyBatch
from app.schemas.generation_canvas import CanvasDocument, CanvasSave, ShotDesignCard
from app.services.generation_canvas.store import CanvasStore
from app.services.scene_comfy import production
from app.services.scene_comfy.shot_source import source_values
from app.services.task_service import TaskService
from tests.test_scene_comfy import environment, draft, ROOT  # noqa: F401

BASE = ROOT + 'a/comfy'
QUEUE = ROOT.rsplit('/sequences/', 1)[0] + '/comfy/queue'


def test_inactive_or_ambiguous_duration_does_not_become_an_execution_value():
    card = ShotDesignCard(id='a', name='镜头', estimated_duration=ReferenceDesignField(text='4 秒', state='not_applicable'))
    document = CanvasDocument(id='canvas', name='test', cards=[card])
    assert source_values(document, card)['duration_seconds'] is None
    card.estimated_duration = ReferenceDesignField(text='3-5 秒', state='fact')
    assert source_values(document, card)['duration_seconds'] is None


async def manual_plan(client, sessions, *, identity='canvas', sequence='a'):
    async with sessions.begin() as db:
        for scene in await db.scalars(select(Sequence)):
            scene.source = dict(kind='chapter', reference='c', version=sha256('甲乙'.encode()).hexdigest())
        document = CanvasDocument(id=identity, project_id='p', name='手动分镜', cards=[
            ShotDesignCard(id='shot-a', name='回家', visible_result=ReferenceDesignField(text='推门回家', state='fact', authorship='user'),
                estimated_duration=ReferenceDesignField(text='3 秒', state='fact', authorship='user')),
            ShotDesignCard(id='shot-b', name='争吵', visible_result=ReferenceDesignField(text='两人争吵', state='fact', authorship='user'))])
        db.add(GenerationCanvas(id=identity, project_id='p', kind='scene', sequence_id=sequence, revision=0,
            document=document.model_dump(), card_types={card.id: card.type for card in document.cards}))
    response = await client.put(ROOT+sequence+'/comfy/plan', json={'expected_version':0, 'canvas_id':identity})
    assert response.status_code == 200, response.text
    return response.json()['data']


async def save_shot(client, shot, *, revision=0, mode='synced', **extra):
    url = BASE+'/shots/'+shot['id']
    current = (await client.get(url)).json()['data']
    body = draft(revision)
    body['prompt']['2']['inputs']['filename_prefix'] = current['source_excerpt'] if mode == 'synced' else '原生自定'
    body.update(source_token=current['source_token'], sync_mode=mode, parameter_bindings=[
        dict(source='prompt', node_id='2', input_name='filename_prefix', class_type='SaveImage')])
    body.update(extra)
    response = await client.put(url, json=body)
    assert response.status_code == 200, response.text
    return response.json()['data']


async def edit_canvas(sessions, text, *, request='edit', order=None):
    async with sessions.begin() as db:
        row = await db.get(GenerationCanvas, 'canvas')
        document = CanvasDocument.model_validate(row.document)
        document.cards[0].visible_result.text = text
        if order is not None:
            document.shot_order = order
        await CanvasStore(db, 'p').save('canvas', CanvasSave(request_id=request, expected_revision=row.revision, document=document.model_dump()))


@pytest.mark.asyncio
async def test_manual_cards_without_ai_are_authoritative_and_configs_isolated(environment):
    client, sessions, _ = environment
    plan = await manual_plan(client, sessions)
    assert [shot['name'] for shot in plan['shots']] == ['回家', '争吵']
    assert plan['shots'][0]['duration_seconds'] == 3
    a = await save_shot(client, plan['shots'][0])
    b = (await client.get(BASE+'/shots/'+plan['shots'][1]['id'])).json()['data']
    assert a['revision'] == 1 and a['sync_mode'] == 'synced'
    assert b['revision'] == 0 and b['workflow'] is None
    assert (await client.get(BASE)).json()['data']['revision'] == 0
    assert (await client.get(ROOT+'b/comfy/shots/'+a['shot_id'])).status_code == 409
    assert (await client.put(ROOT+'history/comfy/plan', json={'expected_version':0,'canvas_id':'canvas'})).status_code == 409
    assert (await client.put(ROOT+'b/comfy/plan', json={'expected_version':0,'canvas_id':'canvas'})).status_code == 422


@pytest.mark.asyncio
async def test_source_changes_require_explicit_sync_and_override(environment):
    client, sessions, _ = environment
    shot = (await manual_plan(client, sessions))['shots'][0]
    config = await save_shot(client, shot)
    await edit_canvas(sessions, '换了动作')
    current = (await client.get(BASE+'/shots/'+shot['id'])).json()['data']
    assert current['sync_mode'] == 'pending' and current['source_token'] != config['source_token']
    assert (await client.post(BASE+'/shots/'+shot['id']+'/runs', json={'request_id':'stale','expected_revision':1})).status_code == 409
    overridden = await save_shot(client, shot, revision=1, mode='override')
    assert overridden['sync_mode'] == 'override'
    response = await client.post(BASE+'/shots/'+shot['id']+'/runs', json={'request_id':'override','expected_revision':2})
    assert response.status_code == 200, response.text


@pytest.mark.asyncio
async def test_mapping_rejects_wrong_value_removed_node_and_stale_source(environment):
    client, sessions, _ = environment
    shot = (await manual_plan(client, sessions))['shots'][0]
    config = await save_shot(client, shot)
    body = draft(1)
    body.update(source_token=config['source_token'], sync_mode='synced', parameter_bindings=[
        dict(source='prompt', node_id='1', input_name='width', class_type='WrongClass')])
    assert (await client.put(BASE+'/shots/'+shot['id'], json=body)).status_code == 422
    body['parameter_bindings'] = [dict(source='prompt',node_id='2',input_name='filename_prefix',class_type='SaveImage')]
    body['prompt']['2']['inputs']['filename_prefix'] = '不一致'
    assert (await client.put(BASE+'/shots/'+shot['id'], json=body)).status_code == 409
    await edit_canvas(sessions, '另一动作')
    body['sync_mode'] = 'override'
    assert (await client.put(BASE+'/shots/'+shot['id'], json=body)).status_code == 409


@pytest.mark.asyncio
async def test_source_epoch_prevents_late_a_b_a_completion_and_dispatch(environment):
    client, sessions, _ = environment
    shot = (await manual_plan(client, sessions))['shots'][0]
    await save_shot(client, shot)
    url = BASE+'/shots/'+shot['id']+'/runs'
    body = dict(request_id='once', expected_revision=1)
    response = await client.post(url,json=body)
    assert response.status_code == 200, response.text
    task_id = response.json()['data']['task_id']
    assert (await client.post(url,json=body)).json()['data']['task_id'] == task_id
    await edit_canvas(sessions, 'B',request='B')
    await edit_canvas(sessions, '推门回家',request='A')
    async with sessions.begin() as db:
        task = await db.get(Task, task_id)
        assert await production.skip_completed_before_submission(db, task)
        await TaskService(db).claim(task_id, worker_id='late-worker')
        await TaskService(db).finish(task_id)
        await production.complete_task(db, task)
    result = (await client.get(BASE+'/shots/'+shot['id'])).json()['data']
    assert not result['production']['completed'] and result['sync_mode'] == 'pending'


@pytest.mark.asyncio
async def test_reorder_preserves_completion_and_batch_skips_individual_shots(environment):
    client, sessions, _ = environment
    plan = await manual_plan(client,sessions)
    a,b = plan['shots']
    config = await save_shot(client,a)
    await save_shot(client,b,mode='override')
    response = await client.put(BASE+'/shots/'+a['id']+'/production',json={
        'expected_revision':1,'expected_version':config['production']['version'],'completed':True})
    assert response.status_code == 200, response.text
    ordered = await client.put(BASE+'/plan/order',json={'request_id':'order','expected_canvas_id':'canvas','expected_canvas_revision':0,'card_ids':['shot-b','shot-a']})
    assert ordered.status_code == 200, ordered.text
    assert [shot['id'] for shot in ordered.json()['data']['shots']] == [b['id'], a['id']]
    assert ordered.json()['data']['completed'] == 1
    rows = (await client.get(QUEUE)).json()['data']
    items = [dict(sequence_id=row['sequence_id'],shot_id=row['shot_id'],source_token=row['source_token'],
        expected_revision=row['revision'],expected_production_version=row['production_version']) for row in rows if row.get('shot_id')]
    submitted = await client.post(QUEUE,json={'request_id':'batch','items':items})
    assert submitted.status_code == 200, submitted.text
    assert [item['decision'] for item in submitted.json()['data']['items']] == ['queued','completed']
    assert (await client.post(QUEUE,json={'request_id':'batch','items':items})).json() == submitted.json()


@pytest.mark.asyncio
async def test_manual_add_uses_normal_cas_and_durable_command_receipt(environment):
    client,sessions,_ = environment
    await manual_plan(client,sessions)
    body = dict(request_id='add',expected_canvas_id='canvas',expected_canvas_revision=0,name='新镜头',description='手动动作',duration_seconds=4)
    result = await client.post(BASE+'/plan/shots',json=body)
    assert result.status_code == 200,result.text
    assert len(result.json()['data']['shots']) == 3
    assert len((await client.post(BASE+'/plan/shots',json=body)).json()['data']['shots']) == 3
    changed = deepcopy(body); changed['name'] = '另一镜头'
    assert (await client.post(BASE+'/plan/shots',json=changed)).status_code == 409
    changed['request_id'] = 'new'
    assert (await client.post(BASE+'/plan/shots',json=changed)).status_code == 409


@pytest.mark.asyncio
async def test_adoption_change_rejects_wrong_canvas_edit_and_old_scene_dispatch(environment):
    client, sessions, _ = environment
    await client.put(BASE, json=draft())
    submitted = await client.post(BASE+'/runs', json={'request_id':'legacy','expected_revision':1})
    task_id = submitted.json()['data']['task_id']
    await manual_plan(client, sessions)
    assert (await client.post(BASE+'/runs',json={'request_id':'legacy','expected_revision':1})).json()['data']['task_id'] == task_id
    assert (await client.post(BASE+'/runs',json={'request_id':'new-legacy','expected_revision':1})).status_code == 409
    async with sessions.begin() as db:
        assert await production.skip_completed_before_submission(db, await db.get(Task, task_id))
    response = await client.post(BASE+'/plan/shots',json=dict(request_id='wrong',expected_canvas_id='other-canvas',expected_canvas_revision=0,name='wrong'))
    assert response.status_code == 409
    assert len((await client.get(BASE+'/plan')).json()['data']['shots']) == 2


@pytest.mark.asyncio
async def test_pre_shot_batch_receipt_replays_without_creating_tasks(environment):
    client, sessions, _ = environment
    body = dict(request_id='previous-version', items=[dict(sequence_id='a', expected_revision=0, expected_production_version=0)])
    original = dict(request_id=body['request_id'], items=[dict(sequence_id='a', decision='not_ready', detail='原回执')])
    fingerprint = sha256(json.dumps(body, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    async with sessions.begin() as db:
        db.add(SceneComfyBatch(chapter_id='c', request_id=body['request_id'], request_hash=fingerprint, response=original))
    result = await client.post(QUEUE, json=body)
    assert result.status_code == 200, result.text
    assert result.json()['data']['items'][0]['detail'] == '原回执'
    async with sessions() as db:
        assert not list(await db.scalars(select(Task)))


@pytest.mark.asyncio
async def test_quick_add_initializes_once_and_replay_does_not_re_adopt(environment):
    client, sessions, _ = environment
    async with sessions.begin() as db:
        scene = await db.get(Sequence, 'a')
        scene.source = dict(kind='chapter', reference='c', version=sha256('甲乙'.encode()).hexdigest())
    body = dict(request_id='first', expected_plan_version=0, name='推门', description='主角推门', duration_seconds=3)
    first = await client.post(BASE+'/plan/quick-shots', json=body)
    assert first.status_code == 200, first.text
    plan = first.json()['data']
    assert len(plan['shots']) == 1 and '主角推门' in plan['shots'][0]['source_text']
    assert (await client.post(BASE+'/plan/quick-shots', json=body)).json() == first.json()
    assert (await client.post(BASE+'/plan/quick-shots', json={**body, 'name':'另一个'})).status_code == 409
    assert (await client.post(BASE+'/plan/quick-shots', json={**body, 'request_id':'stale'})).status_code == 409
    selected = await client.put(BASE+'/plan', json=dict(expected_version=plan['version'], canvas_id=None))
    assert selected.status_code == 200
    replay = await client.post(BASE+'/plan/quick-shots', json=body)
    assert replay.status_code == 200 and replay.json()['data']['canvas_id'] is None
    async with sessions() as db:
        assert len(list(await db.scalars(select(GenerationCanvas)))) == 1


@pytest.mark.asyncio
async def test_quick_add_existing_plan_checks_revision_and_history(environment):
    client, sessions, _ = environment
    plan = await manual_plan(client, sessions)
    body = dict(request_id='quick', expected_plan_version=plan['version'], expected_canvas_id=plan['canvas_id'],
        expected_canvas_revision=plan['canvas_revision'], name='第三镜头')
    result = await client.post(BASE+'/plan/quick-shots', json=body)
    assert result.status_code == 200, result.text
    assert len(result.json()['data']['shots']) == 3
    stale = await client.post(BASE+'/plan/quick-shots', json={**body, 'request_id':'stale'})
    assert stale.status_code == 409
    assert (await client.post(ROOT+'history/comfy/plan/quick-shots', json=body)).status_code == 409


@pytest.mark.asyncio
async def test_quick_add_rejects_missing_source_and_rolls_back_blank_shot(environment):
    client, sessions, _ = environment
    body = dict(request_id='invalid', expected_plan_version=0, name=' ')
    assert (await client.post(BASE+'/plan/quick-shots', json=body)).status_code == 422
    async with sessions.begin() as db:
        scene = await db.get(Sequence, 'a')
        scene.source = dict(kind='chapter', reference='c', version=sha256('甲乙'.encode()).hexdigest())
    assert (await client.post(BASE+'/plan/quick-shots', json=body)).status_code == 422
    async with sessions() as db:
        assert not list(await db.scalars(select(GenerationCanvas)))
