"""Jellyfish-Studio completion marks, planned assets and batch receipts."""
from alembic import op
import sqlalchemy as sa

revision = 'e28b6c405f73'
down_revision = 'd7e4c901ab62'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('scene_comfy_production',
        sa.Column('sequence_id', sa.String(64), sa.ForeignKey('directing_sequences.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('generation_epoch', sa.Integer(), nullable=False),
        sa.Column('completed_fingerprint', sa.String(64)),
        sa.Column('completed_at', sa.DateTime()),
        sa.Column('completed_task_id', sa.String(64), sa.ForeignKey('tasks.id', ondelete='RESTRICT')),
        sa.Column('assets', sa.JSON(), nullable=False),
        sa.Column('created_at', sa.DateTime(), server_default=sa.func.current_timestamp(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), server_default=sa.func.current_timestamp(), nullable=False))
    op.create_table('scene_comfy_batches',
        sa.Column('chapter_id', sa.String(64), sa.ForeignKey('chapters.id', ondelete='RESTRICT'), primary_key=True),
        sa.Column('request_id', sa.String(64), primary_key=True),
        sa.Column('request_hash', sa.String(64), nullable=False),
        sa.Column('response', sa.JSON(), nullable=False))


def downgrade():
    op.drop_table('scene_comfy_batches')
    op.drop_table('scene_comfy_production')
