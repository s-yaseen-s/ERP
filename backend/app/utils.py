# backend/app/utils.py
import asyncio
import logging
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from jose import JWTError, jwt
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.database import get_db
from app.models.auth import User

logger = logging.getLogger(__name__)
security = HTTPBearer()


# ── Token helpers ─────────────────────────────────────────────────────────────

class TokenData(BaseModel):
    user_id: Optional[int] = None


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    to_encode["type"] = "access"
    expire = datetime.utcnow() + (expires_delta or timedelta(minutes=settings.access_token_expire_minutes))
    to_encode["exp"] = expire
    return jwt.encode(to_encode, settings.secret_key, algorithm=settings.algorithm)


def create_refresh_token(user_id: int, version: int = 0) -> str:
    to_encode = {
        "sub": str(user_id),
        "type": "refresh",
        "ver": version,
        "exp": datetime.utcnow() + timedelta(days=settings.refresh_token_expire_days),
    }
    return jwt.encode(to_encode, settings.secret_key, algorithm=settings.algorithm)


def verify_refresh_token(token: str) -> tuple[int, int]:
    """Decode a refresh token and return (user_id, token_version), or raise 401."""
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
        if payload.get("type") != "refresh":
            raise ValueError("not a refresh token")
        user_id = payload.get("sub")
        if user_id is None:
            raise ValueError("missing sub")
        version = int(payload.get("ver", 0))
        return int(user_id), version
    except (JWTError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token",
        )


# ── Auth dependencies ─────────────────────────────────────────────────────────

async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Validate Bearer access token and return the user with roles loaded."""
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        token = credentials.credentials
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
        if payload.get("type") not in ("access", None):
            raise credentials_exception
        user_id = payload.get("sub")
        if user_id is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception

    result = await db.execute(
        select(User).where(User.id == int(user_id)).options(selectinload(User.roles))
    )
    user = result.scalar_one_or_none()
    if user is None or not user.is_active:
        raise credentials_exception
    return user


def require_roles(*allowed_roles: str):
    """Dependency factory — passes only if user has one of the allowed roles or is superuser."""
    async def _check(current_user: User = Depends(get_current_user)) -> User:
        if current_user.is_superuser:
            return current_user
        user_role_names = {r.name.lower() for r in current_user.roles}
        if any(r.lower() in user_role_names for r in allowed_roles):
            return current_user
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    return _check


def is_to(user: User) -> bool:
    if user.is_superuser:
        return True
    return any(r.name.lower() in ("to", "technical officer") for r in user.roles)


def is_price_restricted(user: User) -> bool:
    """True for Inventory/Production roles — they cannot see prices or costs."""
    if user.is_superuser:
        return False
    names = {r.name.lower() for r in user.roles}
    if any(n in ("to", "technical officer", "accountant") for n in names):
        return False
    return any(n in ("inventory", "inventory management", "production") for n in names)


# ── Password policy ───────────────────────────────────────────────────────────

def validate_password(password: str) -> None:
    """Raise HTTPException 400 if password doesn't meet policy."""
    if len(password) < settings.min_password_length:
        raise HTTPException(
            status_code=400,
            detail=f"Password must be at least {settings.min_password_length} characters long",
        )
    if not any(c.isdigit() or not c.isalpha() for c in password):
        raise HTTPException(
            status_code=400,
            detail="Password must contain at least one number or special character",
        )


# ── In-process login rate limiter ─────────────────────────────────────────────
# Key = IP address string, value = list of attempt timestamps within the window.
_rate_window: dict[str, list[datetime]] = defaultdict(list)
_rate_lock = asyncio.Lock()


async def check_login_rate_limit(ip: str) -> None:
    """Raise 429 if this IP has exceeded the login rate limit."""
    now = datetime.utcnow()
    cutoff = now - timedelta(minutes=1)
    async with _rate_lock:
        _rate_window[ip] = [t for t in _rate_window[ip] if t > cutoff]
        if len(_rate_window[ip]) >= settings.login_rate_limit:
            raise HTTPException(
                status_code=429,
                detail=f"Too many login attempts. Please wait a minute and try again.",
            )
        _rate_window[ip].append(now)


def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


# ── Per-product stock write lock ──────────────────────────────────────────────
# Prevents concurrent coroutines from double-deducting the same product's stock.
_stock_locks: dict[int, asyncio.Lock] = {}
_stock_locks_meta = asyncio.Lock()


async def acquire_stock_lock(product_id: int) -> asyncio.Lock:
    """Return (and lazily create) the asyncio.Lock for a given product_id."""
    async with _stock_locks_meta:
        if product_id not in _stock_locks:
            _stock_locks[product_id] = asyncio.Lock()
        return _stock_locks[product_id]


# ── Pagination ────────────────────────────────────────────────────────────────

class PaginationParams(BaseModel):
    skip: int = 0
    limit: int = 100


def paginate(skip: int = 0, limit: int = 100) -> PaginationParams:
    return PaginationParams(skip=skip, limit=limit)


# ── Audit helper ──────────────────────────────────────────────────────────────

async def audit(
    db: AsyncSession,
    *,
    user_id: Optional[int],
    action: str,
    entity_type: str,
    entity_id: Optional[int] = None,
    summary: Optional[str] = None,
    ip: Optional[str] = None,
) -> None:
    """Fire-and-forget audit log write (best-effort; never raises)."""
    try:
        from app.models.audit import AuditLog
        db.add(AuditLog(
            user_id=user_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            summary=summary,
            ip_address=ip,
        ))
    except Exception:
        logger.exception("Audit log write failed")
