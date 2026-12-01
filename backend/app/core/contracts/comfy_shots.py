"""Storyboard adoption, source synchronization and native execution contracts."""
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from app.core.contracts.scene_comfy import ComfyWorkflowRead, ComfyWorkflowSave, ComfyProductionRead


class ComfyParameterBinding(BaseModel):
    model_config = ConfigDict(extra='forbid')
    source: Literal['prompt', 'duration_seconds']
    node_id: str = Field(min_length=1, max_length=128)
    input_name: str = Field(min_length=1, max_length=128)
    class_type: str = Field(min_length=1, max_length=255)


class ComfyShotSave(ComfyWorkflowSave):
    source_token: str = Field(min_length=64, max_length=64)
    sync_mode: Literal['pending', 'synced', 'override'] = 'pending'
    parameter_bindings: list[ComfyParameterBinding] = Field(default_factory=list, max_length=30)


class ComfyShotRead(ComfyWorkflowRead):
    shot_id: str
    card_id: str
    canvas_id: str
    source_token: str
    duration_seconds: float | None = None
    source_unresolved: bool = False
    sync_mode: Literal['pending', 'synced', 'override'] = 'pending'
    parameter_bindings: list[ComfyParameterBinding] = Field(default_factory=list)


class ComfyPlanSelect(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_version: int = Field(ge=0)
    canvas_id: str | None = Field(default=None, min_length=1, max_length=64)


class ComfyCanvasChoice(BaseModel):
    id: str
    name: str


class ComfyShotSummary(BaseModel):
    id: str
    card_id: str
    name: str
    position: int
    source_text: str
    duration_seconds: float | None = None
    sync_mode: Literal['pending', 'synced', 'override'] = 'pending'
    production: ComfyProductionRead


class ComfyPlanRead(BaseModel):
    version: int = 0
    canvas_id: str | None = None
    canvas_revision: int | None = None
    available: bool = True
    editable: bool = True
    canvases: list[ComfyCanvasChoice] = Field(default_factory=list)
    shots: list[ComfyShotSummary] = Field(default_factory=list)
    completed: int = 0


class ComfyShotCreate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    request_id: str = Field(min_length=1, max_length=64)
    expected_canvas_revision: int = Field(ge=0)
    expected_canvas_id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default='', max_length=20000)
    duration_seconds: float | None = Field(default=None, gt=0, le=3600)


class ComfyShotOrder(BaseModel):
    model_config = ConfigDict(extra='forbid')
    request_id: str = Field(min_length=1, max_length=64)
    expected_canvas_revision: int = Field(ge=0)
    expected_canvas_id: str = Field(min_length=1, max_length=64)
    card_ids: list[str] = Field(max_length=1000)


class ComfyQuickShotCreate(BaseModel):
    """Add a shot directly; initialize a manual plan atomically if none is adopted."""
    model_config = ConfigDict(extra='forbid')
    request_id: str = Field(min_length=1, max_length=64)
    expected_plan_version: int = Field(ge=0)
    expected_canvas_id: str | None = Field(default=None, min_length=1, max_length=64)
    expected_canvas_revision: int | None = Field(default=None, ge=0)
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default='', max_length=20000)
    duration_seconds: float | None = Field(default=None, gt=0, le=3600)
