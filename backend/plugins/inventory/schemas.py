# backend/plugins/inventory/schemas.py
from pydantic import BaseModel, Field, model_validator
from typing import Optional, List
from datetime import datetime
from decimal import Decimal

class CategoryCreate(BaseModel):
    name: str
    description: Optional[str] = None
    parent_id: Optional[int] = None

class CategoryResponse(BaseModel):
    id: int
    name: str
    description: Optional[str]
    parent_id: Optional[int]
    created_at: datetime

    class Config:
        from_attributes = True

class ProductCreate(BaseModel):
    sku: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=200)
    description: Optional[str] = None
    category_id: Optional[int] = None
    product_type: str = "finished"
    unit_price: Decimal = Field(default=Decimal("0.00"), ge=0)
    cost_price: Decimal = Field(default=Decimal("0.00"), ge=0)
    overhead_per_unit: Decimal = Field(default=Decimal("0.00"), ge=0)
    unit_of_measure: str = "EA"
    is_serialized: bool = False
    is_lot_tracked: bool = False
    min_stock_level: int = Field(default=0, ge=0)
    max_stock_level: int = Field(default=0, ge=0)
    status: str = "active"  # active / draft

    @model_validator(mode="after")
    def business_rules(self):
        if self.product_type != "component":
            if self.unit_price < self.cost_price:
                raise ValueError(
                    f"Unit price ({self.unit_price}) cannot be less than cost ({self.cost_price})."
                )
            if self.overhead_per_unit > self.unit_price:
                raise ValueError(
                    f"Overhead per unit ({self.overhead_per_unit}) cannot exceed unit price ({self.unit_price})."
                )
        if self.max_stock_level > 0 and self.min_stock_level > self.max_stock_level:
            raise ValueError(
                f"Min stock level ({self.min_stock_level}) cannot be greater than max stock level ({self.max_stock_level})."
            )
        return self

class ProductResponse(BaseModel):
    id: int
    sku: str
    name: str
    description: Optional[str]
    category_id: Optional[int]
    product_type: str
    unit_price: Optional[Decimal] = None
    cost_price: Optional[Decimal] = None
    overhead_per_unit: Optional[Decimal] = None
    unit_of_measure: str
    is_serialized: bool
    is_lot_tracked: bool
    min_stock_level: int
    max_stock_level: int
    status: str = "active"
    version: int = 0
    created_at: datetime

    class Config:
        from_attributes = True

class ProductUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    description: Optional[str] = None
    product_type: Optional[str] = None
    unit_price: Optional[Decimal] = Field(default=None, ge=0)
    cost_price: Optional[Decimal] = Field(default=None, ge=0)
    overhead_per_unit: Optional[Decimal] = Field(default=None, ge=0)
    unit_of_measure: Optional[str] = None
    min_stock_level: Optional[int] = Field(default=None, ge=0)
    max_stock_level: Optional[int] = Field(default=None, ge=0)
    status: Optional[str] = None
    version: Optional[int] = None  # for optimistic locking

    @model_validator(mode="after")
    def business_rules(self):
        up = self.unit_price
        oh = self.overhead_per_unit
        mn = self.min_stock_level
        mx = self.max_stock_level
        if up is not None and oh is not None and oh > up:
            raise ValueError(
                f"Overhead per unit ({oh}) cannot exceed unit price ({up})."
            )
        if mn is not None and mx is not None and mx > 0 and mn > mx:
            raise ValueError(
                f"Min stock level ({mn}) cannot be greater than max stock level ({mx})."
            )
        return self

class BOMLineCreate(BaseModel):
    component_name: str
    component_sku: Optional[str] = None
    component_id: Optional[int] = None
    quantity: Decimal = Field(gt=0)
    unit_of_measure: str = "EA"
    sequence: int = 0

class BOMLineResponse(BaseModel):
    id: int
    component_id: Optional[int] = None
    component_sku: Optional[str] = None
    component_name: Optional[str] = None
    quantity: Decimal
    unit_of_measure: str
    sequence: int

    class Config:
        from_attributes = True

class BOMCreate(BaseModel):
    product_id: int
    version: str = "1.0"
    notes: Optional[str] = None
    lines: List[BOMLineCreate]

class BOMResponse(BaseModel):
    id: int
    product_id: int
    product_name: Optional[str] = None
    product_sku: Optional[str] = None
    version: str
    is_active: bool
    notes: Optional[str] = None
    lines: List[BOMLineResponse] = []
    created_at: datetime

    class Config:
        from_attributes = True

class WarehouseCreate(BaseModel):
    code: str
    name: str
    address: Optional[str] = None
    is_active: bool = True

class WarehouseResponse(BaseModel):
    id: int
    code: str
    name: str
    address: Optional[str]
    is_active: bool
    created_at: datetime

    class Config:
        from_attributes = True

class StockAdjustment(BaseModel):
    product_id: int
    bin_id: int
    quantity: Decimal
    lot_id: Optional[int] = None

class SerialNumberCreate(BaseModel):
    product_id: int
    serial_number: str
    bin_id: Optional[int] = None
    status: str = "available"

class SerialNumberResponse(BaseModel):
    id: int
    product_id: int
    serial_number: str
    status: str
    created_at: datetime

    class Config:
        from_attributes = True


class StockMovementCreate(BaseModel):
    product_id: int
    movement_type: str
    quantity: Decimal
    notes: Optional[str] = None
    reference_id: Optional[int] = None
    reference_type: Optional[str] = None

    @model_validator(mode="after")
    def qty_not_zero(self):
        if self.quantity == 0:
            raise ValueError("Quantity cannot be zero.")
        return self


class StockMovementResponse(BaseModel):
    id: int
    product_id: int
    movement_type: str
    quantity: Decimal
    reference_id: Optional[int]
    reference_type: Optional[str]
    notes: Optional[str]
    performed_by_id: Optional[int]
    created_at: datetime

    class Config:
        from_attributes = True


class StockSummaryItem(BaseModel):
    product_id: int
    sku: str
    name: str
    product_type: str
    unit_of_measure: str
    cost_price: Optional[Decimal] = None
    on_hand: Decimal
    produced_quantity: Decimal = Decimal("0")
    min_stock_level: int
    max_stock_level: int
    is_low: bool
    is_over: bool


class DeliveryCreate(BaseModel):
    work_order_id: int
    work_order_line_id: int
    quantity: Decimal = Field(gt=0)
    notes: Optional[str] = None


class AdjustmentRequestCreate(BaseModel):
    product_id: int
    quantity: Decimal
    movement_type: str = "receipt"
    reason: Optional[str] = None
    production_order_id: Optional[int] = None

    @model_validator(mode="after")
    def qty_not_zero(self):
        if self.quantity == 0:
            raise ValueError("Quantity cannot be zero.")
        return self

class AdjustmentRequestReview(BaseModel):
    decision: str
    review_notes: Optional[str] = None

class AdjustmentRequestResponse(BaseModel):
    id: int
    product_id: int
    product_name: Optional[str] = None
    product_sku: Optional[str] = None
    quantity: Decimal
    movement_type: str
    reason: Optional[str]
    status: str
    requested_by_id: Optional[int]
    requested_by_name: Optional[str] = None
    reviewed_by_id: Optional[int] = None
    reviewed_by_name: Optional[str] = None
    review_notes: Optional[str] = None
    production_order_id: Optional[int] = None
    created_at: datetime

    class Config:
        from_attributes = True
