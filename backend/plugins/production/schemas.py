# backend/plugins/production/schemas.py
from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime
from decimal import Decimal


class ProductionOrderLineCreate(BaseModel):
    component_name: str
    component_sku: Optional[str] = None
    component_id: Optional[int] = None
    quantity_required: Decimal = Field(gt=0)


class ProductionOrderLineResponse(BaseModel):
    id: int
    component_id: Optional[int]
    component_name: str
    component_sku: Optional[str]
    quantity_required: Decimal
    quantity_consumed: Decimal

    class Config:
        from_attributes = True


class ProductionOrderCreate(BaseModel):
    order_number: str = Field(min_length=1)
    work_order_id: Optional[int] = None
    product_id: int
    quantity_requested: Decimal = Field(gt=0)
    notes: Optional[str] = None
    lines: List[ProductionOrderLineCreate] = []


class ApprovalDecision(BaseModel):
    decision: str  # "approved" | "partial_approved" | "denied"
    quantity_approved: Optional[Decimal] = Field(default=None, gt=0)
    approval_notes: Optional[str] = None


class ProductionOrderResponse(BaseModel):
    id: int
    order_number: str
    work_order_id: Optional[int]
    work_order_number: Optional[str] = None
    product_id: int
    product_name: Optional[str] = None
    product_sku: Optional[str] = None
    quantity_requested: Decimal
    quantity_approved: Optional[Decimal]
    quantity_produced: Decimal
    status: str
    requested_by_id: Optional[int]
    requested_by_name: Optional[str] = None
    approved_by_id: Optional[int]
    approved_by_name: Optional[str] = None
    notes: Optional[str]
    approval_notes: Optional[str]
    lines: List[ProductionOrderLineResponse] = []
    created_at: datetime

    class Config:
        from_attributes = True
