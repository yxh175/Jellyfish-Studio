"""Jellyfish-Studio native ComfyUI scene configuration and submission receipts."""
from alembic import op
import sqlalchemy as sa

revision = 'd7e4c901ab62'
down_revision = 'a9d237cc18e1'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('scene_comfy_workflows',
        sa.Column('sequence_id', sa.String(64), sa.ForeignKey('directing_sequences.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('revision', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(255), nullable=False),
        sa.Column('editor_url', sa.String(512), nullable=False),
        sa.Column('notes', sa.Text(), nullable=False),
        sa.Column('source_excerpt', sa.Text(), nullable=False),
        sa.Column('workflow', sa.JSON(), nullable=False),
        sa.Column('prompt', sa.JSON(), nullable=False),
        sa.Column('bindings', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.current_timestamp(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), server_default=sa.func.current_timestamp(), nullable=False))
    op.create_table('scene_comfy_submissions',
        sa.Column('sequence_id', sa.String(64), sa.ForeignKey('directing_sequences.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('request_id', sa.String(64), primary_key=True),
        sa.Column('revision', sa.Integer(), nullable=False),
        sa.Column('task_id', sa.String(64), sa.ForeignKey('tasks.id', ondelete='RESTRICT'), nullable=False))


def downgrade():
    op.drop_table('scene_comfy_submissions')
    op.drop_table('scene_comfy_workflows')
