# backend/alembic/versions/001_initial.py
"""Initial migration

Revision ID: 001
Revises: 
Create Date: 2024-01-01 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa

revision = '001'
down_revision = None
branch_labels = None
depends_on = None

def upgrade() -> None:
    # This will be auto-generated or tables are created by Base.metadata.create_all
    pass

def downgrade() -> None:
    pass