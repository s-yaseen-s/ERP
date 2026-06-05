# backend/plugins/production/routes.py
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from app.database import get_db
from app.utils import get_current_user, require_roles, is_to, acquire_stock_lock, audit
from app.models.auth import User
from .models import ProductionOrder, ProductionOrderLine
from .schemas import (
    ProductionOrderCreate, ProductionOrderResponse, ProductionOrderLineResponse,
    ApprovalDecision,
)
from typing import List

router = APIRouter()

VALID_STATUSES = {"pending", "approved", "partial_approved", "denied", "in_progress", "completed"}

_PO_LOAD = [
    selectinload(ProductionOrder.product),
    selectinload(ProductionOrder.work_order),
    selectinload(ProductionOrder.requested_by),
    selectinload(ProductionOrder.approved_by),
    selectinload(ProductionOrder.lines).selectinload(ProductionOrderLine.component),
]


def _po_to_response(po: ProductionOrder) -> ProductionOrderResponse:
    return ProductionOrderResponse(
        id=po.id,
        order_number=po.order_number,
        work_order_id=po.work_order_id,
        work_order_number=po.work_order.work_order_number if po.work_order else None,
        product_id=po.product_id,
        product_name=po.product.name if po.product else None,
        product_sku=po.product.sku if po.product else None,
        quantity_requested=po.quantity_requested,
        quantity_approved=po.quantity_approved,
        quantity_produced=po.quantity_produced,
        status=po.status,
        requested_by_id=po.requested_by_id,
        requested_by_name=po.requested_by.full_name or po.requested_by.username if po.requested_by else None,
        approved_by_id=po.approved_by_id,
        approved_by_name=po.approved_by.full_name or po.approved_by.username if po.approved_by else None,
        notes=po.notes,
        approval_notes=po.approval_notes,
        lines=[
            ProductionOrderLineResponse(
                id=line.id,
                component_id=line.component_id,
                component_name=line.component_name,
                component_sku=line.component_sku,
                quantity_required=line.quantity_required,
                quantity_consumed=line.quantity_consumed,
            )
            for line in po.lines
        ],
        created_at=po.created_at,
    )


@router.post("/orders", response_model=ProductionOrderResponse)
async def create_production_order(
    data: ProductionOrderCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "production")),
):
    """Production or TO can create a pending production order"""
    po = ProductionOrder(
        order_number=data.order_number,
        work_order_id=data.work_order_id,
        product_id=data.product_id,
        quantity_requested=data.quantity_requested,
        status="pending",
        requested_by_id=current_user.id,
        notes=data.notes,
    )
    db.add(po)
    await db.flush()

    # Auto-fill component_name from product record when only component_id is provided
    comp_ids_needing_names = [l.component_id for l in data.lines if l.component_id and not l.component_name.strip()]
    if comp_ids_needing_names:
        from plugins.inventory.models import Product as InvProduct
        comp_rows = (await db.execute(
            select(InvProduct).where(InvProduct.id.in_(comp_ids_needing_names))
        )).scalars().all()
        comp_name_map = {p.id: p.name for p in comp_rows}
    else:
        comp_name_map = {}

    for line in data.lines:
        name = line.component_name.strip() or comp_name_map.get(line.component_id, "") or f"Component #{line.component_id}"
        db.add(ProductionOrderLine(
            production_order_id=po.id,
            component_id=line.component_id,
            component_name=name,
            component_sku=line.component_sku,
            quantity_required=line.quantity_required,
        ))
    await db.commit()
    result = await db.execute(select(ProductionOrder).where(ProductionOrder.id == po.id).options(*_PO_LOAD))
    created = result.scalar_one()

    from app.email import notify_production_order_pending
    notify_production_order_pending(
        order_number=created.order_number,
        product_name=created.product.name if created.product else f"Product #{created.product_id}",
        quantity=created.quantity_requested,
        requested_by=current_user.full_name or current_user.username,
    )
    return _po_to_response(created)


@router.get("/orders", response_model=List[ProductionOrderResponse])
async def list_production_orders(
    status: str = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = select(ProductionOrder).where(ProductionOrder.is_deleted == False).options(*_PO_LOAD)
    if status:
        q = q.where(ProductionOrder.status == status)
    q = q.order_by(ProductionOrder.created_at.desc())
    result = await db.execute(q)
    return [_po_to_response(po) for po in result.scalars().all()]


@router.get("/orders/{po_id}", response_model=ProductionOrderResponse)
async def get_production_order(
    po_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(ProductionOrder).where(ProductionOrder.id == po_id).options(*_PO_LOAD))
    po = result.scalar_one_or_none()
    if not po or po.is_deleted:
        raise HTTPException(status_code=404, detail="Production order not found")
    return _po_to_response(po)


@router.put("/orders/{po_id}/approve", response_model=ProductionOrderResponse)
async def approve_production_order(
    po_id: int,
    body: ApprovalDecision,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """TO approves, partially approves, or denies a production order"""
    if not is_to(current_user):
        raise HTTPException(status_code=403, detail="Only Technical Officers can approve production orders")
    if body.decision not in ("approved", "partial_approved", "denied"):
        raise HTTPException(status_code=400, detail="decision must be approved, partial_approved, or denied")

    result = await db.execute(select(ProductionOrder).where(ProductionOrder.id == po_id).options(*_PO_LOAD))
    po = result.scalar_one_or_none()
    if not po or po.is_deleted:
        raise HTTPException(status_code=404, detail="Production order not found")
    if po.status != "pending":
        raise HTTPException(status_code=400, detail=f"Order is already {po.status}")

    po.status = body.decision
    po.approved_by_id = current_user.id
    po.approval_notes = body.approval_notes
    if body.decision == "partial_approved":
        if not body.quantity_approved:
            raise HTTPException(status_code=400, detail="quantity_approved required for partial approval")
        po.quantity_approved = body.quantity_approved
    elif body.decision == "approved":
        po.quantity_approved = po.quantity_requested

    await audit(db, user_id=current_user.id, action="status_change", entity_type="production_order",
                entity_id=po_id, summary=f"{body.decision}: {po.order_number}")
    await db.commit()
    result2 = await db.execute(select(ProductionOrder).where(ProductionOrder.id == po_id).options(*_PO_LOAD))
    return _po_to_response(result2.scalar_one())


@router.put("/orders/{po_id}/execute", response_model=ProductionOrderResponse)
async def execute_production_order(
    po_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "production")),
):
    """
    Production (or TO) executes an approved order.
    - Consumes components from stock (StockMovement: production_out)
    - Adds finished goods to stock (StockMovement: production_in)
    - Marks order completed
    """
    from plugins.inventory.models import StockMovement, Product as _InvProduct
    from sqlalchemy import func as _sfunc

    result = await db.execute(select(ProductionOrder).where(ProductionOrder.id == po_id).options(*_PO_LOAD))
    po = result.scalar_one_or_none()
    if not po or po.is_deleted:
        raise HTTPException(status_code=404, detail="Production order not found")
    if po.status not in ("approved", "partial_approved"):
        raise HTTPException(status_code=400, detail=f"Cannot execute order with status '{po.status}'")
    if not po.lines:
        raise HTTPException(status_code=400, detail="Cannot execute a production order with no components defined")

    qty = float(po.quantity_approved or po.quantity_requested)

    # Resolve free-text lines (component_id=None, component_sku set) by SKU so they
    # are included in the stock check.  No bypass for TO or any other role.
    free_skus = [l.component_sku for l in po.lines if not l.component_id and l.component_sku]
    sku_map: dict[str, int] = {}  # sku -> product_id
    if free_skus:
        sku_rows = (await db.execute(
            select(_InvProduct.id, _InvProduct.sku).where(
                _InvProduct.sku.in_(free_skus),
                _InvProduct.is_deleted == False,
            )
        )).all()
        sku_map = {row.sku: row.id for row in sku_rows}

    def _eff_cid(line: ProductionOrderLine) -> int | None:
        """Return the effective component product_id for a PO line."""
        if line.component_id:
            return line.component_id
        if line.component_sku:
            return sku_map.get(line.component_sku)
        return None

    # Acquire locks for ALL resolved components in consistent order to prevent deadlocks
    all_comp_ids = sorted({cid for l in po.lines if (cid := _eff_cid(l)) is not None})
    locks_acquired = []
    for cid in all_comp_ids:
        lock = await acquire_stock_lock(cid)
        await lock.acquire()
        locks_acquired.append(lock)

    try:
        stock_cache: dict[int, float] = {}
        shortfalls = []
        for line in po.lines:
            cid = _eff_cid(line)
            label = line.component_name or line.component_sku or f"Component #{line.component_id}"
            needed = float(line.quantity_required) * qty

            if cid is None:
                # Component references something not in the product catalogue at all —
                # treat available stock as zero so execution is blocked.
                shortfalls.append({
                    "component_id": None,
                    "component_name": label,
                    "needed": round(needed, 3),
                    "available": 0,
                    "shortfall": round(needed, 3),
                })
                continue

            if cid not in stock_cache:
                avail = (await db.execute(
                    select(_sfunc.sum(StockMovement.quantity))
                    .where(StockMovement.product_id == cid)
                )).scalar() or 0
                stock_cache[cid] = float(avail)

            if stock_cache[cid] < needed:
                shortfalls.append({
                    "component_id": cid,
                    "component_name": label,
                    "needed": round(needed, 3),
                    "available": round(stock_cache[cid], 3),
                    "shortfall": round(needed - stock_cache[cid], 3),
                })

        if shortfalls:
            from plugins.inventory.models import StockAdjustmentRequest
            # Only raise replenishment requests for component-type products
            comp_ids_to_check = [sf["component_id"] for sf in shortfalls if sf["component_id"] is not None]
            if comp_ids_to_check:
                type_rows = (await db.execute(
                    select(_InvProduct.id, _InvProduct.product_type).where(_InvProduct.id.in_(comp_ids_to_check))
                )).all()
                _product_type_map = {row.id: row.product_type for row in type_rows}
            else:
                _product_type_map = {}

            req_ids = []
            for sf in shortfalls:
                if sf["component_id"] is None:
                    continue  # no product_id → can't create a tracked request
                if _product_type_map.get(sf["component_id"]) != "component":
                    continue  # adjustment requests are for components only
                req = StockAdjustmentRequest(
                    product_id=sf["component_id"],
                    quantity=sf["shortfall"],
                    movement_type="receipt",
                    reason=(
                        f"Auto-generated: insufficient stock for Production Order {po.order_number} "
                        f"({sf['component_name']}: need {sf['needed']}, have {sf['available']})"
                    ),
                    status="pending",
                    requested_by_id=current_user.id,
                    production_order_id=po.id,
                )
                db.add(req)
                await db.flush()
                req_ids.append(req.id)
            await db.commit()
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "insufficient_stock",
                    # keep first-shortfall fields for frontend backwards-compat
                    "component_id": shortfalls[0]["component_id"],
                    "component_name": shortfalls[0]["component_name"],
                    "needed": shortfalls[0]["needed"],
                    "available": shortfalls[0]["available"],
                    "shortfall": shortfalls[0]["shortfall"],
                    "all_shortfalls": shortfalls,
                    "adjustment_request_ids": req_ids,
                },
            )

        # All components have sufficient stock — deduct and produce
        for line in po.lines:
            consumed = float(line.quantity_required) * qty
            line.quantity_consumed = consumed
            cid = _eff_cid(line)
            if cid:
                db.add(StockMovement(
                    product_id=cid,
                    movement_type="production_out",
                    quantity=-consumed,
                    reference_id=po.id,
                    reference_type="production_order",
                    notes=f"Consumed for PO {po.order_number}",
                    performed_by_id=current_user.id,
                ))

        db.add(StockMovement(
            product_id=po.product_id,
            movement_type="production_in",
            quantity=qty,
            reference_id=po.id,
            reference_type="production_order",
            notes=f"Produced: PO {po.order_number}",
            performed_by_id=current_user.id,
        ))

        po.quantity_produced = qty
        po.status = "completed"
        await audit(db, user_id=current_user.id, action="execute", entity_type="production_order",
                    entity_id=po.id, summary=f"Produced {qty} units — {po.order_number}")
        await db.commit()
    finally:
        for lock in reversed(locks_acquired):
            lock.release()

    # Low-stock alerts for consumed components (best-effort, only for ID-linked lines)
    from app.email import notify_low_stock
    for line in po.lines:
        if not line.component_id or not line.component:
            continue
        comp = line.component
        post_stock = stock_cache.get(line.component_id, 0) - float(line.quantity_required) * qty
        if comp.min_stock_level and post_stock < float(comp.min_stock_level):
            notify_low_stock(comp.name, comp.sku, post_stock, float(comp.min_stock_level))

    result2 = await db.execute(select(ProductionOrder).where(ProductionOrder.id == po_id).options(*_PO_LOAD))
    return _po_to_response(result2.scalar_one())


@router.delete("/orders/{po_id}")
async def delete_production_order(
    po_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "production")),
):
    result = await db.execute(select(ProductionOrder).where(ProductionOrder.id == po_id))
    po = result.scalar_one_or_none()
    if not po:
        raise HTTPException(status_code=404, detail="Production order not found")
    if po.status not in ("pending", "denied"):
        raise HTTPException(status_code=400, detail="Can only delete pending or denied orders")
    if not is_to(current_user) and po.requested_by_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only delete your own production orders")
    po.soft_delete()
    await db.commit()
    return {"message": "Production order deleted"}
