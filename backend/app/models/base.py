# backend/app/models/base.py
from sqlalchemy import Column, Integer, DateTime, Boolean, String, JSON, event, inspect
from sqlalchemy.ext.declarative import declared_attr
from sqlalchemy.sql import func
from datetime import datetime
from app.database import Base
import json

class TimestampMixin:
    """Mixin for timestamp columns"""
    
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

class SoftDeleteMixin:
    """Mixin for soft delete functionality"""
    
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    is_deleted = Column(Boolean, default=False, nullable=False, index=True)
    
    def soft_delete(self):
        self.is_deleted = True
        self.deleted_at = datetime.utcnow()
    
    def restore(self):
        self.is_deleted = False
        self.deleted_at = None

class CustomFieldMixin:
    """Mixin for custom fields support"""
    
    custom_fields = Column(JSON, nullable=True, default=dict)
    
    def set_custom_field(self, key: str, value):
        if self.custom_fields is None:
            self.custom_fields = {}
        self.custom_fields[key] = value
    
    def get_custom_field(self, key: str, default=None):
        if self.custom_fields is None:
            return default
        return self.custom_fields.get(key, default)

class BaseModel(Base, TimestampMixin, SoftDeleteMixin, CustomFieldMixin):
    """Base model with common columns"""
    
    __abstract__ = True
    
    id = Column(Integer, primary_key=True, index=True)

# Audit logging listener
@event.listens_for(BaseModel, 'before_update', propagate=True)
def receive_before_update(mapper, connection, target):
    """Record audit log before update"""
    from app.models.audit import AuditLog
    
    state = inspect(target)
    changes = {}
    
    for attr in state.attrs:
        hist = attr.history
        if hist.has_changes():
            changes[attr.key] = {
                'old': hist.deleted[0] if hist.deleted else None,
                'new': hist.added[0] if hist.added else None
            }
    
    if changes:
        # Store in session info for after_flush
        if not hasattr(target, '_audit_changes'):
            target._audit_changes = changes

@event.listens_for(BaseModel, 'after_insert', propagate=True)
def receive_after_insert(mapper, connection, target):
    """Record audit log after insert"""
    # Audit will be handled in application code for async context
    pass