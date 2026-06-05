# backend/plugins/projects/routes.py
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from app.database import get_db
from app.utils import get_current_user, require_roles, is_to, is_price_restricted, audit, acquire_stock_lock
from app.models.auth import User
from .models import Client, Project, WorkOrder, WorkOrderLine, Invoice, InvoiceLine, DeliveryNote, DeliveryNoteLine
from .schemas import (
    ClientCreate, ClientResponse,
    ProjectCreate, ProjectUpdate, ProjectResponse,
    WorkOrderCreate, WorkOrderUpdate, WorkOrderResponse, WorkOrderLineResponse,
    InvoiceCreate, InvoiceUpdate, InvoiceResponse, InvoiceLineResponse,
    MultiWOAggregateRequest, MultiWOAggregateResponse, AggregatedInvoiceLine,
    BOQLine, BOQResponse,
    DeliveryNoteCreate, DeliveryNoteStatusUpdate, DeliveryNoteResponse, DeliveryNoteLineResponse,
)
from typing import List
from decimal import Decimal

router = APIRouter()

_WO_LOAD = [
    selectinload(WorkOrder.project).selectinload(Project.client),
    selectinload(WorkOrder.lines).selectinload(WorkOrderLine.product),
    selectinload(WorkOrder.invoices),
    selectinload(WorkOrder.created_by),
    selectinload(WorkOrder.approved_by),
]


def _is_price_restricted(user: User) -> bool:
    return is_price_restricted(user)


def _is_accountant(user: User) -> bool:
    if user.is_superuser or is_to(user):
        return False
    return any(r.name.lower() == "accountant" for r in user.roles)


def _wo_to_response(wo: WorkOrder, hide_prices: bool = False) -> WorkOrderResponse:
    # Pick the most recent non-cancelled invoice for this WO
    invoices = getattr(wo, "invoices", []) or []
    active_inv = next((i for i in sorted(invoices, key=lambda i: i.id, reverse=True) if i.status != "cancelled"), None)
    created_by = getattr(wo, "created_by", None)
    created_by_name = (created_by.full_name or created_by.username) if created_by else None
    approved_by = getattr(wo, "approved_by", None)
    approved_by_name = (approved_by.full_name or approved_by.username) if approved_by else None
    return WorkOrderResponse(
        id=wo.id,
        work_order_number=wo.work_order_number,
        project_id=wo.project_id,
        project_name=wo.project.name if wo.project else None,
        client_name=wo.project.client.name if wo.project and wo.project.client else None,
        client_id=wo.project.client.id if wo.project and wo.project.client else None,
        status=wo.status,
        overhead_cost=None if hide_prices else wo.overhead_cost,
        notes=wo.notes,
        version=getattr(wo, "version", 0),
        created_at=wo.created_at,
        created_by_name=created_by_name,
        approved_by_id=getattr(wo, "approved_by_id", None),
        approved_by_name=approved_by_name,
        lines=[
            WorkOrderLineResponse(
                id=line.id, product_id=line.product_id,
                product_name=line.product.name if line.product else None,
                product_sku=line.product.sku if line.product else None,
                quantity_requested=line.quantity_requested,
                quantity_delivered=line.quantity_delivered,
                unit_price=None if hide_prices else line.unit_price,
            )
            for line in wo.lines
        ],
        invoice_id=active_inv.id if active_inv else None,
        invoice_number=active_inv.invoice_number if active_inv else None,
        invoice_status=active_inv.status if active_inv else None,
        invoice_total=active_inv.total_amount if active_inv and not hide_prices else None,
    )


# ── Clients ──────────────────────────────────────────────────────────────────

@router.post("/clients", response_model=ClientResponse)
async def create_client(
    data: ClientCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    obj = Client(**data.dict())
    db.add(obj)
    await db.commit()
    await db.refresh(obj)
    return ClientResponse.from_orm(obj)


@router.get("/clients", response_model=List[ClientResponse])
async def list_clients(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(Client).where(Client.is_deleted == False))
    return [ClientResponse.from_orm(c) for c in result.scalars().all()]


@router.delete("/clients/{client_id}")
async def delete_client(
    client_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(Client).where(Client.id == client_id))
    obj = result.scalar_one_or_none()
    if not obj:
        raise HTTPException(status_code=404, detail="Client not found")
    active_project = (await db.execute(
        select(Project.id).where(Project.client_id == client_id, Project.is_deleted == False,
                                 Project.status.notin_(["completed", "cancelled"])).limit(1)
    )).scalar_one_or_none()
    if active_project:
        raise HTTPException(status_code=400, detail="Cannot delete: client has active projects")
    obj.soft_delete()
    await db.commit()
    return {"message": "Client deleted"}


# ── Projects ─────────────────────────────────────────────────────────────────

@router.post("/projects", response_model=ProjectResponse)
async def create_project(
    data: ProjectCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    obj = Project(**data.dict())
    db.add(obj)
    await db.commit()
    result = await db.execute(
        select(Project).where(Project.id == obj.id).options(selectinload(Project.client))
    )
    p = result.scalar_one()
    return ProjectResponse(
        id=p.id, project_number=p.project_number, name=p.name,
        client_id=p.client_id, client_name=p.client.name if p.client else None,
        status=p.status, start_date=p.start_date, end_date=p.end_date,
        notes=p.notes, created_at=p.created_at,
    )


@router.get("/projects", response_model=List[ProjectResponse])
async def list_projects(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(Project).where(Project.is_deleted == False)
        .options(selectinload(Project.client)).order_by(Project.created_at.desc())
    )
    return [
        ProjectResponse(
            id=p.id, project_number=p.project_number, name=p.name,
            client_id=p.client_id, client_name=p.client.name if p.client else None,
            status=p.status, start_date=p.start_date, end_date=p.end_date,
            notes=p.notes, created_at=p.created_at,
        )
        for p in result.scalars().all()
    ]


@router.put("/projects/{project_id}", response_model=ProjectResponse)
async def update_project(
    project_id: int,
    data: ProjectUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(
        select(Project).where(Project.id == project_id).options(selectinload(Project.client))
    )
    p = result.scalar_one_or_none()
    if not p or p.is_deleted:
        raise HTTPException(status_code=404, detail="Project not found")
    for field, value in data.dict(exclude_unset=True).items():
        setattr(p, field, value)
    await db.commit()
    result2 = await db.execute(
        select(Project).where(Project.id == project_id).options(selectinload(Project.client))
    )
    p = result2.scalar_one()
    return ProjectResponse(
        id=p.id, project_number=p.project_number, name=p.name,
        client_id=p.client_id, client_name=p.client.name if p.client else None,
        status=p.status, start_date=p.start_date, end_date=p.end_date,
        notes=p.notes, created_at=p.created_at,
    )


@router.delete("/projects/{project_id}")
async def delete_project(
    project_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(Project).where(Project.id == project_id))
    p = result.scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    active_wo = (await db.execute(
        select(WorkOrder.id).where(
            WorkOrder.project_id == project_id,
            WorkOrder.is_deleted == False,
            WorkOrder.status.notin_(["cancelled"]),
        ).limit(1)
    )).scalar_one_or_none()
    if active_wo:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete project with active or in-progress work orders. "
                   "Cancel or delete all work orders first.",
        )
    p.soft_delete()
    await db.commit()
    return {"message": "Project deleted"}


# ── Feature 10: BOQ ──────────────────────────────────────────────────────────

@router.get("/projects/{project_id}/boq", response_model=BOQResponse)
async def get_project_boq(
    project_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Aggregate all work order line quantities across a project."""
    proj_result = await db.execute(select(Project).where(Project.id == project_id))
    proj = proj_result.scalar_one_or_none()
    if not proj or proj.is_deleted:
        raise HTTPException(status_code=404, detail="Project not found")

    wo_result = await db.execute(
        select(WorkOrder).where(
            WorkOrder.project_id == project_id,
            WorkOrder.is_deleted == False,
            WorkOrder.status != "cancelled",
        ).options(selectinload(WorkOrder.lines).selectinload(WorkOrderLine.product))
    )
    work_orders = wo_result.scalars().all()

    aggregated: dict[int, dict] = {}
    for wo in work_orders:
        for line in wo.lines:
            pid = line.product_id
            if pid not in aggregated:
                aggregated[pid] = {
                    "product_id": pid,
                    "sku": line.product.sku if line.product else None,
                    "name": line.product.name if line.product else f"Product #{pid}",
                    "unit_of_measure": line.product.unit_of_measure if line.product else "EA",
                    "total_quantity": Decimal("0"),
                }
            aggregated[pid]["total_quantity"] += line.quantity_requested

    lines = [
        BOQLine(
            product_id=v["product_id"], sku=v["sku"], name=v["name"],
            unit_of_measure=v["unit_of_measure"], total_quantity=v["total_quantity"],
        )
        for v in sorted(aggregated.values(), key=lambda x: x["name"])
    ]
    return BOQResponse(
        project_id=project_id, project_name=proj.name,
        lines=lines, total_items=len(lines),
    )


# ── Work Orders ───────────────────────────────────────────────────────────────

@router.post("/work-orders", response_model=WorkOrderResponse)
async def create_work_order(
    data: WorkOrderCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    from plugins.production.models import ProductionOrder, ProductionOrderLine
    from plugins.inventory.models import BOM, BOMLine, StockMovement
    from sqlalchemy import func as _func

    wo = WorkOrder(
        work_order_number=data.work_order_number,
        project_id=data.project_id,
        overhead_cost=data.overhead_cost,
        notes=data.notes,
        created_by_id=current_user.id,
    )
    db.add(wo)
    await db.flush()

    for i, line in enumerate(data.lines):
        db.add(WorkOrderLine(
            work_order_id=wo.id, product_id=line.product_id,
            quantity_requested=line.quantity_requested, unit_price=line.unit_price,
        ))
        on_hand = float((await db.execute(
            select(_func.sum(StockMovement.quantity)).where(StockMovement.product_id == line.product_id)
        )).scalar() or 0)
        # Quantities from open production orders for this product (already being manufactured)
        open_pos = (await db.execute(
            select(ProductionOrder).where(
                ProductionOrder.product_id == line.product_id,
                ProductionOrder.status.in_(["pending", "approved", "partial_approved", "in_progress"]),
                ProductionOrder.is_deleted == False,
            )
        )).scalars().all()
        incoming_qty = sum(float(po.quantity_approved or po.quantity_requested) for po in open_pos)
        # Req #3: subtract quantities already promised to other open work orders (not yet delivered)
        # so we don't double-count stock that is already earmarked for a previous work order
        already_reserved = float((await db.execute(
            select(_func.coalesce(_func.sum(
                WorkOrderLine.quantity_requested - WorkOrderLine.quantity_delivered
            ), 0))
            .join(WorkOrder, WorkOrder.id == WorkOrderLine.work_order_id)
            .where(
                WorkOrderLine.product_id == line.product_id,
                WorkOrder.id != wo.id,
                WorkOrder.is_deleted == False,
                WorkOrder.status.notin_(["cancelled", "completed"]),
            )
        )).scalar() or 0)
        # net_available = on_hand + incoming - already_reserved
        shortfall = float(line.quantity_requested) - on_hand - incoming_qty + already_reserved
        if shortfall <= 0:
            continue
        po_number = f"PO-{wo.work_order_number}-{i + 1}"
        po = ProductionOrder(
            order_number=po_number, work_order_id=wo.id, product_id=line.product_id,
            quantity_requested=shortfall, status="pending",
            requested_by_id=current_user.id,
            notes=f"Auto-generated from Work Order {wo.work_order_number}",
        )
        db.add(po)
        await db.flush()
        bom_result = await db.execute(
            select(BOM).where(BOM.product_id == line.product_id, BOM.is_active == True, BOM.is_deleted == False)
            .options(selectinload(BOM.lines).selectinload(BOMLine.component)).limit(1)
        )
        bom = bom_result.scalar_one_or_none()
        if bom:
            for bom_line in bom.lines:
                name = bom_line.component_name or (bom_line.component.name if bom_line.component else f"Component #{bom_line.component_id}")
                sku = bom_line.component_sku or (bom_line.component.sku if bom_line.component else None)
                db.add(ProductionOrderLine(
                    production_order_id=po.id, component_id=bom_line.component_id,
                    component_name=name, component_sku=sku, quantity_required=bom_line.quantity,
                ))

    await db.commit()
    result = await db.execute(select(WorkOrder).where(WorkOrder.id == wo.id).options(*_WO_LOAD))
    return _wo_to_response(result.scalar_one())


@router.get("/work-orders", response_model=List[WorkOrderResponse])
async def list_work_orders(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(WorkOrder).where(WorkOrder.is_deleted == False)
        .options(*_WO_LOAD).order_by(WorkOrder.created_at.desc())
    )
    hide = _is_price_restricted(current_user)
    return [_wo_to_response(wo, hide) for wo in result.scalars().all()]


@router.get("/work-orders/{wo_id}", response_model=WorkOrderResponse)
async def get_work_order(
    wo_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(WorkOrder).where(WorkOrder.id == wo_id).options(*_WO_LOAD))
    wo = result.scalar_one_or_none()
    if not wo or wo.is_deleted:
        raise HTTPException(status_code=404, detail="Work order not found")
    return _wo_to_response(wo, _is_price_restricted(current_user))


_WO_TRANSITIONS = {
    "draft": {"in_progress", "cancelled"},
    "in_progress": {"completed", "cancelled"},
    "completed": set(),
    "cancelled": set(),
}

@router.put("/work-orders/{wo_id}", response_model=WorkOrderResponse)
async def update_work_order(
    wo_id: int,
    data: WorkOrderUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(WorkOrder).where(WorkOrder.id == wo_id).options(*_WO_LOAD))
    wo = result.scalar_one_or_none()
    if not wo or wo.is_deleted:
        raise HTTPException(status_code=404, detail="Work order not found")

    # Feature 7: optimistic locking
    if data.version is not None and data.version != getattr(wo, "version", 0):
        raise HTTPException(status_code=409, detail="This record was modified by another user. Please refresh and try again.")

    update_data = data.dict(exclude_unset=True)
    update_data.pop("version", None)

    new_status = update_data.get("status")
    if new_status and new_status != wo.status:
        allowed = _WO_TRANSITIONS.get(wo.status, set())
        if new_status not in allowed:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot move work order from '{wo.status}' to '{new_status}'. "
                       f"Allowed transitions: {sorted(allowed) or 'none'}.",
            )
        # Req #8: completing requires all lines fully delivered
        if new_status == "completed":
            incomplete = [
                l for l in wo.lines
                if float(l.quantity_delivered or 0) < float(l.quantity_requested)
            ]
            if incomplete:
                detail_parts = ", ".join(
                    f"'{l.product.name if l.product else l.product_id}': "
                    f"{float(l.quantity_delivered or 0):.0f}/{float(l.quantity_requested):.0f}"
                    for l in incomplete
                )
                raise HTTPException(
                    status_code=400,
                    detail=f"Cannot complete: undelivered lines — {detail_parts}.",
                )
        # Req #9: record who approved/confirmed this work order
        if new_status == "in_progress":
            wo.approved_by_id = current_user.id

    for field, value in update_data.items():
        setattr(wo, field, value)
    wo.version = getattr(wo, "version", 0) + 1
    await db.commit()
    result2 = await db.execute(select(WorkOrder).where(WorkOrder.id == wo_id).options(*_WO_LOAD))
    return _wo_to_response(result2.scalar_one())


@router.delete("/work-orders/{wo_id}")
async def delete_work_order(
    wo_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(WorkOrder).where(WorkOrder.id == wo_id))
    wo = result.scalar_one_or_none()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    if wo.status not in ("draft", "cancelled"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete a work order in '{wo.status}' status. "
                   "Only draft or cancelled work orders can be deleted.",
        )
    wo.soft_delete()
    await db.commit()
    return {"message": "Work order deleted"}


# ── Invoices ──────────────────────────────────────────────────────────────────

_INV_LOAD = [
    selectinload(Invoice.client),
    selectinload(Invoice.work_order),
    selectinload(Invoice.issued_by),
    selectinload(Invoice.reviewed_by),
    selectinload(Invoice.lines),
]


def _inv_to_response(inv: Invoice) -> InvoiceResponse:
    return InvoiceResponse(
        id=inv.id,
        invoice_number=inv.invoice_number,
        work_order_id=inv.work_order_id,
        work_order_number=inv.work_order.work_order_number if inv.work_order else None,
        client_id=inv.client_id,
        client_name=inv.client.name if inv.client else None,
        client_email=inv.client.email if inv.client else None,
        client_phone=inv.client.phone if inv.client else None,
        client_address=inv.client.address if inv.client else None,
        status=inv.status,
        issue_date=inv.issue_date,
        due_date=inv.due_date,
        subtotal=inv.subtotal,
        overhead_amount=getattr(inv, "overhead_amount", 0) or 0,
        tax_rate=inv.tax_rate,
        tax_amount=inv.tax_amount,
        discount_amount=inv.discount_amount,
        total_amount=inv.total_amount,
        notes=inv.notes,
        payment_terms=inv.payment_terms,
        issued_by_id=inv.issued_by_id,
        issued_by_name=(inv.issued_by.full_name or inv.issued_by.username) if inv.issued_by else None,
        reviewed_by_id=getattr(inv, "reviewed_by_id", None),
        reviewed_by_name=(inv.reviewed_by.full_name or inv.reviewed_by.username) if getattr(inv, "reviewed_by", None) else None,
        review_notes=getattr(inv, "review_notes", None),
        version=getattr(inv, "version", 0),
        lines=[
            InvoiceLineResponse(
                id=line.id, description=line.description,
                quantity=line.quantity, unit_price=line.unit_price, line_total=line.line_total,
            )
            for line in inv.lines
        ],
        created_at=inv.created_at,
    )


# ── Feature 3: Multi-WO aggregate ────────────────────────────────────────────

@router.post("/invoices/aggregate-work-orders", response_model=MultiWOAggregateResponse)
async def aggregate_work_orders(
    data: MultiWOAggregateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Aggregate product lines from multiple work orders (excluding overhead)."""
    wo_result = await db.execute(
        select(WorkOrder).where(WorkOrder.id.in_(data.work_order_ids), WorkOrder.is_deleted == False)
        .options(*_WO_LOAD)
    )
    work_orders = wo_result.scalars().all()

    if len(work_orders) != len(data.work_order_ids):
        raise HTTPException(status_code=404, detail="One or more work orders not found or deleted.")

    # Collect the distinct client IDs across all selected WOs.
    client_ids = {
        wo.project.client.id
        for wo in work_orders
        if wo.project and wo.project.client
    }
    if len(client_ids) > 1:
        raise HTTPException(
            status_code=400,
            detail="Cannot mix work orders from different clients in one invoice. "
                   "All selected work orders must belong to the same client.",
        )

    client_id = next(iter(client_ids)) if client_ids else None
    client_name = next(
        (wo.project.client.name for wo in work_orders if wo.project and wo.project.client),
        None,
    )

    # Aggregate product lines by product_id.
    # When the same product appears at different prices across WOs, use a
    # weighted-average unit price so the line_total is always accurate.
    aggregated: dict[int, dict] = {}
    for wo in work_orders:
        for line in wo.lines:
            pid = line.product_id
            qty = Decimal(str(line.quantity_requested))
            price = Decimal(str(line.unit_price))
            if pid not in aggregated:
                aggregated[pid] = {
                    "product_id": pid,
                    "sku": line.product.sku if line.product else f"P{pid}",
                    "name": line.product.name if line.product else f"Product #{pid}",
                    "quantity": Decimal("0"),
                    "weighted_total": Decimal("0"),  # sum(qty * price) for weighted avg
                }
            aggregated[pid]["quantity"] += qty
            aggregated[pid]["weighted_total"] += qty * price

    lines = []
    for v in aggregated.values():
        qty = v["quantity"]
        total = v["weighted_total"]
        avg_price = (total / qty).quantize(Decimal("0.01")) if qty else Decimal("0")
        lines.append(AggregatedInvoiceLine(
            product_id=v["product_id"], sku=v["sku"], name=v["name"],
            quantity=qty, unit_price=avg_price,
            line_total=total.quantize(Decimal("0.01")),
        ))

    return MultiWOAggregateResponse(
        lines=lines, client_id=client_id, client_name=client_name,
        work_order_ids=data.work_order_ids,
    )


@router.post("/invoices", response_model=InvoiceResponse)
async def create_invoice(
    data: InvoiceCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "accountant")),
):
    # Feature 9: Accountants always create as draft
    is_acct = _is_accountant(current_user)
    initial_status = "draft"

    client_id = data.client_id
    work_order_id = data.work_order_id
    if work_order_id and not client_id:
        wo_r = await db.execute(select(WorkOrder).where(WorkOrder.id == work_order_id).options(*_WO_LOAD))
        wo = wo_r.scalar_one_or_none()
        if wo and wo.project and wo.project.client:
            client_id = wo.project.client.id

    subtotal = sum(float(l.quantity) * float(l.unit_price) for l in data.lines)
    overhead = float(data.overhead_amount)
    tax_amount = (subtotal + overhead) * float(data.tax_rate) / 100
    total = subtotal + overhead + tax_amount - float(data.discount_amount)

    inv = Invoice(
        invoice_number=data.invoice_number,
        work_order_id=work_order_id,
        client_id=client_id,
        status=initial_status,
        issue_date=data.issue_date,
        due_date=data.due_date,
        subtotal=subtotal,
        overhead_amount=overhead,
        tax_rate=data.tax_rate,
        tax_amount=tax_amount,
        discount_amount=data.discount_amount,
        total_amount=total,
        notes=data.notes,
        payment_terms=data.payment_terms,
        issued_by_id=current_user.id,
    )
    db.add(inv)
    await db.flush()

    for line in data.lines:
        db.add(InvoiceLine(
            invoice_id=inv.id, description=line.description,
            quantity=line.quantity, unit_price=line.unit_price,
            line_total=float(line.quantity) * float(line.unit_price),
        ))

    await db.commit()

    if data.sales_order_id:
        from plugins.sales.models import SalesOrder as _LinkSO
        _so = (await db.execute(select(_LinkSO).where(_LinkSO.id == data.sales_order_id))).scalar_one_or_none()
        if _so:
            _so.invoice_id = inv.id
            await db.commit()

    if data.delivery_note_ids:
        dn_rows = (await db.execute(
            select(DeliveryNote).where(DeliveryNote.id.in_(data.delivery_note_ids))
        )).scalars().all()
        for _dn in dn_rows:
            _dn.invoice_id = inv.id
        await db.commit()

    result = await db.execute(select(Invoice).where(Invoice.id == inv.id).options(*_INV_LOAD))
    return _inv_to_response(result.scalar_one())


@router.get("/invoices", response_model=List[InvoiceResponse])
async def list_invoices(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "accountant")),
):
    result = await db.execute(
        select(Invoice).where(Invoice.is_deleted == False)
        .options(*_INV_LOAD).order_by(Invoice.created_at.desc())
    )
    return [_inv_to_response(i) for i in result.scalars().all()]


@router.get("/invoices/{inv_id}", response_model=InvoiceResponse)
async def get_invoice(
    inv_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "accountant")),
):
    result = await db.execute(select(Invoice).where(Invoice.id == inv_id).options(*_INV_LOAD))
    inv = result.scalar_one_or_none()
    if not inv or inv.is_deleted:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return _inv_to_response(inv)


@router.put("/invoices/{inv_id}/status", response_model=InvoiceResponse)
async def update_invoice_status(
    inv_id: int,
    data: InvoiceUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(Invoice).where(Invoice.id == inv_id).options(*_INV_LOAD))
    inv = result.scalar_one_or_none()
    if not inv or inv.is_deleted:
        raise HTTPException(status_code=404, detail="Invoice not found")

    # Feature 7: optimistic locking
    if data.version is not None and data.version != getattr(inv, "version", 0):
        raise HTTPException(status_code=409, detail="This record was modified by another user. Please refresh and try again.")

    _INV_TO_TRANSITIONS = {
        "draft":          {"approved", "pending_review", "cancelled"},
        "pending_review": {"approved", "draft", "cancelled"},
        "approved":       {"paid", "cancelled"},
        "paid":           set(),
        "cancelled":      set(),
    }

    is_acct = _is_accountant(current_user)
    new_status = data.status

    # Accountant: draft → pending_review, own invoices only
    if is_acct:
        if new_status and new_status not in ("pending_review",):
            raise HTTPException(status_code=403, detail="Accountants can only submit invoices for review.")
        if inv.issued_by_id != current_user.id:
            raise HTTPException(status_code=403, detail="Accountants can only submit their own invoices for review.")
        if new_status == "pending_review" and inv.status != "draft":
            raise HTTPException(status_code=400, detail="Only draft invoices can be submitted for review.")
    elif is_to(current_user):
        # TO must also follow valid transitions
        if new_status and new_status != inv.status:
            allowed = _INV_TO_TRANSITIONS.get(inv.status, set())
            if new_status not in allowed:
                raise HTTPException(
                    status_code=400,
                    detail=f"Cannot move invoice from '{inv.status}' to '{new_status}'. "
                           f"Allowed transitions: {sorted(allowed) or 'none'}.",
                )
    else:
        raise HTTPException(status_code=403, detail="Insufficient permissions")

    update_data = data.dict(exclude_unset=True)
    update_data.pop("version", None)
    for field, value in update_data.items():
        setattr(inv, field, value)
    inv.version = getattr(inv, "version", 0) + 1

    await db.commit()
    result2 = await db.execute(select(Invoice).where(Invoice.id == inv_id).options(*_INV_LOAD))
    return _inv_to_response(result2.scalar_one())


# ── Feature 9: TO invoice review ─────────────────────────────────────────────

@router.post("/invoices/{inv_id}/review", response_model=InvoiceResponse)
async def review_invoice_post(
    inv_id: int,
    decision: str,
    review_notes: str = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not is_to(current_user):
        raise HTTPException(status_code=403, detail="Only Technical Officers can review invoices")
    if decision not in ("approved", "rejected"):
        raise HTTPException(status_code=400, detail="decision must be 'approved' or 'rejected'")
    result = await db.execute(select(Invoice).where(Invoice.id == inv_id).options(*_INV_LOAD))
    inv = result.scalar_one_or_none()
    if not inv or inv.is_deleted:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if inv.status != "pending_review":
        raise HTTPException(status_code=400, detail=f"Invoice is not pending review (status: {inv.status})")
    # Accountants cannot approve their own invoices
    if inv.issued_by_id == current_user.id:
        raise HTTPException(status_code=403, detail="Cannot review your own invoice")
    inv.status = decision
    inv.reviewed_by_id = current_user.id
    inv.review_notes = review_notes
    inv.version = getattr(inv, "version", 0) + 1
    await db.commit()
    result2 = await db.execute(select(Invoice).where(Invoice.id == inv_id).options(*_INV_LOAD))
    return _inv_to_response(result2.scalar_one())


@router.delete("/invoices/{inv_id}")
async def delete_invoice(
    inv_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(Invoice).where(Invoice.id == inv_id))
    inv = result.scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found")
    inv.soft_delete()
    await db.commit()
    return {"message": "Invoice deleted"}


@router.post("/invoices/from-work-order/{wo_id}", response_model=InvoiceResponse)
async def create_invoice_from_work_order(
    wo_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(WorkOrder).where(WorkOrder.id == wo_id).options(*_WO_LOAD))
    wo = result.scalar_one_or_none()
    if not wo or wo.is_deleted:
        raise HTTPException(status_code=404, detail="Work order not found")

    from datetime import date
    today = date.today().isoformat()
    inv_number = f"INV-{today.replace('-', '')}-{wo_id:04d}"
    client_id = wo.project.client.id if wo.project and wo.project.client else None

    subtotal = sum(float(l.unit_price) * float(l.quantity_requested) for l in wo.lines)
    overhead = float(wo.overhead_cost or 0)
    total = subtotal + overhead

    inv = Invoice(
        invoice_number=inv_number, work_order_id=wo.id, client_id=client_id,
        status="draft", issue_date=today, subtotal=subtotal,
        overhead_amount=overhead,
        tax_rate=0, tax_amount=0, discount_amount=0, total_amount=total,
        issued_by_id=current_user.id,
    )
    db.add(inv)
    await db.flush()

    for line in wo.lines:
        db.add(InvoiceLine(
            invoice_id=inv.id,
            description=f"{line.product.name} ({line.product.sku})" if line.product else f"Product #{line.product_id}",
            quantity=line.quantity_requested, unit_price=line.unit_price,
            line_total=float(line.quantity_requested) * float(line.unit_price),
        ))

    await db.commit()
    result2 = await db.execute(select(Invoice).where(Invoice.id == inv.id).options(*_INV_LOAD))
    return _inv_to_response(result2.scalar_one())


# ── Feature 11: Delivery Notes ────────────────────────────────────────────────

_DN_LOAD = [
    selectinload(DeliveryNote.client),
    selectinload(DeliveryNote.work_order),
    selectinload(DeliveryNote.invoice),
    selectinload(DeliveryNote.created_by),
    selectinload(DeliveryNote.approved_by),
    selectinload(DeliveryNote.lines).selectinload(DeliveryNoteLine.product),
]


def _dn_to_response(dn: DeliveryNote) -> DeliveryNoteResponse:
    approved_by = getattr(dn, "approved_by", None)
    approved_by_name = (approved_by.full_name or approved_by.username) if approved_by else None
    return DeliveryNoteResponse(
        id=dn.id, note_number=dn.note_number,
        client_id=dn.client_id, client_name=dn.client.name if dn.client else None,
        work_order_id=dn.work_order_id,
        work_order_number=dn.work_order.work_order_number if dn.work_order else None,
        invoice_id=dn.invoice_id,
        invoice_number=dn.invoice.invoice_number if dn.invoice else None,
        delivery_date=dn.delivery_date, recipient_name=dn.recipient_name,
        recipient_signature=dn.recipient_signature, shipping_address=dn.shipping_address,
        notes=dn.notes, status=dn.status, created_by_id=dn.created_by_id,
        approved_by_id=getattr(dn, "approved_by_id", None),
        approved_by_name=approved_by_name,
        created_at=dn.created_at,
        lines=[
            DeliveryNoteLineResponse(
                id=line.id, product_id=line.product_id,
                product_name=line.product_name, product_sku=line.product_sku,
                quantity=line.quantity, unit_of_measure=line.unit_of_measure,
            )
            for line in dn.lines
        ],
    )


@router.post("/delivery-notes", response_model=DeliveryNoteResponse)
async def create_delivery_note(
    data: DeliveryNoteCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "inventory", "inventory management")),
):
    wo_lines_map: dict = {}  # product_id -> WorkOrderLine
    if data.work_order_id:
        wo_result = await db.execute(
            select(WorkOrder).where(WorkOrder.id == data.work_order_id, WorkOrder.is_deleted == False)
            .options(selectinload(WorkOrder.lines))
        )
        wo = wo_result.scalar_one_or_none()
        if not wo:
            raise HTTPException(status_code=404, detail=f"Work order {data.work_order_id} not found")
        wo_lines_map = {line.product_id: line for line in wo.lines}
        # Validate each DN line against remaining WO quantity
        for line in data.lines:
            if line.product_id and line.product_id in wo_lines_map:
                wo_line = wo_lines_map[line.product_id]
                remaining = float(wo_line.quantity_requested) - float(wo_line.quantity_delivered or 0)
                if float(line.quantity) > remaining:
                    raise HTTPException(
                        status_code=422,
                        detail=f"Quantity for '{line.product_name or line.product_id}' ({line.quantity}) "
                               f"exceeds remaining work order quantity ({remaining:.0f}).",
                    )
    if data.invoice_id:
        inv_check = (await db.execute(
            select(Invoice.id).where(Invoice.id == data.invoice_id, Invoice.is_deleted == False)
        )).scalar_one_or_none()
        if not inv_check:
            raise HTTPException(status_code=404, detail=f"Invoice {data.invoice_id} not found")

    dn = DeliveryNote(
        note_number=data.note_number, client_id=data.client_id,
        work_order_id=data.work_order_id, invoice_id=data.invoice_id,
        delivery_date=data.delivery_date, recipient_name=data.recipient_name,
        recipient_signature=data.recipient_signature, shipping_address=data.shipping_address,
        notes=data.notes, status="draft", created_by_id=current_user.id,
    )
    db.add(dn)
    await db.flush()
    for line in data.lines:
        prod_name = line.product_name
        prod_sku = line.product_sku
        if line.product_id and (not prod_name or not prod_sku):
            from plugins.inventory.models import Product
            prod = (await db.execute(select(Product).where(Product.id == line.product_id))).scalar_one_or_none()
            if prod:
                prod_name = prod_name or prod.name
                prod_sku = prod_sku or prod.sku
        db.add(DeliveryNoteLine(
            delivery_note_id=dn.id, product_id=line.product_id,
            product_name=prod_name, product_sku=prod_sku,
            quantity=line.quantity, unit_of_measure=line.unit_of_measure,
        ))
    await db.commit()
    result = await db.execute(select(DeliveryNote).where(DeliveryNote.id == dn.id).options(*_DN_LOAD))
    return _dn_to_response(result.scalar_one())


@router.get("/delivery-notes", response_model=List[DeliveryNoteResponse])
async def list_delivery_notes(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(DeliveryNote).where(DeliveryNote.is_deleted == False)
        .options(*_DN_LOAD).order_by(DeliveryNote.created_at.desc())
    )
    return [_dn_to_response(dn) for dn in result.scalars().all()]


@router.get("/delivery-notes/{dn_id}", response_model=DeliveryNoteResponse)
async def get_delivery_note(
    dn_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(DeliveryNote).where(DeliveryNote.id == dn_id).options(*_DN_LOAD))
    dn = result.scalar_one_or_none()
    if not dn or dn.is_deleted:
        raise HTTPException(status_code=404, detail="Delivery note not found")
    return _dn_to_response(dn)


_DN_TRANSITIONS = {
    "draft": {"issued", "cancelled"},
    "issued": {"delivered", "cancelled"},
    "delivered": set(),
    "cancelled": set(),
}

@router.put("/delivery-notes/{dn_id}/status", response_model=DeliveryNoteResponse)
async def update_delivery_note_status(
    dn_id: int,
    data: DeliveryNoteStatusUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "inventory", "inventory management")),
):
    new_status = data.status
    result = await db.execute(select(DeliveryNote).where(DeliveryNote.id == dn_id).options(*_DN_LOAD))
    dn = result.scalar_one_or_none()
    if not dn or dn.is_deleted:
        raise HTTPException(status_code=404, detail="Delivery note not found")
    allowed = _DN_TRANSITIONS.get(dn.status, set())
    if new_status not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot move delivery note from '{dn.status}' to '{new_status}'. "
                   f"Allowed transitions: {sorted(allowed) or 'none'}.",
        )
    if new_status == "delivered":
        from plugins.inventory.models import StockMovement as _SM, StockAdjustmentRequest as _SAR, Product as _DNProduct

        # Req #5: check stock for every product line BEFORE deducting; auto-create replenishment
        # requests for component-type shortfalls only, and block the transition if any shortfall exists.
        product_ids = sorted({dl.product_id for dl in dn.lines if dl.product_id})
        locks_acquired = []
        for pid in product_ids:
            lock = await acquire_stock_lock(pid)
            await lock.acquire()
            locks_acquired.append(lock)

        try:
            # Load product types for all line products upfront
            if product_ids:
                _dn_type_rows = (await db.execute(
                    select(_DNProduct.id, _DNProduct.product_type).where(_DNProduct.id.in_(product_ids))
                )).all()
                _dn_product_type_map = {row.id: row.product_type for row in _dn_type_rows}
            else:
                _dn_product_type_map = {}

            shortfalls = []
            for dn_line in dn.lines:
                if not dn_line.product_id:
                    continue
                avail = float((await db.execute(
                    select(func.sum(_SM.quantity)).where(_SM.product_id == dn_line.product_id)
                )).scalar() or 0)
                needed = float(dn_line.quantity)
                if avail < needed:
                    # Subtract qty already covered by existing open adjustment requests
                    existing_open = float((await db.execute(
                        select(func.sum(_SAR.quantity)).where(
                            _SAR.product_id == dn_line.product_id,
                            _SAR.status.in_(["pending", "approved"]),
                            _SAR.is_deleted == False,
                        )
                    )).scalar() or 0)
                    net_shortfall = max(0.0, needed - avail - existing_open)
                    if net_shortfall > 0:
                        shortfalls.append({
                            "product_id": dn_line.product_id,
                            "product_name": dn_line.product_name,
                            "product_type": _dn_product_type_map.get(dn_line.product_id, "finished"),
                            "needed": needed,
                            "available": avail,
                            "existing_open_requests": existing_open,
                            "shortfall": net_shortfall,
                        })

            # Only block and create adjustment requests for component shortfalls.
            # Finished-good shortfalls do not block delivery (items are manufactured to order).
            component_shortfalls = [sf for sf in shortfalls if sf["product_type"] == "component"]
            if component_shortfalls:
                req_ids = []
                for sf in component_shortfalls:
                    req = _SAR(
                        product_id=sf["product_id"],
                        quantity=sf["shortfall"],
                        movement_type="receipt",
                        reason=(
                            f"Auto-generated: insufficient stock for Delivery Note {dn.note_number} "
                            f"({sf['product_name']}: need {sf['needed']:.3f}, "
                            f"have {sf['available']:.3f})"
                        ),
                        status="pending",
                        requested_by_id=current_user.id,
                    )
                    db.add(req)
                    await db.flush()
                    req_ids.append(req.id)
                await db.commit()
                raise HTTPException(
                    status_code=400,
                    detail={
                        "code": "insufficient_stock",
                        "shortfalls": component_shortfalls,
                        "adjustment_request_ids": req_ids,
                        "message": (
                            f"Insufficient component stock for delivery. "
                            + (f"{len(req_ids)} replenishment request(s) automatically created "
                               f"(IDs: {req_ids}). " if req_ids else "")
                            + "Ensure sufficient stock before retrying."
                        ),
                    },
                )

            # All lines have sufficient stock — deduct and update WO
            dn.status = new_status
            # Req #9: record who approved/finalized this delivery note
            dn.approved_by_id = current_user.id

            # Req #6: deduct delivered quantities from stock
            for dn_line in dn.lines:
                if dn_line.product_id:
                    db.add(_SM(
                        product_id=dn_line.product_id,
                        movement_type="delivery",
                        quantity=-float(dn_line.quantity),
                        reference_id=dn.id,
                        reference_type="delivery_note",
                        notes=f"Delivered: DN {dn.note_number}",
                        performed_by_id=current_user.id,
                    ))

            # Roll up quantities to linked work order lines
            if dn.work_order_id:
                wo_result = await db.execute(
                    select(WorkOrder).where(WorkOrder.id == dn.work_order_id)
                    .options(selectinload(WorkOrder.lines))
                )
                wo = wo_result.scalar_one_or_none()
                if wo:
                    wo_lines_by_product = {line.product_id: line for line in wo.lines}
                    for dn_line in dn.lines:
                        if dn_line.product_id and dn_line.product_id in wo_lines_by_product:
                            wo_line = wo_lines_by_product[dn_line.product_id]
                            wo_line.quantity_delivered = float(wo_line.quantity_delivered or 0) + float(dn_line.quantity)

            await db.commit()

        finally:
            for lock in reversed(locks_acquired):
                lock.release()

    else:
        dn.status = new_status
        await db.commit()

    result2 = await db.execute(select(DeliveryNote).where(DeliveryNote.id == dn_id).options(*_DN_LOAD))
    return _dn_to_response(result2.scalar_one())


@router.delete("/delivery-notes/{dn_id}")
async def delete_delivery_note(
    dn_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(DeliveryNote).where(DeliveryNote.id == dn_id))
    dn = result.scalar_one_or_none()
    if not dn:
        raise HTTPException(status_code=404, detail="Delivery note not found")
    dn.soft_delete()
    await db.commit()
    return {"message": "Delivery note deleted"}
