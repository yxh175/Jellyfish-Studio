"""Native workflows: scoped drafts, CAS, protected inputs, receipts and remote execution."""
from copy import deepcopy
import json
import httpx
import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from app.core import storage
from app.core.db import Base
from app.dependencies import get_db
from app.main import app
from app.models.directing import Sequence
from app.models.scene_comfy import SceneComfyWorkflow
from app.models.studio import Project, Chapter, FileItem, FileUsage, Character, CharacterImage
from app.models.task import Task, TaskInput, TaskOutput
from app.services.scene_comfy.execution import ComfyExecutor, artifacts_from_history
from app.services.task_service import TaskService

ROOT = '/api/v1/studio/projects/p/directing/chapters/c/sequences/'
PROMPT = {'1': {'class_type': 'EmptyImage', 'inputs': {'width': 64}}, '2': {'class_type': 'SaveImage', 'inputs': {'images': ['1', 0]}}}


def draft(revision=0, **extra):
    return dict(expected_revision=revision, name='本场工作流', workflow={'nodes': []}, prompt=deepcopy(PROMPT), **extra)


@pytest_asyncio.fixture
async def environment(monkeypatch):
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions.begin() as db:
        db.add(Project(id='p', name='测试项目', style='真人都市', visual_style='现实'))
        await db.flush()
        db.add(Chapter(id='c', project_id='p', index=1, title='本章', raw_text='甲乙'))
        await db.flush()
        for i, identity in enumerate(['a', 'b', 'history']):
            db.add(Sequence(id=identity, chapter_id='c', position=i, title=identity, source={}, source_text='原文'+identity, is_current=identity != 'history'))
    async def database():
        async with sessions() as db:
            try:
                yield db
                await db.commit()
            except Exception:
                await db.rollback()
                raise
    app.dependency_overrides[get_db] = database
    stored = {}
    async def upload(*, key, data, **_):
        stored[key] = data
    async def download(*, key):
        return stored.get(key, b'input')
    monkeypatch.setattr(storage, 'upload_file', upload)
    monkeypatch.setattr(storage, 'download_file', download)
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://test') as client:
            yield client, sessions, stored
    finally:
        app.dependency_overrides.pop(get_db, None)
        await engine.dispose()


@pytest.mark.asyncio
async def test_isolated_drafts_cas_and_scope(environment):
    client, _, _ = environment
    assert (await client.get(ROOT+'a/comfy')).json()['data']['revision'] == 0
    saved = await client.put(ROOT+'a/comfy', json=draft(notes='A 的说明'))
    assert saved.status_code == 200, saved.text
    assert saved.json()['data']['revision'] == 1
    assert (await client.get(ROOT+'b/comfy')).json()['data']['workflow'] is None
    assert (await client.put(ROOT+'a/comfy', json=draft())).status_code == 409
    assert (await client.put(ROOT+'a/comfy', json=draft(1))).json()['data']['revision'] == 2
    assert (await client.put(ROOT+'history/comfy', json=draft())).status_code == 409
    assert (await client.get(ROOT.replace('/projects/p/', '/projects/other/')+'a/comfy')).status_code == 404


@pytest.mark.asyncio
async def test_empty_plan_can_be_saved_without_becoming_a_run(environment):
    client, sessions, _ = environment
    body = draft(notes='先整理本场镜头意图')
    body['prompt'] = {}
    assert (await client.put(ROOT+'a/comfy', json=body)).status_code == 200
    assert (await client.post(ROOT+'a/comfy/runs', json={'request_id':'empty','expected_revision':1})).status_code == 422
    async with sessions() as db:
        assert not list(await db.scalars(select(Task)))


@pytest.mark.asyncio
async def test_receipt_is_immutable_and_idempotent(environment):
    client, sessions, _ = environment
    await client.put(ROOT+'a/comfy', json=draft())
    body = {'request_id': 'same-request', 'expected_revision': 1}
    first = (await client.post(ROOT+'a/comfy/runs', json=body)).json()['data']
    await client.put(ROOT+'a/comfy', json=draft(1))
    again = (await client.post(ROOT+'a/comfy/runs', json=body)).json()['data']
    assert first == again
    assert (await client.post(ROOT+'a/comfy/runs', json={**body, 'expected_revision': 2})).status_code == 409
    async with sessions() as db:
        task = await db.get(Task, first['task_id'])
        assert task.input_snapshot['revision'] == 1
        assert len(list(await db.scalars(select(Task)))) == 1


@pytest.mark.asyncio
async def test_binding_integrity_and_input_protection(environment):
    client, sessions, _ = environment
    async with sessions.begin() as db:
        db.add(FileItem(id='image', name='角色', type='image', storage_key='input.png', content_type='image/png'))
        await db.flush()
        db.add(FileUsage(file_id='image', project_id='p', usage_kind='api', source_ref='fixture'))
    body = draft(bindings=[{'file_id':'image','node_id':'3','input_name':'image','filename':'jellyfish-image.png'}])
    assert (await client.put(ROOT+'a/comfy', json=body)).status_code == 422
    body['prompt']['3'] = {'class_type':'LoadImage','inputs':{'image':'jellyfish-image.png'}}
    assert (await client.put(ROOT+'a/comfy', json=body)).status_code == 200
    await client.post(ROOT+'a/comfy/runs', json={'request_id':'input-run','expected_revision':1})
    async with sessions() as db:
        assert (await db.scalar(select(TaskInput))).file_id == 'image'
        assert await db.scalar(select(FileUsage.id).where(FileUsage.source_ref=='comfy-config:a'))
    await client.put(ROOT+'a/comfy', json=draft(1))
    async with sessions() as db:
        assert await db.scalar(select(FileUsage.id).where(FileUsage.source_ref=='comfy-config:a')) is None
        assert await db.scalar(select(TaskInput.file_id)) == 'image'


@pytest.mark.asyncio
async def test_imported_asset_membership_without_file_usage(environment):
    client, sessions, _ = environment
    async with sessions.begin() as db:
        db.add_all([FileItem(id='copy', name='导入副本', type='image', storage_key='copy.png'),
                    FileItem(id='other', name='其他项目', type='image', storage_key='other.png')])
        db.add(Character(id='role', project_id='p', name='主角'))
        await db.flush()
        db.add(CharacterImage(character_id='role', file_id='copy', view_angle='front'))
    body = draft(bindings=[{'file_id':'copy','node_id':'3','filename':'jellyfish-copy.png'}])
    body['prompt']['3'] = {'class_type':'LoadImage','inputs':{'image':'jellyfish-copy.png'}}
    assert (await client.put(ROOT+'a/comfy', json=body)).status_code == 200
    body['expected_revision'] = 1
    body['bindings'][0]['file_id'] = 'other'
    assert (await client.put(ROOT+'a/comfy', json=body)).status_code == 422


async def accepted_task(client, sessions):
    await client.put(ROOT+'a/comfy', json=draft())
    accepted = (await client.post(ROOT+'a/comfy/runs', json={'request_id':'run','expected_revision':1})).json()['data']
    async with sessions.begin() as db:
        await TaskService(db).claim(accepted['task_id'], worker_id='worker')
        return await db.get(Task, accepted['task_id'])


@pytest.mark.asyncio
async def test_executor_multi_output_and_restart_polling(environment):
    client, sessions, stored = environment
    task = await accepted_task(client, sessions)
    submissions = []
    def remote(request):
        if request.url.path == '/prompt':
            submissions.append(json.loads(request.content)); return httpx.Response(200, json={'prompt_id':'native-id'})
        if request.url.path == '/history/native-id':
            return httpx.Response(200, json={'native-id':{'status':{'completed':True,'status_str':'success'},'outputs':{
                '2':{'images':[{'filename':'one.png','type':'output'}]},
                '3':{'gifs':[{'filename':'two.mp4','subfolder':'clips','type':'output'}]},
                '4':{'images':[{'filename':'preview.png','type':'temp'}]},
            }}})
        return httpx.Response(200, content=b'media')
    async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
        executor = ComfyExecutor(sessions, http, 'worker')
        await executor.submit(task)
        async with sessions.begin() as db:
            await TaskService(db).interrupt_previous_workers(worker_id='restarted')
            task = await db.get(Task, task.id)
            assert task.status == 'running' and task.provider_task_id == 'native-id'
        await ComfyExecutor(sessions, http, 'restarted').poll(task)
    async with sessions() as db:
        completed = await db.get(Task, task.id)
        assert completed.status == 'succeeded'
        assert len(list(await db.scalars(select(TaskOutput)))) == 2
    assert len(stored) == 2 and len(submissions) == 1
    history = (await client.get(ROOT+'a/comfy/runs')).json()['data']
    assert {item['media_type'] for item in history[0]['artifacts']} == {'image','video'}


@pytest.mark.asyncio
async def test_unknown_submission_is_never_resent(environment):
    client, sessions, _ = environment
    task = await accepted_task(client, sessions)
    calls = []
    def remote(request):
        calls.append(request); raise httpx.ReadTimeout('response lost', request=request)
    async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
        executor = ComfyExecutor(sessions, http, 'worker')
        await executor.submit(task)
        async with sessions.begin() as db:
            await TaskService(db).interrupt_previous_workers(worker_id='restarted')
            task = await db.get(Task, task.id)
            assert task.stage == 'submission_unknown'
        await executor.submit(task)
    assert len(calls) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize('status,payload,expected', [
    (400, {'error': {'message': '缺少输出节点'}}, 'failed'),
    (503, {}, 'running'),
    (200, {}, 'running'),
])
async def test_submission_rejection_vs_ambiguous_response(environment, status, payload, expected):
    client, sessions, _ = environment
    task = await accepted_task(client, sessions)
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(status, json=payload))) as http:
        await ComfyExecutor(sessions, http, 'worker').submit(task)
    async with sessions() as db:
        row = await db.get(Task, task.id)
        assert row.status == expected
        if expected == 'failed':
            assert row.error_code == 'comfy_prompt_invalid' and '缺少输出节点' in row.error_message
        else:
            assert row.stage == 'submission_unknown' and row.provider_task_id is None


@pytest.mark.asyncio
async def test_native_execution_error_is_terminal_even_if_not_completed(environment):
    client, sessions, _ = environment
    task = await accepted_task(client, sessions)
    async with sessions.begin() as db:
        await TaskService(db).record_submission(task.id, provider_task_id='bad-id')
        task = await db.get(Task, task.id)
    def remote(_):
        return httpx.Response(200, json={'bad-id':{'status':{'completed':False,'status_str':'error','messages':[['execution_error',{'exception_message':'缺少模型'}]]}}})
    async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
        await ComfyExecutor(sessions,http,'worker').poll(task)
    async with sessions() as db:
        failed = await db.get(Task, task.id)
        assert failed.status == 'failed' and '缺少模型' in failed.error_message


def test_artifact_collection_rejects_preview_and_traversal():
    result = artifacts_from_history({'outputs':{'a':{'files':[{'filename':'a.mp4'}, {'filename':'a.mp4'}, {'filename':'x.png','type':'temp'}, {'filename':'bad.mp4','subfolder':'../secret'}]}}})
    assert len(result) == 1 and result[0]['filename'] == 'a.mp4'
