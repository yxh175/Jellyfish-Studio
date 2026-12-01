"""Native ComfyUI I/O; all HTTP/storage operations run outside DB transactions."""
from copy import deepcopy
from pathlib import PurePosixPath
from uuid import NAMESPACE_URL, uuid5
import mimetypes
import httpx
from fastapi import HTTPException
from app.core import storage
from app.models.studio import FileItem, FileUsage
from app.models.task import TaskOutput
from app.services.task_service import TaskService, utcnow
from app.services.scene_comfy import production


def artifacts_from_history(history):
    """Collect all persisted media descriptors, including custom output-node lists."""
    found = []
    seen = set()

    def visit(value):
        if isinstance(value, list):
            for child in value:
                visit(child)
        elif isinstance(value, dict):
            filename = value.get('filename')
            if isinstance(filename, str) and value.get('type', 'output') == 'output':
                folder = str(value.get('subfolder', ''))
                path = PurePosixPath(filename)
                if path.name != filename or '..' in PurePosixPath(folder).parts:
                    return
                mime = mimetypes.guess_type(filename)[0] or ''
                if mime.split('/')[0] in {'image', 'video', 'audio'}:
                    key = (filename, folder)
                    if key not in seen:
                        seen.add(key)
                        found.append(dict(filename=filename, subfolder=folder, type='output', content_type=mime))
            else:
                for child in value.values():
                    visit(child)

    visit(history.get('outputs', {}))
    return found


class ComfyExecutor:
    """Use one persisted prompt_id; never resend an ambiguous workflow submission."""

    def __init__(self, sessions, client, worker_id):
        self.sessions = sessions
        self.client = client
        self.worker_id = worker_id

    async def submit(self, task):
        async with self.sessions.begin() as db:
            if await production.skip_completed_before_submission(db, task):
                await TaskService(db).request_cancel(task.id, reason='制作计划已变化或已完成，跳过排队任务')
                await TaskService(db).finish(task.id, cancelled=True)
                return
        snapshot = task.input_snapshot
        base = snapshot['comfy_url']
        graph = deepcopy(snapshot['prompt'])
        for binding in snapshot.get('bindings', []):
            async with self.sessions() as db:
                file = await db.get(FileItem, binding['file_id'])
                if file is None or file.deleted_at or file.delete_requested_at:
                    raise HTTPException(422, '参考图片已不可用')
                key, mime = file.storage_key, file.content_type
            content = await storage.download_file(key=key)
            # Only bridge-owned unique names are overwritten with the same immutable file.
            filename = binding['filename']
            if PurePosixPath(filename).name != filename or not filename.startswith('jellyfish-'):
                raise HTTPException(422, '图片绑定不是有效的场次上传文件，请重新选图')
            response = await self.client.post(base + '/upload/image', data={'overwrite': 'true'},
                files={'image': (filename, content, mime or 'image/png')})
            response.raise_for_status()
            if response.json().get('name') != filename:
                raise HTTPException(422, 'ComfyUI 未保留参考图片名称，请重新选图')
        async with self.sessions.begin() as db:
            if await production.skip_completed_before_submission(db, task):
                await TaskService(db).request_cancel(task.id, reason='制作计划已变化或已完成，跳过排队任务')
                await TaskService(db).finish(task.id, cancelled=True)
                return
            if not await TaskService(db).begin_provider_submission(task.id, worker_id=self.worker_id):
                return
        await self._send_prompt(task, graph, base)

    async def _send_prompt(self, task, graph, base):
        """Distinguish a connection never made from an uncertain accepted request."""
        snapshot = task.input_snapshot
        try:
            response = await self.client.post(base + '/prompt', json={'prompt': graph, 'client_id': f'jellyfish-{task.id}',
                'extra_data': {'extra_pnginfo': {'workflow': snapshot['workflow']}, 'jellyfish_task_id': task.id}})
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
            async with self.sessions.begin() as db:
                await TaskService(db).finish(task.id, error_code='comfy_unavailable', error='无法连接 ComfyUI，请确认执行地址与服务状态后重试')
            return
        except httpx.TransportError:
            async with self.sessions.begin() as db:
                await TaskService(db).mark_provider_submission_unknown(task.id)
            return
        if response.is_server_error or response.status_code == 408:
            async with self.sessions.begin() as db:
                await TaskService(db).mark_provider_submission_unknown(task.id)
            return
        if response.is_error:
            try:
                detail = response.json()
                message = (detail.get('error') or {}).get('message') or str(detail.get('node_errors') or '')
            except (ValueError, AttributeError):
                message = ''
            async with self.sessions.begin() as db:
                await TaskService(db).finish(task.id, error_code='comfy_prompt_invalid', error=('ComfyUI 工作流校验失败：' + message)[:2000])
            return
        try:
            identity = response.json().get('prompt_id')
        except ValueError:
            identity = None
        async with self.sessions.begin() as db:
            service = TaskService(db)
            if isinstance(identity, str) and identity.strip() and len(identity) <= 255:
                await service.record_submission(task.id, provider_task_id=identity)
            else:
                await service.mark_provider_submission_unknown(task.id)

    async def poll(self, task):
        if task.cancel_requested_at:
            # /interrupt is global and could cancel another user's native workflow.
            async with self.sessions.begin() as db:
                await TaskService(db).record_remote_cancel(task.id, 'unsupported')
                await TaskService(db).finish(task.id, cancelled=True)
            return
        base, identity = task.input_snapshot['comfy_url'], task.provider_task_id
        try:
            response = await self.client.get(f'{base}/history/{identity}')
            response.raise_for_status()
            history = response.json().get(identity)
        except (httpx.HTTPError, ValueError) as error:
            async with self.sessions.begin() as db:
                service = TaskService(db)
                if task.deadline_at and task.deadline_at <= utcnow():
                    await service.finish(task.id, error_code='comfy_tracking_timeout', error='ComfyUI 状态跟踪超时，请核对原任务')
                else:
                    await service.record_poll_result(task.id, error=f'ComfyUI 暂时不可连接（{type(error).__name__}）', next_poll_seconds=10)
            return
        if not history or not history.get('status', {}).get('completed') and history.get('status', {}).get('status_str') != 'error':
            async with self.sessions.begin() as db:
                service = TaskService(db)
                if task.deadline_at and task.deadline_at <= utcnow():
                    await service.finish(task.id, error_code='comfy_tracking_timeout', error='ComfyUI 执行超时，请核对原任务')
                else:
                    await service.record_poll_result(task.id, remote_status='running')
            return
        if history.get('status', {}).get('status_str') == 'error':
            messages = history.get('status', {}).get('messages', [])
            detail = next((item[1].get('exception_message', '') for item in reversed(messages)
                           if isinstance(item, list) and len(item) > 1 and item[0] == 'execution_error' and isinstance(item[1], dict)), '')
            async with self.sessions.begin() as db:
                await TaskService(db).finish(task.id, error_code='comfy_execution_failed', error=('ComfyUI 执行失败：' + detail)[:2000])
            return
        descriptors = artifacts_from_history(history)
        if not descriptors:
            raise HTTPException(422, '工作流已结束，但没有可归档的图片、视频或音频；请添加持久保存输出节点')
        async with self.sessions.begin() as db:
            await TaskService(db).record_poll_result(task.id, remote_status='succeeded')
        for ordinal, descriptor in enumerate(descriptors):
            async with self.sessions() as db:
                if await db.get(TaskOutput, (task.id, ordinal)):
                    continue
            response = await self.client.get(base + '/view', params={key: descriptor[key] for key in ('filename', 'subfolder', 'type')})
            response.raise_for_status()
            file_id = uuid5(NAMESPACE_URL, f'jellyfish-comfy:{task.id}:{ordinal}').hex
            key = f"files/{file_id}{PurePosixPath(descriptor['filename']).suffix.lower()}"
            await storage.upload_file(key=key, data=response.content, content_type=descriptor['content_type'])
            async with self.sessions.begin() as db:
                file = await db.get(FileItem, file_id)
                if file is None:
                    db.add(FileItem(id=file_id, name=descriptor['filename'], type=descriptor['content_type'].split('/')[0],
                        content_type=descriptor['content_type'], size_bytes=len(response.content), storage_key=key, tags=[]))
                    await db.flush()
                await TaskService(db).add_output(task.id, ordinal=ordinal, file_id=file_id)
                db.add(FileUsage(file_id=file_id, project_id=task.project_id, chapter_id=task.input_snapshot['chapter_id'],
                    usage_kind='api', source_ref=f'comfy-task:{task.id}'))
        async with self.sessions.begin() as db:
            # Same Sequence -> Task lock order as API submissions and manual marks.
            from app.models.directing import Sequence
            from sqlalchemy import select
            await db.scalar(select(Sequence).where(Sequence.id == task.input_snapshot.get('sequence_id', task.target_id)).with_for_update())
            finished = await TaskService(db).finish(task.id, result={'prompt_id': identity, 'artifact_count': len(descriptors)})
            await production.complete_task(db, finished)
