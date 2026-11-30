"""Jellyfish-Studio: isolated native workflow drafts and idempotent task receipts."""
from sqlalchemy import ForeignKey, Integer, JSON, String, Text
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
