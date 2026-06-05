# backend/plugins/sales/routes.py
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from app.database import get_db
from app.utils import get_current_user, acquire_stock_lock, audit
from app.models.auth import User
from .models import SalesOrder, SalesOrderLine
from .schemas import SalesOrderCreate, SalesOrderResponse, SalesOrderLineResponse, SalesOrderStatusUpdate
from typing import List

router = APIRouter()

VALID_STATUSES = {"draft", "confirmed", "shipped", "completed", "cancelled"}

# Allowed transitions — None means terminal
TRANSITIONS = {
    "draft":     {"confirmed", "cancelled"},
    "confirmed": {"shipped", "cancelled"},
    "shipped":   {"completed"},
    "completed": set(),
    "cancelled": set(),
}

def _order_to_response(order: SalesOrder) -> SalesOrderResponse:
    return SalesOrderResponse(
        id=order.id,
        order_number=order.order_number,
        client_id=order.client_id,
        customer_name=order.customer_name,
        customer_email=order.customer_email,
        status=order.status,
        total_amount=order.total_amount,
        notes=order.notes,
        created_at=order.created_at,
        lines=[
            SalesOrderLineResponse(
                id=line.id,
                product_id=line.product_id,
                product_name=line.product.name if line.product else None,
                product_sku=line.product.sku if line.product else None,
                quantity=line.quantity,
                unit_price=line.unit_price,
                discount=line.discount,
                line_total=line.line_total,
            )
            for line in order.lines
        ],
    )

_ORDER_LOAD = [
    selectinload(SalesOrder.lines).selectinload(SalesOrderLine.product),
    selectinload(SalesOrder.client),
]

@router.post("/orders", response_model=SalesOrderResponse)
async def create_order(
    order_data: SalesOrderCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    order = SalesOrder(
        order_number=order_data.order_number,
        client_id=order_data.client_id,
        customer_name=order_data.customer_name,
        customer_email=order_data.customer_email,
        status=order_data.status,
        notes=order_data.notes,
    )
    db.add(order)
    await db.flush()

    total = 0
    for line in order_data.lines:
        # Feature 2: price-cost guard
        from plugins.inventory.models import Product as InvProduct
        prod = (await db.execute(select(InvProduct).where(InvProduct.id == line.product_id))).scalar_one_or_none()
        if prod and float(line.unit_price) < float(prod.cost_price):
            await db.rollback()
            raise HTTPException(
                status_code=422,
                detail=f"Unit price ({line.unit_price}) cannot be less than cost ({prod.cost_price}) for {prod.name}.",
            )

        line_total = float(line.quantity) * float(line.unit_price) * (1 - float(line.discount) / 100)
        db.add(SalesOrderLine(
            order_id=order.id,
            product_id=line.product_id,
            quantity=line.quantity,
            unit_price=line.unit_price,
            discount=line.discount,
            line_total=line_total,
        ))
        total += line_total

    order.total_amount = total
    await audit(db, user_id=current_user.id, action="create", entity_type="sales_order", entity_id=order.id,
                summary=f"Created order {order.order_number}")
    await db.commit()
    result = await db.execute(select(SalesOrder).where(SalesOrder.id == order.id).options(*_ORDER_LOAD))
    return _order_to_response(result.scalar_one())

@router.get("/orders", response_model=List[SalesOrderResponse])
async def list_orders(
    skip: int = 0,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    result = await db.execute(
        select(SalesOrder).where(SalesOrder.is_deleted == False)
        .options(*_ORDER_LOAD)
        .order_by(SalesOrder.created_at.desc())
        .offset(skip).limit(limit)
    )
    return [_order_to_response(o) for o in result.scalars().all()]

@router.get("/orders/{order_id}", response_model=SalesOrderResponse)
async def get_order(
    order_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    result = await db.execute(
        select(SalesOrder).where(SalesOrder.id == order_id).options(*_ORDER_LOAD)
    )
    order = result.scalar_one_or_none()
    if not order or order.is_deleted:
        raise HTTPException(status_code=404, detail="Order not found")
    return _order_to_response(order)

@router.put("/orders/{order_id}/status", response_model=SalesOrderResponse)
async def update_order_status(
    order_id: int,
    body: SalesOrderStatusUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    if body.status not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid status. Must be one of: {', '.join(VALID_STATUSES)}")

    result = await db.execute(
        select(SalesOrder).where(SalesOrder.id == order_id).options(*_ORDER_LOAD)
    )
    order = result.scalar_one_or_none()
    if not order or order.is_deleted:
        raise HTTPException(status_code=404, detail="Order not found")

    if body.status not in TRANSITIONS.get(order.status, set()):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot move from '{order.status}' to '{body.status}'",
        )

    if body.status == "shipped":
        from plugins.inventory.models import StockMovement

        product_ids = sorted(set(line.product_id for line in order.lines))
        locks_acquired = []
        for pid in product_ids:
            lock = await acquire_stock_lock(pid)
            await lock.acquire()
            locks_acquired.append(lock)

        try:
            shortfalls = []
            pre_ship_stock: dict[int, float] = {}
            for line in order.lines:
                avail = float((await db.execute(
                    select(func.sum(StockMovement.quantity)).where(StockMovement.product_id == line.product_id)
                )).scalar() or 0)
                pre_ship_stock[line.product_id] = avail
                if avail < float(line.quantity):
                    shortfalls.append({
                        "product_name": line.product.name if line.product else f"Product #{line.product_id}",
                        "product_sku": line.product.sku if line.product else None,
                        "needed": float(line.quantity),
                        "available": round(avail, 3),
                    })

            if shortfalls:
                raise HTTPException(
                    status_code=400,
                    detail={"code": "insufficient_stock", "shortfalls": shortfalls},
                )

            for line in order.lines:
                db.add(StockMovement(
                    product_id=line.product_id,
                    movement_type="sale",
                    quantity=-float(line.quantity),
                    reference_id=order.id,
                    reference_type="sales_order",
                    notes=f"Sale {order.order_number} — {order.customer_name}",
                    performed_by_id=current_user.id,
                ))

            order.status = body.status
            await audit(db, user_id=current_user.id, action="status_change", entity_type="sales_order",
                        entity_id=order_id, summary=f"→ {body.status}")
            await db.commit()

            # Low-stock alerts after ship
            from app.email import notify_low_stock
            for line in order.lines:
                if not line.product:
                    continue
                post_stock = pre_ship_stock.get(line.product_id, 0) - float(line.quantity)
                min_lvl = float(line.product.min_stock_level or 0)
                if min_lvl > 0 and post_stock < min_lvl:
                    notify_low_stock(line.product.name, line.product.sku, post_stock, min_lvl)
        finally:
            for lock in reversed(locks_acquired):
                lock.release()
    else:
        old_status = order.status
        order.status = body.status
        await audit(db, user_id=current_user.id, action="status_change", entity_type="sales_order",
                    entity_id=order_id, summary=f"{old_status} → {body.status}")
        await db.commit()

    result2 = await db.execute(select(SalesOrder).where(SalesOrder.id == order_id).options(*_ORDER_LOAD))
    return _order_to_response(result2.scalar_one())

@router.delete("/orders/{order_id}")
async def delete_order(
    order_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    result = await db.execute(select(SalesOrder).where(SalesOrder.id == order_id))
    order = result.scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.status not in ("draft", "cancelled"):
        raise HTTPException(status_code=400, detail="Only draft or cancelled orders can be deleted")
    await audit(db, user_id=current_user.id, action="delete", entity_type="sales_order", entity_id=order_id,
                summary=f"Deleted order {order.order_number}")
    order.soft_delete()
    await db.commit()
    return {"message": "Order deleted"}
