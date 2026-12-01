"""Jellyfish-Studio: isolated native workflow drafts and idempotent task receipts."""
from sqlalchemy import DateTime, ForeignKey, Integer, JSON, String, Text
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column
from app.core.db import Base
from app.models.base import TimestampMixin


class SceneComfyWorkflow(Base, TimestampMixin):
    __tablename__ = 'scene_comfy_workflows'
    sequence_id: Mapped[str] = mapped_column(ForeignKey('directing_sequences.id', ondelete='CASCADE'), primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    editor_url: Mapped[str] = mapped_column(String(512), nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default='')
    source_excerpt: Mapped[str] = mapped_column(Text, nullable=False, default='')
    workflow: Mapped[dict] = mapped_column(JSON, nullable=False)
    prompt: Mapped[dict] = mapped_column(JSON, nullable=False)
    bindings: Mapped[list] = mapped_column(JSON, nullable=False, default=list)


class SceneComfySubmission(Base):
    __tablename__ = 'scene_comfy_submissions'
    sequence_id: Mapped[str] = mapped_column(ForeignKey('directing_sequences.id', ondelete='CASCADE'), primary_key=True)
    request_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    task_id: Mapped[str] = mapped_column(ForeignKey('tasks.id', ondelete='RESTRICT'), nullable=False)


class SceneComfyProduction(Base, TimestampMixin):
    """Completion applies to execution inputs; planned assets are recommendations."""
    __tablename__ = 'scene_comfy_production'
    sequence_id: Mapped[str] = mapped_column(ForeignKey('directing_sequences.id', ondelete='CASCADE'), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    generation_epoch: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    completed_fingerprint: Mapped[str | None] = mapped_column(String(64))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime())
    completed_task_id: Mapped[str | None] = mapped_column(ForeignKey('tasks.id', ondelete='RESTRICT'))
    assets: Mapped[list] = mapped_column(JSON, nullable=False, default=list)


class SceneComfyBatch(Base):
    """A durable receipt prevents repeating a batch after an uncertain response."""
    __tablename__ = 'scene_comfy_batches'
    chapter_id: Mapped[str] = mapped_column(ForeignKey('chapters.id', ondelete='RESTRICT'), primary_key=True)
    request_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    response: Mapped[dict] = mapped_column(JSON, nullable=False)


class SceneComfyPlan(Base, TimestampMixin):
    """A scene explicitly adopts one canvas; its cards remain the planning source."""
    __tablename__ = 'scene_comfy_plans'
    sequence_id: Mapped[str] = mapped_column(ForeignKey('directing_sequences.id', ondelete='CASCADE'), primary_key=True)
    canvas_id: Mapped[str | None] = mapped_column(String(64))
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class ShotComfyWorkflow(Base, TimestampMixin):
    """An execution instance, not a second copy of a storyboard shot."""
    __tablename__ = 'shot_comfy_workflows'
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    sequence_id: Mapped[str] = mapped_column(ForeignKey('directing_sequences.id', ondelete='CASCADE'), index=True)
    canvas_id: Mapped[str] = mapped_column(String(64), nullable=False)
    card_id: Mapped[str] = mapped_column(String(64), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    editor_url: Mapped[str] = mapped_column(String(512), nullable=False, default='http://127.0.0.1:8188')
    notes: Mapped[str] = mapped_column(Text, nullable=False, default='')
    source_excerpt: Mapped[str] = mapped_column(Text, nullable=False, default='')
    workflow: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    prompt: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    bindings: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    parameter_bindings: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    source_token: Mapped[str | None] = mapped_column(String(64))
    sync_mode: Mapped[str] = mapped_column(String(16), nullable=False, default='pending')
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    generation_epoch: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    completed_fingerprint: Mapped[str | None] = mapped_column(String(64))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime())
    completed_task_id: Mapped[str | None] = mapped_column(ForeignKey('tasks.id', ondelete='RESTRICT'))


class ShotComfySubmission(Base):
    __tablename__ = 'shot_comfy_submissions'
    shot_id: Mapped[str] = mapped_column(ForeignKey('shot_comfy_workflows.id', ondelete='CASCADE'), primary_key=True)
    request_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    task_id: Mapped[str] = mapped_column(ForeignKey('tasks.id', ondelete='RESTRICT'), nullable=False)
