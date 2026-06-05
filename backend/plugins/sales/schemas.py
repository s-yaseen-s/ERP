# backend/plugins/sales/schemas.py
from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime
from decimal import Decimal

class SalesOrderLineCreate(BaseModel):
    product_id: int
    quantity: Decimal = Field(gt=0)
    unit_price: Decimal = Field(ge=0)
    discount: Decimal = Field(default=Decimal("0.00"), ge=0, le=100)

class SalesOrderLineResponse(BaseModel):
    id: int
    product_id: int
    product_name: Optional[str] = None
    product_sku: Optional[str] = None
    quantity: Decimal
    unit_price: Decimal
    discount: Decimal
    line_total: Decimal

    class Config:
        from_attributes = True

class SalesOrderCreate(BaseModel):
    order_number: str = Field(min_length=1)
    client_id: Optional[int] = None
    customer_name: str = Field(min_length=1)
    customer_email: Optional[str] = None
    status: str = "draft"
    notes: Optional[str] = None
    lines: List[SalesOrderLineCreate]

class SalesOrderStatusUpdate(BaseModel):
    status: str

class SalesOrderResponse(BaseModel):
    id: int
    order_number: str
    client_id: Optional[int] = None
    customer_name: str
    customer_email: Optional[str]
    status: str
    total_amount: Decimal
    notes: Optional[str] = None
    invoice_id: Optional[int] = None
    lines: List[SalesOrderLineResponse] = []
    created_at: datetime

    class Config:
        from_attributes = True
