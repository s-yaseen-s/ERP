# backend/plugins/system/schemas.py
from pydantic import BaseModel, EmailStr, Field
from typing import Optional
from datetime import datetime

class LoginRequest(BaseModel):
    username: str
    password: str

class RoleBasic(BaseModel):
    id: int
    name: str

    class Config:
        from_attributes = True

class UserResponse(BaseModel):
    id: int
    username: str
    email: str
    full_name: Optional[str]
    is_active: bool
    is_superuser: bool
    roles: list[RoleBasic] = []
    created_at: datetime

    class Config:
        from_attributes = True

class LoginResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str
    user: UserResponse


class RefreshTokenRequest(BaseModel):
    refresh_token: str


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

class UserCreate(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    email: EmailStr
    password: str
    full_name: Optional[str] = None
    is_active: bool = True
    is_superuser: bool = False

class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    email: Optional[EmailStr] = None
    is_active: Optional[bool] = None
    password: Optional[str] = None

class UserWithRolesResponse(UserResponse):
    locked_until: Optional[datetime] = None
    failed_login_attempts: int = 0

class RoleAssignment(BaseModel):
    role_ids: list[int]

class RoleCreate(BaseModel):
    name: str
    description: Optional[str] = None

class RoleResponse(BaseModel):
    id: int
    name: str
    description: Optional[str]
    created_at: datetime

    class Config:
        from_attributes = True


# ── Feature 4: Exchange Rate ──────────────────────────────────────────────────

class ExchangeRateSet(BaseModel):
    egp_per_usd: float = Field(gt=0)
    effective_date: str


class ExchangeRateResponse(BaseModel):
    id: int
    egp_per_usd: float
    effective_date: str
    is_active: bool
    created_at: datetime

    class Config:
        from_attributes = True


# ── Feature 5: Notification Counts ───────────────────────────────────────────

class NotificationCounts(BaseModel):
    pending_production_orders: int = 0
    pending_adjustment_requests: int = 0
    invoices_pending_review: int = 0
    uninvoiced_completed: int = 0
    total: int = 0


# ── Feature 9: Invoice Review ─────────────────────────────────────────────────

class InvoiceReviewDecision(BaseModel):
    decision: str  # "approved" or "rejected"
    review_notes: Optional[str] = None
