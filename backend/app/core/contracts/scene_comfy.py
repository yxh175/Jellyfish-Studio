"""Jellyfish-Studio: native workflow configuration and execution contracts."""
from typing import Any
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
