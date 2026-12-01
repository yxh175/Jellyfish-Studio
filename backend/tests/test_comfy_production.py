"""Completion must control queues without confusing runtime or input revisions."""
from copy import deepcopy
import httpx
import pytest
from sqlalchemy import select
from app.models.scene_comfy import SceneComfyProduction
from app.models.studio import Actor, Character, FileItem
from app.models.task import Task
from app.services.scene_comfy import production
from app.services.scene_comfy.execution import ComfyExecutor
from app.services.task_service import TaskService
from tests.test_scene_comfy import environment, draft, accepted_task, ROOT  # noqa: F401

CHAPTER = ROOT.rsplit('/sequences/', 1)[0] + '/comfy/queue'


async def mark(client, sequence='a', completed=True):
    config = (await client.get(ROOT+sequence+'/comfy')).json()['data']
    response = await client.put(ROOT+sequence+'/comfy/production', json={
        'expected_revision':config['revision'], 'expected_version':config['production']['version'], 'completed':completed})
    assert response.status_code == 200, response.text
    return response.json()['data']


async def selection(client, identities=('a','b')):
    rows = (await client.get(CHAPTER)).json()['data']
    return [{'sequence_id':row['sequence_id'], 'expected_revision':row['revision'],
             'expected_production_version':row['production_version']} for row in rows if row['sequence_id'] in identities]


async def finish_output(sessions, task_id):
    async with sessions.begin() as db:
        db.add(FileItem(id='out-'+task_id, name='成果', type='video', storage_key='out.mp4'))
        await db.flush()
        await TaskService(db).add_output(task_id, ordinal=0, file_id='out-'+task_id)
        task = await TaskService(db).finish(task_id)
        await production.complete_task(db, task)


@pytest.mark.asyncio
async def test_completion_tracks_generation_inputs_not_names_notes_or_layout(environment):
    client, sessions, _ = environment
    task = await accepted_task(client, sessions)
    await finish_output(sessions, task.id)
    config = (await client.get(ROOT+'a/comfy')).json()['data']
    assert config['production']['completed']
    async with sessions.begin() as db:
        await production.complete_task(db, await db.get(Task, task.id))
    assert (await client.get(ROOT+'a/comfy/production')).json()['data']['version'] == config['production']['version']
    body = draft(1, notes='只改备注')
    body['name'] = '改名'
    body['workflow'] = {'nodes':[{'id':1, 'pos':[200,400]}]}
    body['prompt']['1']['_meta'] = {'title':'节点改名'}
    assert (await client.put(ROOT+'a/comfy',json=body)).json()['data']['production']['completed']
    body['expected_revision'] = 2
    body['prompt']['1']['inputs']['width'] = 128
    assert not (await client.put(ROOT+'a/comfy',json=body)).json()['data']['production']['completed']


@pytest.mark.asyncio
async def test_late_old_task_cannot_complete_changed_or_reverted_inputs(environment):
    client, sessions, _ = environment
    task = await accepted_task(client, sessions)
    body = draft(1)
    body['prompt']['1']['inputs']['width'] = 128
    await client.put(ROOT+'a/comfy', json=body)
    await client.put(ROOT+'a/comfy', json=draft(2))
    await finish_output(sessions, task.id)
    assert not (await client.get(ROOT+'a/comfy/production')).json()['data']['completed']


@pytest.mark.asyncio
async def test_manual_reset_overrides_late_success(environment):
    client, sessions, _ = environment
    task = await accepted_task(client,sessions)
    await mark(client, completed=False)
    await finish_output(sessions, task.id)
    assert not (await client.get(ROOT+'a/comfy/production')).json()['data']['completed']


@pytest.mark.asyncio
async def test_missing_archived_output_is_not_completed(environment):
    client, sessions, _ = environment
    task = await accepted_task(client,sessions)
    await finish_output(sessions,task.id)
    async with sessions.begin() as db:
        file = await db.get(FileItem,'out-'+task.id)
        from app.services.task_service import utcnow
        file.delete_requested_at = utcnow()
    assert not (await client.get(ROOT+'a/comfy/production')).json()['data']['completed']


@pytest.mark.asyncio
async def test_completion_cas_scope_and_historical_protection(environment):
    client, _, _ = environment
    result = await mark(client)
    assert result['completed']
    body = {'expected_revision':0,'expected_version':0,'completed':False}
    assert (await client.put(ROOT+'a/comfy/production',json=body)).status_code == 409
    assert (await client.put(ROOT+'history/comfy/production',json=body)).status_code == 409
    assert (await client.put(ROOT.replace('/projects/p/','/projects/other/')+'a/comfy/production',json=body)).status_code == 404


@pytest.mark.asyncio
async def test_batch_skips_completed_and_active_and_has_durable_receipt(environment):
    client, sessions, _ = environment
    await client.put(ROOT+'a/comfy',json=draft())
    await client.put(ROOT+'b/comfy',json=draft())
    await mark(client,'a')
    body = {'request_id':'batch-one','items':await selection(client)}
    response = await client.post(CHAPTER,json=body)
    assert response.status_code == 200,response.text
    first = response.json()['data']
    assert [row['decision'] for row in first['items']] == ['completed','queued']
    again = (await client.post(CHAPTER,json=body)).json()['data']
    assert first == again
    other = (await client.post(CHAPTER,json={**body,'request_id':'batch-two'})).json()['data']
    assert [row['decision'] for row in other['items']] == ['completed','active']
    changed = deepcopy(body); changed['items'].pop()
    assert (await client.post(CHAPTER,json=changed)).status_code == 409
    async with sessions() as db:
        assert len(list(await db.scalars(select(Task)))) == 1


@pytest.mark.asyncio
async def test_batch_reports_stale_unprepared_and_invalid_scenes(environment):
    client, sessions, _ = environment
    await client.put(ROOT+'a/comfy',json=draft())
    items = await selection(client)
    await client.put(ROOT+'a/comfy',json=draft(1,notes='新配置版本'))
    result = (await client.post(CHAPTER,json={'request_id':'stale','items':items})).json()['data']
    assert [row['decision'] for row in result['items']] == ['changed','not_ready']
    invalid = {'sequence_id':'history','expected_revision':0,'expected_production_version':0}
    assert (await client.post(CHAPTER,json={'request_id':'invalid','items':[invalid]})).status_code == 422
    assert (await client.post(CHAPTER.replace('/projects/p/','/projects/other/'),json={'request_id':'wrong','items':items})).status_code == 404
    async with sessions() as db:
        assert not list(await db.scalars(select(Task)))


@pytest.mark.asyncio
async def test_single_run_is_not_duplicated_and_explicit_rerun_resets_done(environment):
    client, sessions, _ = environment
    await client.put(ROOT+'a/comfy',json=draft())
    await mark(client)
    body = {'request_id':'run','expected_revision':1}
    first = await client.post(ROOT+'a/comfy/runs',json=body)
    assert first.status_code == 200,first.text
    assert not (await client.get(ROOT+'a/comfy/production')).json()['data']['completed']
    assert (await client.post(ROOT+'a/comfy/runs',json=body)).json() == first.json()
    assert (await client.post(ROOT+'a/comfy/runs',json={**body,'request_id':'other'})).status_code == 409
    async with sessions() as db:
        assert len(list(await db.scalars(select(Task)))) == 1


@pytest.mark.asyncio
async def test_manual_completion_skips_queued_work_before_any_comfy_call(environment):
    client, sessions, _ = environment
    task = await accepted_task(client,sessions)
    await mark(client)
    calls = []
    def remote(request):
        calls.append(request)
        return httpx.Response(200,json={})
    async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
        await ComfyExecutor(sessions,http,'worker').submit(task)
    assert not calls
    async with sessions() as db:
        assert (await db.get(Task,task.id)).status == 'cancelled'


@pytest.mark.asyncio
async def test_connection_failure_can_finish_without_blocking_the_next_scene(environment):
    client, sessions, _ = environment
    task = await accepted_task(client,sessions)
    def remote(request):
        raise httpx.ConnectError('unavailable',request=request)
    async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
        await ComfyExecutor(sessions,http,'worker').submit(task)
    async with sessions() as db:
        row = await db.get(Task,task.id)
        assert row.status == 'failed' and row.error_code == 'comfy_unavailable'
    rows = (await client.get(CHAPTER)).json()['data']
    assert rows[0]['task_status'] == 'failed' and rows[0]['error']
    assert not rows[0]['completed'] and not rows[0]['active_task_id']


@pytest.mark.asyncio
async def test_scene_assets_are_scoped_and_do_not_invalidate_completion(environment):
    client, sessions, _ = environment
    async with sessions.begin() as db:
        db.add(Character(id='hero',project_id='p',name='主角'))
        db.add(Actor(id='library',project_id=None,name='库中演员'))
    before = await mark(client)
    body = {'expected_version':before['version'],'assets':[{'kind':'character','entity_id':'hero'}]}
    response = await client.put(ROOT+'a/comfy/assets',json=body)
    assert response.status_code == 200,response.text
    result = response.json()['data']
    assert result['completed'] and result['assets'][0]['name'] == '主角'
    assert (await client.get(ROOT+'b/comfy/production')).json()['data']['assets'] == []
    assert (await client.put(ROOT+'a/comfy/assets',json=body)).status_code == 409
    body['expected_version'] = result['version']
    body['assets'][0]['entity_id'] = 'library'
    body['assets'][0]['kind'] = 'actor'
    assert (await client.put(ROOT+'a/comfy/assets',json=body)).status_code == 422
    assert (await client.put(ROOT+'history/comfy/assets',json=body)).status_code == 409
