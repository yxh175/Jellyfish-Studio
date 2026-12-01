"""Per-shot native execution instances and explicit canvas adoption."""
from alembic import op
import sqlalchemy as sa

revision = 'f3197c8a120d'
down_revision = 'e28b6c405f73'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('scene_comfy_plans',
        sa.Column('sequence_id', sa.String(64), sa.ForeignKey('directing_sequences.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('canvas_id', sa.String(64)), sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.current_timestamp(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), server_default=sa.func.current_timestamp(), nullable=False))
    op.create_table('shot_comfy_workflows',
        sa.Column('id', sa.String(64), primary_key=True),
        sa.Column('sequence_id', sa.String(64), sa.ForeignKey('directing_sequences.id', ondelete='CASCADE'), nullable=False),
        sa.Column('canvas_id', sa.String(64), nullable=False), sa.Column('card_id', sa.String(64), nullable=False),
        sa.Column('revision', sa.Integer(), nullable=False), sa.Column('name', sa.String(255), nullable=False),
        sa.Column('editor_url', sa.String(512), nullable=False), sa.Column('notes', sa.Text(), nullable=False),
        sa.Column('source_excerpt', sa.Text(), nullable=False),
        *[sa.Column(key, sa.JSON(), nullable=False) for key in ('workflow', 'prompt', 'bindings', 'parameter_bindings')],
        sa.Column('source_token', sa.String(64)), sa.Column('sync_mode', sa.String(16), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False), sa.Column('generation_epoch', sa.Integer(), nullable=False),
        sa.Column('completed_fingerprint', sa.String(64)), sa.Column('completed_at', sa.DateTime()),
        sa.Column('completed_task_id', sa.String(64), sa.ForeignKey('tasks.id', ondelete='RESTRICT')),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.current_timestamp(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), server_default=sa.func.current_timestamp(), nullable=False))
    op.create_index('ix_shot_comfy_workflows_sequence_id', 'shot_comfy_workflows', ['sequence_id'])
    op.create_table('shot_comfy_submissions',
        sa.Column('shot_id', sa.String(64), sa.ForeignKey('shot_comfy_workflows.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('request_id', sa.String(64), primary_key=True), sa.Column('revision', sa.Integer(), nullable=False),
        sa.Column('task_id', sa.String(64), sa.ForeignKey('tasks.id', ondelete='RESTRICT'), nullable=False))


def downgrade():
    op.drop_table('shot_comfy_submissions')
    op.drop_index('ix_shot_comfy_workflows_sequence_id', table_name='shot_comfy_workflows')
    op.drop_table('shot_comfy_workflows')
    op.drop_table('scene_comfy_plans')
