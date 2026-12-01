"""Keep monotonic execution epochs outside the restorable canvas document."""
from alembic import op
import sqlalchemy as sa

revision = 'a42f4d903bc1'
down_revision = 'f3197c8a120d'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('generation_canvases', sa.Column('comfy_source_versions', sa.JSON(), nullable=True))


def downgrade():
    op.drop_column('generation_canvases', 'comfy_source_versions')
