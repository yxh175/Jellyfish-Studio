"""Jellyfish-Studio: native workflow configuration and execution contracts."""
from typing import Any, Literal
from urllib.parse import urlsplit
from pydantic import BaseModel, ConfigDict, Field, field_validator


class ComfyBinding(BaseModel):
    model_config = ConfigDict(extra='forbid')
    file_id: str = Field(min_length=1, max_length=64)
    node_id: str = Field(min_length=1, max_length=128)
    input_name: str = Field(default='image', min_length=1, max_length=128)
    filename: str = Field(min_length=1, max_length=1024)
    label: str = Field(default='', max_length=255)


class ComfyWorkflowSave(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_revision: int = Field(ge=0)
    name: str = Field(min_length=1, max_length=255)
    editor_url: str = Field(default='http://127.0.0.1:8188', max_length=512)
    notes: str = Field(default='', max_length=20000)
    workflow: dict[str, Any]
    prompt: dict[str, Any]
    bindings: list[ComfyBinding] = Field(default_factory=list, max_length=100)

    @field_validator('editor_url')
    @classmethod
    def editor_origin(cls, value):
        parsed = urlsplit(value)
        if parsed.scheme not in {'http', 'https'} or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError('请填写不含凭据的 ComfyUI 地址')
        if parsed.query or parsed.fragment:
            raise ValueError('请填写不含凭据、查询参数或片段的 ComfyUI 地址')
        return value.rstrip('/')

    @field_validator('workflow')
    @classmethod
    def editor_graph(cls, value):
        if not isinstance(value.get('nodes'), list):
            raise ValueError('请从原生编辑器保存有效工作流')
        return value

    @field_validator('prompt')
    @classmethod
    def executable_graph(cls, value):
        if any(not isinstance(node, dict) or not isinstance(node.get('class_type'), str) or not isinstance(node.get('inputs'), dict) for node in value.values()):
            raise ValueError('工作流没有有效执行节点，请检查原生编辑器')
        return value


class ComfySceneAsset(BaseModel):
    model_config = ConfigDict(extra='forbid')
    kind: Literal['character', 'scene', 'prop', 'costume', 'actor']
    entity_id: str = Field(min_length=1, max_length=64)


class ComfySceneAssetRead(ComfySceneAsset):
    name: str
    available: bool


class ComfyProductionRead(BaseModel):
    version: int = 0
    workflow_revision: int = 0
    completed: bool = False
    completed_at: str | None = None
    completed_task_id: str | None = None
    active_task_id: str | None = None
    active_task_status: str | None = None
    assets: list[ComfySceneAssetRead] = Field(default_factory=list)


class ComfyCompletionUpdate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_revision: int = Field(ge=0)
    expected_version: int = Field(ge=0)
    completed: bool


class ComfyAssetsUpdate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_version: int = Field(ge=0)
    assets: list[ComfySceneAsset] = Field(max_length=100)


class ComfyWorkflowRead(BaseModel):
    sequence_id: str
    revision: int = 0
    name: str = ''
    editor_url: str = 'http://127.0.0.1:8188'
    notes: str = ''
    workflow: dict[str, Any] | None = None
    prompt: dict[str, Any] | None = None
    bindings: list[ComfyBinding] = Field(default_factory=list)
    source_excerpt: str = ''
    source_changed: bool = False
    editable: bool = True
    production: ComfyProductionRead = Field(default_factory=ComfyProductionRead)


class ComfyRunSubmit(BaseModel):
    model_config = ConfigDict(extra='forbid')
    request_id: str = Field(min_length=1, max_length=64)
    expected_revision: int = Field(gt=0)


class ComfyRunAccepted(BaseModel):
    task_id: str
    revision: int


class ComfyArtifact(BaseModel):
    file_id: str
    name: str
    media_type: str
    available: bool


class ComfyRunRead(BaseModel):
    task_id: str
    name: str
    revision: int
    status: str
    stage: str
    progress: int | None = None
    prompt_id: str | None = None
    created_at: str
    error: str | None = None
    artifacts: list[ComfyArtifact] = Field(default_factory=list)


class ComfyQueueItem(BaseModel):
    sequence_id: str
    shot_id: str | None = None
    shot_name: str | None = None
    shot_position: int | None = None
    source_token: str | None = None
    title: str
    position: int
    revision: int
    production_version: int
    completed: bool
    readiness: Literal['ready', 'unconfigured', 'missing_image', 'sync_required', 'missing_canvas']
    active_task_id: str | None = None
    task_status: str | None = None
    task_stage: str | None = None
    error: str | None = None


class ComfyBatchItem(BaseModel):
    model_config = ConfigDict(extra='forbid')
    sequence_id: str = Field(min_length=1, max_length=64)
    shot_id: str | None = Field(default=None, min_length=1, max_length=64)
    source_token: str | None = Field(default=None, min_length=64, max_length=64)
    expected_revision: int = Field(ge=0)
    expected_production_version: int = Field(ge=0)


class ComfyBatchSubmit(BaseModel):
    model_config = ConfigDict(extra='forbid')
    request_id: str = Field(min_length=1, max_length=64)
    items: list[ComfyBatchItem] = Field(min_length=1, max_length=200)


class ComfyBatchDecision(BaseModel):
    sequence_id: str
    shot_id: str | None = None
    decision: Literal['queued', 'completed', 'active', 'not_ready', 'changed']
    task_id: str | None = None
    detail: str = ''


class ComfyBatchRead(BaseModel):
    request_id: str
    items: list[ComfyBatchDecision]
