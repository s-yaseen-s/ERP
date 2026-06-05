# backend/plugins/inventory/routes.py
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from app.database import get_db
from app.utils import get_current_user, require_roles, is_to, is_price_restricted, acquire_stock_lock, audit
from app.models.auth import User
from app.excel_engine import ExcelEngine, ImportResult
from .models import Product, Category, BOM, BOMLine, Warehouse, Bin, Stock, SerialNumber, Lot, StockMovement, StockAdjustmentRequest
from .schemas import (
    ProductCreate, ProductUpdate, ProductResponse, CategoryCreate, CategoryResponse,
    BOMCreate, BOMResponse, BOMLineResponse, WarehouseCreate, WarehouseResponse,
    StockAdjustment, SerialNumberCreate, SerialNumberResponse,
    StockMovementCreate, StockMovementResponse, StockSummaryItem, DeliveryCreate,
    AdjustmentRequestCreate, AdjustmentRequestReview, AdjustmentRequestResponse,
)
from typing import List, Optional
from io import BytesIO
from fastapi.responses import StreamingResponse
from decimal import Decimal

router = APIRouter()


def _is_price_restricted(user: User) -> bool:
    return is_price_restricted(user)


def _product_response(p: Product, hide_prices: bool = False) -> ProductResponse:
    return ProductResponse(
        id=p.id, sku=p.sku, name=p.name, description=p.description,
        category_id=p.category_id, product_type=p.product_type,
        unit_price=None if hide_prices else p.unit_price,
        cost_price=None if hide_prices else p.cost_price,
        overhead_per_unit=None if hide_prices else p.overhead_per_unit,
        unit_of_measure=p.unit_of_measure,
        is_serialized=p.is_serialized, is_lot_tracked=p.is_lot_tracked,
        min_stock_level=p.min_stock_level, max_stock_level=p.max_stock_level,
        status=getattr(p, "status", "active"),
        version=getattr(p, "version", 0),
        created_at=p.created_at,
    )


async def _check_missing_bom_components(db: AsyncSession, product_id: int) -> List[dict]:
    """Return issues for components in this product's active BOMs that are missing or inactive."""
    boms_result = await db.execute(
        select(BOM).where(BOM.product_id == product_id, BOM.is_deleted == False, BOM.is_active == True)
        .options(selectinload(BOM.lines))
    )
    missing = []
    for bom in boms_result.scalars().all():
        for line in bom.lines:
            if line.component_id:
                comp = (await db.execute(
                    select(Product).where(Product.id == line.component_id, Product.is_deleted == False)
                )).scalar_one_or_none()
                if not comp:
                    missing.append({
                        "sku": line.component_sku or f"ID:{line.component_id}",
                        "name": line.component_name or f"Component #{line.component_id}",
                        "reason": "not found",
                    })
                elif getattr(comp, "status", "active") != "active":
                    missing.append({"sku": comp.sku, "name": comp.name, "reason": "inactive"})
            elif line.component_sku:
                # Free-text line: resolve by SKU
                comp = (await db.execute(
                    select(Product).where(Product.sku == line.component_sku, Product.is_deleted == False)
                )).scalar_one_or_none()
                if not comp:
                    missing.append({
                        "sku": line.component_sku,
                        "name": line.component_name or line.component_sku,
                        "reason": "not found",
                    })
                elif getattr(comp, "status", "active") != "active":
                    missing.append({"sku": comp.sku, "name": comp.name, "reason": "inactive"})
    return missing


# ── Products ──────────────────────────────────────────────────────────────────

@router.post("/products", response_model=ProductResponse)
async def create_product(
    product: ProductCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    existing = (await db.execute(
        select(Product).where(Product.sku == product.sku, Product.is_deleted == False)
    )).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail=f"SKU '{product.sku}' already exists")

    ghost = (await db.execute(
        select(Product).where(Product.sku == product.sku, Product.is_deleted == True)
    )).scalar_one_or_none()
    if ghost:
        ghost.sku = f"__DEL_{ghost.id}_{product.sku}"

    product_dict = product.dict()
    db_product = Product(**product_dict)
    db.add(db_product)
    await db.flush()

    # Req #2: if activating, all BOM components must exist and be active
    if product.status == "active":
        missing = await _check_missing_bom_components(db, db_product.id)
        if missing:
            names = ", ".join(f"{m['sku']} ({m['name']}) [{m['reason']}]" for m in missing)
            await db.rollback()
            raise HTTPException(
                status_code=422,
                detail=f"Product cannot be activated — BOM component issues: {names}",
            )

    await audit(db, user_id=current_user.id, action="create", entity_type="product", entity_id=db_product.id,
                summary=f"Created {db_product.product_type} {db_product.sku}")
    await db.commit()
    await db.refresh(db_product)
    return _product_response(db_product)


@router.get("/products", response_model=List[ProductResponse])
async def list_products(
    skip: int = 0,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(Product).where(Product.is_deleted == False).offset(skip).limit(limit)
    )
    hide = _is_price_restricted(current_user)
    return [_product_response(p, hide) for p in result.scalars().all()]


@router.post("/products/import", response_model=ImportResult)
async def import_products(
    file: UploadFile = File(...),
    template_name: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    mapping = {
        "SKU": "sku", "Name": "name", "Description": "description",
        "Unit Price": "unit_price", "Cost Price": "cost_price", "Unit of Measure": "unit_of_measure",
    }
    if template_name:
        templates = await ExcelEngine.get_templates(db, "product")
        template = next((t for t in templates if t.name == template_name), None)
        if template:
            mapping = template.column_mappings

    def validator(data):
        errors = []
        if not data.get("sku"):
            errors.append("SKU is required")
        if not data.get("name"):
            errors.append("Name is required")
        product_type = str(data.get("product_type") or "finished").strip().lower()
        unit_price = float(data.get("unit_price") or 0)
        cost_price = float(data.get("cost_price") or 0)
        overhead = float(data.get("overhead_per_unit") or 0)
        min_stock = int(data.get("min_stock_level") or 0)
        max_stock = int(data.get("max_stock_level") or 0)
        if product_type != "component":
            if unit_price < cost_price:
                errors.append(f"Unit price ({unit_price}) cannot be less than cost price ({cost_price})")
            if overhead > unit_price:
                errors.append(f"Overhead ({overhead}) cannot exceed unit price ({unit_price})")
        if max_stock > 0 and min_stock > max_stock:
            errors.append(f"Min stock ({min_stock}) cannot exceed max stock ({max_stock})")
        return errors

    def transform(data):
        if "unit_price" in data and data["unit_price"]:
            data["unit_price"] = float(data["unit_price"])
        if "cost_price" in data and data["cost_price"]:
            data["cost_price"] = float(data["cost_price"])
        return data

    from app.excel_engine import ImportResult as IR
    try:
        rows = await ExcelEngine.read_excel(file)
        ir = IR(success=False, total_rows=len(rows), imported_rows=0, errors=[])
        for idx, row in enumerate(rows, start=2):
            try:
                row_lower = {k.lower().strip(): v for k, v in row.items()}
                mapped = {}
                for excel_col, field_name in mapping.items():
                    key = excel_col.lower().strip()
                    if key in row_lower:
                        mapped[field_name] = row_lower[key]
                mapped = transform(mapped)
                errs = validator(mapped)
                if errs:
                    ir.errors.append({"row": idx, "errors": errs})
                    continue
                existing = await db.execute(select(Product).where(Product.sku == mapped["sku"]))
                product = existing.scalar_one_or_none()
                if product:
                    for k, v in mapped.items():
                        setattr(product, k, v)
                else:
                    db.add(Product(**mapped))
                ir.imported_rows += 1
            except Exception as e:
                ir.errors.append({"row": idx, "errors": [str(e)]})
        if ir.errors:
            await db.rollback()
        else:
            await db.commit()
            ir.success = True
        return ir
    except Exception as e:
        await db.rollback()
        return IR(success=False, total_rows=0, imported_rows=0, errors=[{"row": 0, "errors": [str(e)]}])


@router.get("/products/export")
async def export_products(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(Product).where(Product.is_deleted == False))
    products = result.scalars().all()
    hide = _is_price_restricted(current_user)
    data = [
        {
            "sku": p.sku, "name": p.name, "description": p.description,
            "unit_price": 0 if hide else (float(p.unit_price) if p.unit_price else 0),
            "cost_price": 0 if hide else (float(p.cost_price) if p.cost_price else 0),
            "unit_of_measure": p.unit_of_measure,
        }
        for p in products
    ]
    columns = ["sku", "name", "description", "unit_price", "cost_price", "unit_of_measure"]
    headers = {"sku": "SKU", "name": "Name", "description": "Description",
               "unit_price": "Unit Price", "cost_price": "Cost Price", "unit_of_measure": "Unit of Measure"}
    output = await ExcelEngine.export_data(data, columns, headers)
    return StreamingResponse(output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=products.xlsx"})


@router.get("/products/{product_id}", response_model=ProductResponse)
async def get_product(
    product_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(Product).where(Product.id == product_id))
    product = result.scalar_one_or_none()
    if not product or product.is_deleted:
        raise HTTPException(status_code=404, detail="Product not found")
    return _product_response(product, _is_price_restricted(current_user))


@router.delete("/products/{product_id}")
async def delete_product(
    product_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(Product).where(Product.id == product_id))
    product = result.scalar_one_or_none()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    from plugins.projects.models import WorkOrder as WO, WorkOrderLine
    from plugins.production.models import ProductionOrder as PO, ProductionOrderLine

    wo_check = (await db.execute(
        select(WorkOrderLine.id).join(WO, WO.id == WorkOrderLine.work_order_id)
        .where(WorkOrderLine.product_id == product_id, WO.is_deleted == False,
               WO.status.notin_(["completed", "cancelled"])).limit(1)
    )).scalar_one_or_none()
    if wo_check:
        raise HTTPException(status_code=400, detail="Cannot delete: product is used in open work orders")

    po_fg_check = (await db.execute(
        select(PO.id).where(PO.product_id == product_id, PO.is_deleted == False,
                            PO.status.notin_(["completed", "denied"])).limit(1)
    )).scalar_one_or_none()
    if po_fg_check:
        raise HTTPException(status_code=400, detail="Cannot delete: product has active production orders")

    po_comp_check = (await db.execute(
        select(ProductionOrderLine.id).join(PO, PO.id == ProductionOrderLine.production_order_id)
        .where(ProductionOrderLine.component_id == product_id, PO.is_deleted == False,
               PO.status.notin_(["completed", "denied"])).limit(1)
    )).scalar_one_or_none()
    if po_comp_check:
        raise HTTPException(status_code=400, detail="Cannot delete: product is a component in active production orders")

    bom_check = (await db.execute(
        select(BOMLine.id).join(BOM, BOM.id == BOMLine.bom_id)
        .where(BOMLine.component_id == product_id, BOM.is_deleted == False, BOM.is_active == True).limit(1)
    )).scalar_one_or_none()
    if bom_check:
        raise HTTPException(status_code=400, detail="Cannot delete: product is referenced in an active BOM")

    sku = product.sku
    product.sku = f"__DEL_{product.id}_{product.sku}"
    product.soft_delete()
    await audit(db, user_id=current_user.id, action="delete", entity_type="product", entity_id=product_id,
                summary=f"Deleted product {sku}")
    await db.commit()
    return {"message": "Product deleted successfully"}


@router.put("/products/{product_id}", response_model=ProductResponse)
async def update_product(
    product_id: int,
    product_data: ProductUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(Product).where(Product.id == product_id))
    product = result.scalar_one_or_none()
    if not product or product.is_deleted:
        raise HTTPException(status_code=404, detail="Product not found")

    # Feature 7: optimistic locking
    if product_data.version is not None and product_data.version != getattr(product, "version", 0):
        raise HTTPException(status_code=409, detail="This record was modified by another user. Please refresh and try again.")

    update_data = product_data.dict(exclude_unset=True)
    update_data.pop("version", None)

    # Feature 2: price-cost guard (merge submitted values with current DB values, skip for components)
    new_type = update_data.get("product_type", product.product_type)
    if new_type != "component":
        new_price = update_data.get("unit_price", product.unit_price)
        new_cost = update_data.get("cost_price", product.cost_price)
        new_overhead = update_data.get("overhead_per_unit", product.overhead_per_unit)
        if new_price is not None and new_cost is not None and new_price < new_cost:
            raise HTTPException(status_code=422, detail=f"Unit price ({new_price}) cannot be less than cost ({new_cost}).")
        if new_overhead is not None and new_price is not None and new_overhead > new_price:
            raise HTTPException(status_code=422, detail=f"Overhead per unit ({new_overhead}) cannot exceed unit price ({new_price}).")

    for field, value in update_data.items():
        setattr(product, field, value)

    # Req #2: if activating, all BOM components must exist and be active
    if update_data.get("status") == "active":
        missing = await _check_missing_bom_components(db, product_id)
        if missing:
            names = ", ".join(f"{m['sku']} ({m['name']}) [{m['reason']}]" for m in missing)
            await db.rollback()
            raise HTTPException(
                status_code=422,
                detail=f"Product cannot be activated — BOM component issues: {names}",
            )

    # Req #7: if price or overhead changed, validate unit_price > BOM cost + overhead
    if ("unit_price" in update_data or "overhead_per_unit" in update_data) and product.product_type != "component":
        new_price = Decimal(str(product.unit_price or 0))
        new_overhead = Decimal(str(product.overhead_per_unit or 0))
        if new_price > 0:
            bom_res = await db.execute(
                select(BOM).where(BOM.product_id == product_id, BOM.is_active == True, BOM.is_deleted == False)
                .options(selectinload(BOM.lines).selectinload(BOMLine.component)).limit(1)
            )
            active_bom = bom_res.scalar_one_or_none()
            if active_bom:
                bom_cost = Decimal("0")
                all_have_cost = True
                for bl in active_bom.lines:
                    if bl.component and float(bl.component.cost_price or 0) > 0:
                        bom_cost += Decimal(str(bl.component.cost_price)) * bl.quantity
                    elif bl.component_id:
                        all_have_cost = False
                if all_have_cost and bom_cost > 0:
                    total_cost = bom_cost + new_overhead
                    if new_price <= total_cost:
                        await db.rollback()
                        raise HTTPException(
                            status_code=422,
                            detail=(
                                f"Unit price (${float(new_price):.2f}) must exceed total component cost "
                                f"(${float(bom_cost):.2f}) + overhead (${float(new_overhead):.2f}) "
                                f"= ${float(total_cost):.2f}."
                            ),
                        )

    product.version = getattr(product, "version", 0) + 1

    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=400, detail="SKU already exists")
    await db.refresh(product)
    return _product_response(product)


# ── Categories ────────────────────────────────────────────────────────────────

@router.post("/categories", response_model=CategoryResponse)
async def create_category(
    category: CategoryCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    db_category = Category(**category.dict())
    db.add(db_category)
    await db.commit()
    await db.refresh(db_category)
    return CategoryResponse.from_orm(db_category)


@router.get("/categories", response_model=List[CategoryResponse])
async def list_categories(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(Category).where(Category.is_deleted == False))
    return [CategoryResponse.from_orm(c) for c in result.scalars().all()]


# ── BOM helpers ───────────────────────────────────────────────────────────────

def _bom_to_response(bom: BOM) -> BOMResponse:
    return BOMResponse(
        id=bom.id, product_id=bom.product_id,
        product_name=bom.product.name if bom.product else None,
        product_sku=bom.product.sku if bom.product else None,
        version=bom.version, is_active=bom.is_active, notes=bom.notes,
        created_at=bom.created_at,
        lines=[
            BOMLineResponse(
                id=line.id, component_id=line.component_id,
                component_sku=line.component_sku or (line.component.sku if line.component else None),
                component_name=line.component_name or (line.component.name if line.component else None),
                quantity=line.quantity, unit_of_measure=line.unit_of_measure, sequence=line.sequence,
            )
            for line in sorted(bom.lines, key=lambda l: l.sequence)
        ],
    )

_BOM_LOAD = [selectinload(BOM.product), selectinload(BOM.lines).selectinload(BOMLine.component)]


@router.post("/boms", response_model=BOMResponse)
async def create_bom(
    bom_data: BOMCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    try:
        bom = BOM(product_id=bom_data.product_id, version=bom_data.version, notes=bom_data.notes)
        db.add(bom)
        await db.flush()
        for line in bom_data.lines:
            db.add(BOMLine(
                bom_id=bom.id, product_id=bom_data.product_id,
                component_id=line.component_id, component_name=line.component_name,
                component_sku=line.component_sku, quantity=line.quantity,
                unit_of_measure=line.unit_of_measure, sequence=line.sequence,
            ))
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=400, detail="A BOM with this product and version already exists")

    result = await db.execute(select(BOM).where(BOM.id == bom.id).options(*_BOM_LOAD))
    created = result.scalar_one()

    # Req #7: unit_price must exceed sum of component costs + overhead
    parent = (await db.execute(select(Product).where(Product.id == bom_data.product_id))).scalar_one_or_none()
    if parent and parent.product_type != "component" and float(parent.unit_price or 0) > 0:
        bom_cost = Decimal("0")
        all_have_cost = True
        for line in created.lines:
            if line.component and float(line.component.cost_price or 0) > 0:
                bom_cost += Decimal(str(line.component.cost_price)) * line.quantity
            elif line.component_id:
                all_have_cost = False
        if all_have_cost:
            total_cost = bom_cost + Decimal(str(parent.overhead_per_unit or 0))
            if total_cost > 0 and Decimal(str(parent.unit_price)) <= total_cost:
                await db.execute(
                    select(BOM).where(BOM.id == bom.id)  # no-op — just to keep the ORM happy
                )
                # Soft-delete the BOM we just created and reject
                created.soft_delete()
                await db.commit()
                raise HTTPException(
                    status_code=422,
                    detail=(
                        f"Unit price (${float(parent.unit_price):.2f}) must exceed total component cost "
                        f"(${float(bom_cost):.2f}) + overhead (${float(parent.overhead_per_unit or 0):.2f}) "
                        f"= ${float(total_cost):.2f}."
                    ),
                )

    return _bom_to_response(created)


@router.get("/boms", response_model=List[BOMResponse])
async def list_boms(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(BOM).where(BOM.is_deleted == False).options(*_BOM_LOAD))
    return [_bom_to_response(b) for b in result.scalars().all()]


@router.delete("/boms/{bom_id}")
async def delete_bom(
    bom_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    result = await db.execute(select(BOM).where(BOM.id == bom_id))
    bom = result.scalar_one_or_none()
    if not bom:
        raise HTTPException(status_code=404, detail="BOM not found")
    bom.soft_delete()
    await db.commit()
    return {"message": "BOM deleted"}


@router.post("/warehouses", response_model=WarehouseResponse)
async def create_warehouse(
    warehouse: WarehouseCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    db_warehouse = Warehouse(**warehouse.dict())
    db.add(db_warehouse)
    await db.commit()
    await db.refresh(db_warehouse)
    return WarehouseResponse.from_orm(db_warehouse)


@router.get("/warehouses", response_model=List[WarehouseResponse])
async def list_warehouses(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(Warehouse).where(Warehouse.is_deleted == False))
    return [WarehouseResponse.from_orm(w) for w in result.scalars().all()]


@router.post("/serial-numbers", response_model=SerialNumberResponse)
async def create_serial_number(
    serial: SerialNumberCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer")),
):
    db_serial = SerialNumber(**serial.dict())
    db.add(db_serial)
    await db.commit()
    await db.refresh(db_serial)
    return SerialNumberResponse.from_orm(db_serial)


# ── Stock Summary & Movements ─────────────────────────────────────────────────

@router.get("/stock-summary", response_model=List[StockSummaryItem])
async def get_stock_summary(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    products_result = await db.execute(
        select(Product).where(Product.is_deleted == False).order_by(Product.name)
    )
    products = products_result.scalars().all()
    sums_result = await db.execute(
        select(StockMovement.product_id, func.sum(StockMovement.quantity).label("total"))
        .group_by(StockMovement.product_id)
    )
    sums = {row.product_id: float(row.total) for row in sums_result}
    produced_result = await db.execute(
        select(StockMovement.product_id, func.sum(StockMovement.quantity).label("produced"))
        .where(StockMovement.movement_type == "production_in")
        .group_by(StockMovement.product_id)
    )
    produced = {row.product_id: float(row.produced) for row in produced_result}
    hide = _is_price_restricted(current_user)
    items = []
    for p in products:
        on_hand = Decimal(str(sums.get(p.id, 0)))
        produced_qty = Decimal(str(produced.get(p.id, 0)))
        items.append(StockSummaryItem(
            product_id=p.id, sku=p.sku, name=p.name, product_type=p.product_type,
            unit_of_measure=p.unit_of_measure,
            cost_price=None if hide else p.cost_price,
            on_hand=on_hand, produced_quantity=produced_qty,
            min_stock_level=p.min_stock_level, max_stock_level=p.max_stock_level,
            is_low=p.min_stock_level > 0 and on_hand < p.min_stock_level,
            is_over=p.max_stock_level > 0 and on_hand > p.max_stock_level,
        ))
    return items


@router.post("/stock-movements", response_model=StockMovementResponse)
async def create_stock_movement(
    data: StockMovementCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "inventory", "inventory management")),
):
    product_result = await db.execute(select(Product).where(Product.id == data.product_id))
    product = product_result.scalar_one_or_none()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    if not is_to(current_user) and product.product_type != "component":
        raise HTTPException(status_code=403,
            detail="Inventory Management may only adjust component/raw-material stock.")

    # Acquire per-product lock before reading stock so the check+write is atomic
    # within the process.  cross-process safety is provided by SQLite busy_timeout + WAL.
    lock = await acquire_stock_lock(data.product_id)
    async with lock:
        # Feature 1: stock-on-hand negativity check for outbound movements
        if float(data.quantity) < 0:
            current_stock = float((await db.execute(
                select(func.sum(StockMovement.quantity)).where(StockMovement.product_id == data.product_id)
            )).scalar() or 0)
            new_stock = current_stock + float(data.quantity)
            if new_stock < 0:
                raise HTTPException(
                    status_code=422,
                    detail=f"Insufficient stock. Available: {round(current_stock, 3)}, Requested: {abs(float(data.quantity))}.",
                )

        mv = StockMovement(
            product_id=data.product_id, movement_type=data.movement_type,
            quantity=data.quantity, notes=data.notes,
            reference_id=data.reference_id, reference_type=data.reference_type,
            performed_by_id=current_user.id,
        )
        db.add(mv)
        await db.commit()
        await db.refresh(mv)
    return StockMovementResponse.from_orm(mv)


@router.get("/stock-movements", response_model=List[StockMovementResponse])
async def list_stock_movements(
    product_id: Optional[int] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = select(StockMovement).order_by(StockMovement.created_at.desc()).limit(200)
    if product_id:
        q = q.where(StockMovement.product_id == product_id)
    result = await db.execute(q)
    return [StockMovementResponse.from_orm(m) for m in result.scalars().all()]


@router.post("/deliver", response_model=dict)
async def deliver_to_work_order(
    data: DeliveryCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "inventory", "inventory management")),
):
    from plugins.projects.models import WorkOrder, WorkOrderLine
    wo_result = await db.execute(select(WorkOrder).where(WorkOrder.id == data.work_order_id))
    wo = wo_result.scalar_one_or_none()
    if not wo or wo.is_deleted:
        raise HTTPException(status_code=404, detail="Work order not found")
    line_result = await db.execute(
        select(WorkOrderLine).where(
            WorkOrderLine.id == data.work_order_line_id,
            WorkOrderLine.work_order_id == data.work_order_id,
        )
    )
    line = line_result.scalar_one_or_none()
    if not line:
        raise HTTPException(status_code=404, detail="Work order line not found")
    remaining = float(line.quantity_requested) - float(line.quantity_delivered)
    if float(data.quantity) > remaining:
        raise HTTPException(status_code=400, detail=f"Delivery quantity exceeds remaining ({remaining})")

    lock = await acquire_stock_lock(line.product_id)
    async with lock:
        avail_result = await db.execute(
            select(func.sum(StockMovement.quantity)).where(StockMovement.product_id == line.product_id)
        )
        available = float(avail_result.scalar() or 0)
        if available < float(data.quantity):
            raise HTTPException(
                status_code=422,
                detail=f"Insufficient stock. Available: {available:.3f}, Requested: {float(data.quantity):.3f}.",
            )
        db.add(StockMovement(
            product_id=line.product_id, movement_type="delivery",
            quantity=-float(data.quantity), reference_id=wo.id,
            reference_type="work_order",
            notes=data.notes or f"Delivery for WO {wo.work_order_number}",
            performed_by_id=current_user.id,
        ))
        line.quantity_delivered = float(line.quantity_delivered) + float(data.quantity)
        await db.flush()
        lines_result = await db.execute(
            select(WorkOrderLine).where(WorkOrderLine.work_order_id == wo.id)
        )
        all_lines = lines_result.scalars().all()
        if all(float(l.quantity_delivered) >= float(l.quantity_requested) for l in all_lines):
            wo.status = "completed"
        await audit(db, user_id=current_user.id, action="deliver", entity_type="work_order", entity_id=wo.id,
                    summary=f"Delivered {float(data.quantity)} units to WO {wo.work_order_number}")
        await db.commit()
    return {"message": "Delivery recorded", "quantity_delivered": float(data.quantity)}


# ── Adjustment Requests ───────────────────────────────────────────────────────

_AR_LOAD = [
    selectinload(StockAdjustmentRequest.product),
    selectinload(StockAdjustmentRequest.requested_by),
    selectinload(StockAdjustmentRequest.reviewed_by),
]


def _ar_to_response(ar: StockAdjustmentRequest) -> AdjustmentRequestResponse:
    return AdjustmentRequestResponse(
        id=ar.id, product_id=ar.product_id,
        product_name=ar.product.name if ar.product else None,
        product_sku=ar.product.sku if ar.product else None,
        quantity=ar.quantity, movement_type=ar.movement_type, reason=ar.reason, status=ar.status,
        requested_by_id=ar.requested_by_id,
        requested_by_name=(ar.requested_by.full_name or ar.requested_by.username) if ar.requested_by else None,
        reviewed_by_id=ar.reviewed_by_id,
        reviewed_by_name=(ar.reviewed_by.full_name or ar.reviewed_by.username) if ar.reviewed_by else None,
        review_notes=ar.review_notes, production_order_id=ar.production_order_id,
        created_at=ar.created_at,
    )


@router.post("/adjustment-requests", response_model=AdjustmentRequestResponse)
async def create_adjustment_request(
    data: AdjustmentRequestCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "inventory", "inventory management")),
):
    product = (await db.execute(select(Product).where(Product.id == data.product_id))).scalar_one_or_none()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    if product.product_type != "component":
        raise HTTPException(status_code=422, detail="Stock adjustment requests can only be created for component-type products")
    ar = StockAdjustmentRequest(
        product_id=data.product_id, quantity=data.quantity,
        movement_type=data.movement_type, reason=data.reason,
        production_order_id=data.production_order_id,
        status="pending", requested_by_id=current_user.id,
    )
    db.add(ar)
    await db.commit()
    result = await db.execute(
        select(StockAdjustmentRequest).where(StockAdjustmentRequest.id == ar.id).options(*_AR_LOAD)
    )
    return _ar_to_response(result.scalar_one())


@router.get("/adjustment-requests", response_model=List[AdjustmentRequestResponse])
async def list_adjustment_requests(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(StockAdjustmentRequest).where(StockAdjustmentRequest.is_deleted == False)
        .options(*_AR_LOAD).order_by(StockAdjustmentRequest.created_at.desc())
    )
    return [_ar_to_response(ar) for ar in result.scalars().all()]


@router.put("/adjustment-requests/{req_id}/review", response_model=AdjustmentRequestResponse)
async def review_adjustment_request(
    req_id: int,
    body: AdjustmentRequestReview,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not is_to(current_user):
        raise HTTPException(status_code=403, detail="Only Technical Officers can review adjustment requests")
    if body.decision not in ("approved", "denied"):
        raise HTTPException(status_code=400, detail="decision must be 'approved' or 'denied'")
    result = await db.execute(
        select(StockAdjustmentRequest).where(StockAdjustmentRequest.id == req_id).options(*_AR_LOAD)
    )
    ar = result.scalar_one_or_none()
    if not ar:
        raise HTTPException(status_code=404, detail="Request not found")
    if ar.status != "pending":
        raise HTTPException(status_code=400, detail=f"Request is already {ar.status}")
    ar.status = body.decision
    ar.reviewed_by_id = current_user.id
    ar.review_notes = body.review_notes
    await db.commit()
    result2 = await db.execute(
        select(StockAdjustmentRequest).where(StockAdjustmentRequest.id == req_id).options(*_AR_LOAD)
    )
    return _ar_to_response(result2.scalar_one())


@router.put("/adjustment-requests/{req_id}/execute", response_model=AdjustmentRequestResponse)
async def execute_adjustment_request(
    req_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles("to", "technical officer", "inventory", "inventory management")),
):
    result = await db.execute(
        select(StockAdjustmentRequest).where(StockAdjustmentRequest.id == req_id).options(*_AR_LOAD)
    )
    ar = result.scalar_one_or_none()
    if not ar:
        raise HTTPException(status_code=404, detail="Request not found")
    if ar.status != "approved":
        raise HTTPException(status_code=400, detail="Request must be approved before execution")

    # Acquire per-product lock so the stock check+write is atomic within the process.
    lock = await acquire_stock_lock(ar.product_id)
    async with lock:
        # Feature 1: check stock for outbound adjustments
        if float(ar.quantity) < 0:
            current_stock = float((await db.execute(
                select(func.sum(StockMovement.quantity)).where(StockMovement.product_id == ar.product_id)
            )).scalar() or 0)
            if current_stock + float(ar.quantity) < 0:
                raise HTTPException(
                    status_code=422,
                    detail=f"Insufficient stock. Available: {round(current_stock, 3)}, Requested: {abs(float(ar.quantity))}.",
                )

        db.add(StockMovement(
            product_id=ar.product_id, movement_type=ar.movement_type,
            quantity=float(ar.quantity), reference_id=ar.id,
            reference_type="adjustment_request", notes=ar.reason,
            performed_by_id=current_user.id,
        ))
        ar.status = "executed"
        ar.reviewed_by_id = current_user.id
        await db.commit()

    result2 = await db.execute(
        select(StockAdjustmentRequest).where(StockAdjustmentRequest.id == req_id).options(*_AR_LOAD)
    )
    return _ar_to_response(result2.scalar_one())
