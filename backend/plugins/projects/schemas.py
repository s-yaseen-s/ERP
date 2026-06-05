# backend/plugins/projects/schemas.py
from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime
from decimal import Decimal


class ClientCreate(BaseModel):
    name: str = Field(min_length=1)
    contact_person: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None


class ClientResponse(BaseModel):
    id: int
    name: str
    contact_person: Optional[str]
    email: Optional[str]
    phone: Optional[str]
    address: Optional[str]
    created_at: datetime

    class Config:
        from_attributes = True


class ProjectCreate(BaseModel):
    project_number: str = Field(min_length=1)
    name: str = Field(min_length=1)
    client_id: Optional[int] = None
    status: str = "active"
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    notes: Optional[str] = None


class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    client_id: Optional[int] = None
    status: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    notes: Optional[str] = None


class ProjectResponse(BaseModel):
    id: int
    project_number: str
    name: str
    client_id: Optional[int]
    client_name: Optional[str] = None
    status: str
    start_date: Optional[str]
    end_date: Optional[str]
    notes: Optional[str]
    created_at: datetime

    class Config:
        from_attributes = True


class WorkOrderLineCreate(BaseModel):
    product_id: int
    quantity_requested: Decimal = Field(gt=0)
    unit_price: Decimal = Field(default=Decimal("0.00"), ge=0)


class WorkOrderLineResponse(BaseModel):
    id: int
    product_id: int
    product_name: Optional[str] = None
    product_sku: Optional[str] = None
    quantity_requested: Decimal
    quantity_delivered: Decimal
    unit_price: Optional[Decimal] = None

    class Config:
        from_attributes = True


class WorkOrderCreate(BaseModel):
    work_order_number: str = Field(min_length=1)
    project_id: Optional[int] = None
    overhead_cost: Decimal = Field(default=Decimal("0.00"), ge=0)
    notes: Optional[str] = None
    lines: List[WorkOrderLineCreate] = []


class WorkOrderUpdate(BaseModel):
    status: Optional[str] = None
    overhead_cost: Optional[Decimal] = None
    notes: Optional[str] = None
    version: Optional[int] = None  # for optimistic locking


class WorkOrderResponse(BaseModel):
    id: int
    work_order_number: str
    project_id: Optional[int]
    project_name: Optional[str] = None
    client_name: Optional[str] = None
    client_id: Optional[int] = None
    status: str
    overhead_cost: Optional[Decimal] = None
    notes: Optional[str]
    lines: List[WorkOrderLineResponse] = []
    version: int = 0
    created_at: datetime
    created_by_name: Optional[str] = None
    approved_by_id: Optional[int] = None
    approved_by_name: Optional[str] = None
    invoice_id: Optional[int] = None
    invoice_number: Optional[str] = None
    invoice_status: Optional[str] = None
    invoice_total: Optional[Decimal] = None

    class Config:
        from_attributes = True


class InvoiceLineCreate(BaseModel):
    description: str = Field(min_length=1)
    quantity: Decimal = Field(default=Decimal("1"), gt=0)
    unit_price: Decimal = Field(ge=0)


class InvoiceLineResponse(BaseModel):
    id: int
    description: str
    quantity: Decimal
    unit_price: Decimal
    line_total: Decimal

    class Config:
        from_attributes = True


class InvoiceCreate(BaseModel):
    invoice_number: str = Field(min_length=1)
    work_order_id: Optional[int] = None
    work_order_ids: List[int] = []   # Feature 3: multi-WO
    sales_order_id: Optional[int] = None
    delivery_note_ids: List[int] = []
    client_id: Optional[int] = None
    issue_date: Optional[str] = None
    due_date: Optional[str] = None
    tax_rate: Decimal = Field(default=Decimal("0"), ge=0, le=100)
    discount_amount: Decimal = Field(default=Decimal("0"), ge=0)
    overhead_amount: Decimal = Field(default=Decimal("0"), ge=0)
    notes: Optional[str] = None
    payment_terms: Optional[str] = None
    lines: List[InvoiceLineCreate]


class InvoiceUpdate(BaseModel):
    status: Optional[str] = None
    due_date: Optional[str] = None
    notes: Optional[str] = None
    payment_terms: Optional[str] = None
    review_notes: Optional[str] = None
    version: Optional[int] = None


class InvoiceResponse(BaseModel):
    id: int
    invoice_number: str
    work_order_id: Optional[int]
    work_order_number: Optional[str] = None
    client_id: Optional[int]
    client_name: Optional[str] = None
    client_email: Optional[str] = None
    client_phone: Optional[str] = None
    client_address: Optional[str] = None
    status: str
    issue_date: Optional[str]
    due_date: Optional[str]
    subtotal: Decimal
    overhead_amount: Decimal = Decimal("0")
    tax_rate: Decimal
    tax_amount: Decimal
    discount_amount: Decimal
    total_amount: Decimal
    notes: Optional[str]
    payment_terms: Optional[str]
    issued_by_id: Optional[int]
    issued_by_name: Optional[str] = None
    reviewed_by_id: Optional[int] = None
    reviewed_by_name: Optional[str] = None
    review_notes: Optional[str] = None
    version: int = 0
    lines: List[InvoiceLineResponse] = []
    created_at: datetime

    class Config:
        from_attributes = True


# ── Feature 3: Multi-WO aggregate ────────────────────────────────────────────

class MultiWOAggregateRequest(BaseModel):
    work_order_ids: List[int]


class AggregatedInvoiceLine(BaseModel):
    product_id: int
    sku: str
    name: str
    quantity: Decimal
    unit_price: Decimal
    line_total: Decimal


class MultiWOAggregateResponse(BaseModel):
    lines: List[AggregatedInvoiceLine]
    client_id: Optional[int] = None
    client_name: Optional[str] = None
    work_order_ids: List[int] = []


# ── Feature 10: BOQ ──────────────────────────────────────────────────────────

class BOQLine(BaseModel):
    product_id: Optional[int] = None
    sku: Optional[str] = None
    name: str
    unit_of_measure: str
    total_quantity: Decimal


class BOQResponse(BaseModel):
    project_id: int
    project_name: str
    lines: List[BOQLine]
    total_items: int


# ── Feature 11: Delivery Notes ───────────────────────────────────────────────

class DeliveryNoteLineCreate(BaseModel):
    product_id: Optional[int] = None
    product_name: str
    product_sku: Optional[str] = None
    quantity: Decimal = Field(gt=0)
    unit_of_measure: str = "EA"


class DeliveryNoteLineResponse(BaseModel):
    id: int
    product_id: Optional[int]
    product_name: str
    product_sku: Optional[str]
    quantity: Decimal
    unit_of_measure: str

    class Config:
        from_attributes = True


class DeliveryNoteCreate(BaseModel):
    note_number: str = Field(min_length=1)
    client_id: Optional[int] = None
    work_order_id: Optional[int] = None
    invoice_id: Optional[int] = None
    delivery_date: Optional[str] = None
    recipient_name: Optional[str] = None
    recipient_signature: Optional[str] = None
    shipping_address: Optional[str] = None
    notes: Optional[str] = None
    lines: List[DeliveryNoteLineCreate] = []


class DeliveryNoteStatusUpdate(BaseModel):
    status: str


class DeliveryNoteResponse(BaseModel):
    id: int
    note_number: str
    client_id: Optional[int]
    client_name: Optional[str] = None
    work_order_id: Optional[int]
    work_order_number: Optional[str] = None
    invoice_id: Optional[int]
    invoice_number: Optional[str] = None
    delivery_date: Optional[str]
    recipient_name: Optional[str]
    recipient_signature: Optional[str]
    shipping_address: Optional[str]
    notes: Optional[str]
    status: str
    created_by_id: Optional[int]
    approved_by_id: Optional[int] = None
    approved_by_name: Optional[str] = None
    lines: List[DeliveryNoteLineResponse] = []
    created_at: datetime

    class Config:
        from_attributes = True
