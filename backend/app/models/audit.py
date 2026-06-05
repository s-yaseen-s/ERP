# backend/app/models/audit.py
from sqlalchemy import Column, Integer, String, DateTime, JSON, ForeignKey, Boolean, Text
from sqlalchemy.sql import func
from app.database import Base


class AuditLog(Base):
    """Immutable record of every significant system action."""
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    action = Column(String(50), nullable=False)           # create, update, delete, status_change, execute …
    entity_type = Column(String(50), nullable=False)      # product, work_order, sales_order …
    entity_id = Column(Integer, nullable=True, index=True)
    summary = Column(Text, nullable=True)                 # human-readable one-liner
    changes = Column(JSON, nullable=True)                 # {"field": [old, new]}
    ip_address = Column(String(45), nullable=True)
    timestamp = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)


class LoginAttempt(Base):
    """Record of every login attempt for security auditing."""
    __tablename__ = "login_attempts"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(100), nullable=False, index=True)
    ip_address = Column(String(45), nullable=True)
    success = Column(Boolean, nullable=False, default=False)
    failure_reason = Column(String(100), nullable=True)   # wrong_password, inactive, not_found
    timestamp = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)
