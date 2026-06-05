# backend/plugins/system/routes.py
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.models.auth import User, Role, Permission
from app.utils import (
    create_access_token, create_refresh_token, verify_refresh_token,
    get_current_user, require_roles, is_to,
    validate_password, check_login_rate_limit, get_client_ip, audit,
)
from .schemas import (
    LoginRequest, LoginResponse, UserCreate, UserUpdate, UserResponse,
    UserWithRolesResponse, RoleAssignment, RoleCreate, RoleResponse,
    RefreshTokenRequest, ChangePasswordRequest,
    ExchangeRateSet, ExchangeRateResponse, NotificationCounts,
)
from app.config import settings

router = APIRouter()

_MAX_ATTEMPTS = 5
_LOCKOUT_MINUTES = 15


@router.post("/login", response_model=LoginResponse)
async def login(
    credentials: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    from app.models.audit import LoginAttempt
    ip = get_client_ip(request)
    await check_login_rate_limit(ip)

    result = await db.execute(
        select(User).where(User.username == credentials.username).options(selectinload(User.roles))
    )
    user = result.scalar_one_or_none()

    now = datetime.now(timezone.utc)

    # Account lockout check
    if user and user.locked_until:
        locked_until = user.locked_until
        if locked_until.tzinfo is None:
            locked_until = locked_until.replace(tzinfo=timezone.utc)
        if locked_until > now:
            remaining = max(1, int((locked_until - now).total_seconds() / 60) + 1)
            db.add(LoginAttempt(username=credentials.username, ip_address=ip, success=False, failure_reason="locked"))
            await db.commit()
            raise HTTPException(
                status_code=429,
                detail=f"Account locked after too many failed attempts. Try again in {remaining} minute(s).",
            )

    if not user or not user.verify_password(credentials.password):
        if user:
            user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
            if user.failed_login_attempts >= _MAX_ATTEMPTS:
                user.locked_until = datetime.now(timezone.utc) + timedelta(minutes=_LOCKOUT_MINUTES)
        db.add(LoginAttempt(
            username=credentials.username, ip_address=ip, success=False,
            failure_reason="wrong_password" if user else "not_found",
        ))
        await db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect username or password")

    if not user.is_active:
        db.add(LoginAttempt(username=credentials.username, ip_address=ip, success=False, failure_reason="inactive"))
        await db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User is inactive")

    user.failed_login_attempts = 0
    user.locked_until = None
    db.add(LoginAttempt(username=credentials.username, ip_address=ip, success=True))
    await audit(db, user_id=user.id, action="login", entity_type="user", entity_id=user.id,
                summary=f"Login from {ip}", ip=ip)
    await db.commit()

    access_token = create_access_token(
        data={"sub": str(user.id)},
        expires_delta=timedelta(minutes=settings.access_token_expire_minutes),
    )
    refresh_token = create_refresh_token(user.id, user.token_version or 0)

    return LoginResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        token_type="bearer",
        user=UserResponse.from_orm(user),
    )


@router.post("/logout")
async def logout(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    current_user.token_version = (current_user.token_version or 0) + 1
    await audit(db, user_id=current_user.id, action="logout", entity_type="user", entity_id=current_user.id)
    await db.commit()
    return {"message": "Logged out"}


@router.post("/refresh")
async def refresh_token(
    body: RefreshTokenRequest,
    db: AsyncSession = Depends(get_db),
):
    user_id, token_ver = verify_refresh_token(body.refresh_token)
    result = await db.execute(
        select(User).where(User.id == user_id).options(selectinload(User.roles))
    )
    user = result.scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive")
    if (user.token_version or 0) != token_ver:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token has been revoked")
    access_token = create_access_token(
        data={"sub": str(user.id)},
        expires_delta=timedelta(minutes=settings.access_token_expire_minutes),
    )
    new_refresh = create_refresh_token(user.id, user.token_version or 0)
    return {"access_token": access_token, "refresh_token": new_refresh, "token_type": "bearer"}


@router.post("/change-password")
async def change_password(
    body: ChangePasswordRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not current_user.verify_password(body.current_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    validate_password(body.new_password)
    current_user.hashed_password = User.get_password_hash(body.new_password)
    current_user.token_version = (current_user.token_version or 0) + 1
    await audit(db, user_id=current_user.id, action="change_password", entity_type="user", entity_id=current_user.id)
    await db.commit()
    return {"message": "Password changed successfully"}


@router.get("/login-history")
async def login_history(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not is_to(current_user):
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    from app.models.audit import LoginAttempt
    result = await db.execute(
        select(LoginAttempt).order_by(LoginAttempt.timestamp.desc()).limit(200)
    )
    attempts = result.scalars().all()
    return [
        {
            "id": a.id,
            "username": a.username,
            "ip_address": a.ip_address,
            "success": a.success,
            "failure_reason": a.failure_reason,
            "timestamp": a.timestamp.isoformat(),
        }
        for a in attempts
    ]


@router.get("/audit-logs")
async def get_audit_logs(
    skip: int = 0,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not is_to(current_user):
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    limit = min(limit, 500)
    from app.models.audit import AuditLog
    result = await db.execute(
        select(AuditLog, User.username)
        .outerjoin(User, AuditLog.user_id == User.id)
        .order_by(AuditLog.timestamp.desc())
        .offset(skip).limit(limit)
    )
    return [
        {
            "id": log.id,
            "username": username,
            "action": log.action,
            "entity_type": log.entity_type,
            "entity_id": log.entity_id,
            "summary": log.summary,
            "ip_address": log.ip_address,
            "timestamp": log.timestamp.isoformat(),
        }
        for log, username in result.all()
    ]


@router.post("/unlock/{user_id}")
async def unlock_user(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not is_to(current_user):
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.failed_login_attempts = 0
    user.locked_until = None
    await audit(db, user_id=current_user.id, action="unlock", entity_type="user", entity_id=user_id,
                summary=f"Unlocked account for {user.username}")
    await db.commit()
    return {"message": f"Account for '{user.username}' unlocked"}


@router.get("/me", response_model=UserResponse)
async def get_me(current_user: User = Depends(get_current_user)):
    return UserResponse.from_orm(current_user)


@router.post("/users", response_model=UserResponse)
async def create_user(
    user_data: UserCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    validate_password(user_data.password)

    result = await db.execute(select(User).where(User.username == user_data.username))
    if result.scalar_one_or_none():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Username already exists")

    if user_data.email:
        email_conflict = await db.execute(select(User).where(User.email == user_data.email))
        if email_conflict.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Email already in use")

    user = User(
        username=user_data.username,
        email=user_data.email,
        hashed_password=User.get_password_hash(user_data.password),
        full_name=user_data.full_name,
        is_active=user_data.is_active,
        is_superuser=user_data.is_superuser,
    )
    db.add(user)
    await db.flush()
    await audit(db, user_id=current_user.id, action="create", entity_type="user", entity_id=user.id,
                summary=f"Created user {user_data.username}")
    await db.commit()
    r2 = await db.execute(
        select(User).where(User.username == user_data.username).options(selectinload(User.roles))
    )
    return UserResponse.from_orm(r2.scalar_one())


@router.get("/users", response_model=list[UserWithRolesResponse])
async def list_users(
    skip: int = 0,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(
        select(User)
        .where(User.is_deleted == False)
        .options(selectinload(User.roles))
        .offset(skip).limit(limit)
    )
    users = result.scalars().all()
    return [UserWithRolesResponse.from_orm(u) for u in users]


@router.put("/users/{user_id}", response_model=UserResponse)
async def update_user(
    user_id: int,
    user_data: UserUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user or user.is_deleted:
        raise HTTPException(status_code=404, detail="User not found")

    for field, value in user_data.dict(exclude_unset=True).items():
        if field == "password":
            validate_password(value)
            user.hashed_password = User.get_password_hash(value)
            user.token_version = (user.token_version or 0) + 1
        elif field == "email" and value:
            conflict = await db.execute(select(User).where(User.email == value, User.id != user_id))
            if conflict.scalar_one_or_none():
                raise HTTPException(status_code=400, detail="Email already in use")
            setattr(user, field, value)
        else:
            setattr(user, field, value)

    await audit(db, user_id=current_user.id, action="update", entity_type="user", entity_id=user_id,
                summary=f"Updated user {user.username}")
    await db.commit()
    r2 = await db.execute(
        select(User).where(User.id == user_id).options(selectinload(User.roles))
    )
    return UserResponse.from_orm(r2.scalar_one())


@router.delete("/users/{user_id}")
async def delete_user(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot delete your own account")
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    await audit(db, user_id=current_user.id, action="delete", entity_type="user", entity_id=user_id,
                summary=f"Deleted user {user.username}")
    user.token_version = (user.token_version or 0) + 1
    user.soft_delete()
    await db.commit()
    return {"message": "User deleted"}


@router.put("/users/{user_id}/roles")
async def assign_roles(
    user_id: int,
    body: RoleAssignment,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(
        select(User).where(User.id == user_id).options(selectinload(User.roles))
    )
    user = result.scalar_one_or_none()
    if not user or user.is_deleted:
        raise HTTPException(status_code=404, detail="User not found")

    roles_result = await db.execute(select(Role).where(Role.id.in_(body.role_ids)))
    user.roles = roles_result.scalars().all()
    await audit(db, user_id=current_user.id, action="assign_roles", entity_type="user", entity_id=user_id,
                summary=f"Assigned roles to {user.username}")
    await db.commit()
    return {"message": "Roles updated"}


@router.post("/roles", response_model=RoleResponse)
async def create_role(
    role_data: RoleCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    role = Role(name=role_data.name, description=role_data.description)
    db.add(role)
    await db.commit()
    await db.refresh(role)
    return RoleResponse.from_orm(role)


@router.get("/roles", response_model=list[RoleResponse])
async def list_roles(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(Role).where(Role.is_deleted == False))
    roles = result.scalars().all()
    return [RoleResponse.from_orm(r) for r in roles]


@router.delete("/roles/{role_id}")
async def delete_role(
    role_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(Role).where(Role.id == role_id))
    role = result.scalar_one_or_none()
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")
    role.soft_delete()
    await db.commit()
    return {"message": "Role deleted"}


# ── Feature 5: Notification counts ───────────────────────────────────────────

@router.get("/notifications/counts", response_model=NotificationCounts)
async def get_notification_counts(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from plugins.production.models import ProductionOrder
    from plugins.inventory.models import StockAdjustmentRequest
    from plugins.projects.models import DeliveryNote, Invoice as _Inv
    from plugins.sales.models import SalesOrder as _SO

    pending_po = (await db.execute(
        select(func.count()).select_from(ProductionOrder)
        .where(ProductionOrder.is_deleted == False, ProductionOrder.status == "pending")
    )).scalar() or 0

    pending_adj = (await db.execute(
        select(func.count()).select_from(StockAdjustmentRequest)
        .where(StockAdjustmentRequest.is_deleted == False, StockAdjustmentRequest.status == "pending")
    )).scalar() or 0

    pending_inv = (await db.execute(
        select(func.count()).select_from(_Inv)
        .where(_Inv.is_deleted == False, _Inv.status == "pending_review")
    )).scalar() or 0

    # DeliveryNotes delivered without a linked paid invoice
    uninvoiced_dns = (await db.execute(
        select(func.count()).select_from(DeliveryNote)
        .where(
            DeliveryNote.is_deleted == False,
            DeliveryNote.status == "delivered",
            DeliveryNote.invoice_id == None,
        )
    )).scalar() or 0

    # SalesOrders completed without a linked paid invoice
    uninvoiced_sos = (await db.execute(
        select(func.count()).select_from(_SO)
        .where(
            _SO.is_deleted == False,
            _SO.status == "completed",
            _SO.invoice_id == None,
        )
    )).scalar() or 0

    uninvoiced = uninvoiced_dns + uninvoiced_sos

    total = pending_po + pending_adj + pending_inv + uninvoiced
    return NotificationCounts(
        pending_production_orders=pending_po,
        pending_adjustment_requests=pending_adj,
        invoices_pending_review=pending_inv,
        uninvoiced_completed=uninvoiced,
        total=total,
    )


# ── Feature 4: Exchange Rate ──────────────────────────────────────────────────

@router.get("/exchange-rate", response_model=ExchangeRateResponse)
async def get_exchange_rate(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from app.models.auth import ExchangeRate
    result = await db.execute(
        select(ExchangeRate).where(ExchangeRate.is_active == True, ExchangeRate.is_deleted == False)
        .order_by(ExchangeRate.created_at.desc()).limit(1)
    )
    rate = result.scalar_one_or_none()
    if not rate:
        raise HTTPException(status_code=404, detail="No exchange rate configured")
    return ExchangeRateResponse(
        id=rate.id, egp_per_usd=float(rate.egp_per_usd),
        effective_date=rate.effective_date, is_active=rate.is_active,
        created_at=rate.created_at,
    )


@router.put("/exchange-rate", response_model=ExchangeRateResponse)
async def set_exchange_rate(
    body: ExchangeRateSet,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not is_to(current_user):
        raise HTTPException(status_code=403, detail="Only Technical Officers can set the exchange rate")
    from app.models.auth import ExchangeRate
    # Deactivate current rates
    old_rates_result = await db.execute(
        select(ExchangeRate).where(ExchangeRate.is_active == True)
    )
    for old in old_rates_result.scalars().all():
        old.is_active = False

    new_rate = ExchangeRate(
        egp_per_usd=body.egp_per_usd,
        effective_date=body.effective_date,
        is_active=True,
        created_by_id=current_user.id,
    )
    db.add(new_rate)
    await db.commit()
    await db.refresh(new_rate)
    return ExchangeRateResponse(
        id=new_rate.id, egp_per_usd=float(new_rate.egp_per_usd),
        effective_date=new_rate.effective_date, is_active=new_rate.is_active,
        created_at=new_rate.created_at,
    )


@router.get("/stats")
async def get_stats(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from plugins.inventory.models import Product, BOM, StockMovement
    from plugins.sales.models import SalesOrder
    from plugins.projects.models import WorkOrder, Invoice
    from plugins.production.models import ProductionOrder

    total_products = (await db.execute(
        select(func.count()).select_from(Product).where(Product.is_deleted == False)
    )).scalar() or 0

    active_orders = (await db.execute(
        select(func.count()).select_from(SalesOrder).where(
            SalesOrder.is_deleted == False,
            SalesOrder.status.in_(["draft", "confirmed", "shipped"]),
        )
    )).scalar() or 0

    total_revenue = (await db.execute(
        select(func.sum(Invoice.total_amount)).where(
            Invoice.is_deleted == False,
            Invoice.status == "paid",
        )
    )).scalar() or 0

    total_boms = (await db.execute(
        select(func.count()).select_from(BOM).where(BOM.is_deleted == False)
    )).scalar() or 0

    active_work_orders = (await db.execute(
        select(func.count()).select_from(WorkOrder).where(
            WorkOrder.is_deleted == False,
            WorkOrder.status.in_(["draft", "confirmed", "in_progress"]),
        )
    )).scalar() or 0

    total_overhead = (await db.execute(
        select(func.sum(WorkOrder.overhead_cost)).where(
            WorkOrder.is_deleted == False,
            WorkOrder.status.in_(["confirmed", "in_progress", "completed"]),
        )
    )).scalar() or 0

    pending_production = (await db.execute(
        select(func.count()).select_from(ProductionOrder).where(
            ProductionOrder.is_deleted == False,
            ProductionOrder.status == "pending",
        )
    )).scalar() or 0

    completed_production = (await db.execute(
        select(func.count()).select_from(ProductionOrder).where(
            ProductionOrder.is_deleted == False,
            ProductionOrder.status == "completed",
        )
    )).scalar() or 0

    delivery_rows = await db.execute(
        select(StockMovement.product_id, func.sum(StockMovement.quantity).label("total_delivered"))
        .where(StockMovement.movement_type == "delivery")
        .group_by(StockMovement.product_id)
    )
    products_delivered = []
    total_material_cost = 0.0
    for row in delivery_rows:
        prod = (await db.execute(select(Product).where(Product.id == row.product_id))).scalar_one_or_none()
        if prod:
            qty = abs(float(row.total_delivered))
            gross = qty * float(prod.unit_price)
            cogs = qty * float(prod.cost_price)
            total_material_cost += cogs
            products_delivered.append({
                "product_id": prod.id,
                "sku": prod.sku,
                "name": prod.name,
                "quantity_delivered": qty,
                "revenue": gross,
                "profit": gross - cogs,
            })

    profit = float(total_revenue) - total_material_cost - float(total_overhead)

    return {
        "total_products": total_products,
        "active_orders": active_orders,
        "total_revenue": float(total_revenue),
        "total_boms": total_boms,
        "active_work_orders": active_work_orders,
        "total_overhead": float(total_overhead),
        "pending_production": pending_production,
        "completed_production": completed_production,
        "total_material_cost": total_material_cost,
        "profit": profit,
        "products_delivered": products_delivered,
    }


