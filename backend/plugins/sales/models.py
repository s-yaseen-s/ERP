# backend/plugins/sales/models.py
from sqlalchemy import Column, Integer, String, ForeignKey, Numeric, Text
from sqlalchemy.orm import relationship
from app.models.base import BaseModel

class SalesOrder(BaseModel):
    """Sales order model"""
    
    __tablename__ = "sales_orders"
    
    order_number = Column(String(50), unique=True, nullable=False, index=True)
    client_id = Column(Integer, ForeignKey("clients.id"), nullable=True)
    customer_name = Column(String(200), nullable=False)
    customer_email = Column(String(100), nullable=True)
    status = Column(String(20), nullable=False, default="draft")  # draft, confirmed, shipped, completed, cancelled
    total_amount = Column(Numeric(10, 2), nullable=False, default=0)
    notes = Column(Text, nullable=True)
    invoice_id = Column(Integer, ForeignKey("invoices.id"), nullable=True)

    client = relationship("Client", foreign_keys=[client_id])
    lines = relationship("SalesOrderLine", back_populates="order", cascade="all, delete-orphan")

class SalesOrderLine(BaseModel):
    """Sales order line item"""
    
    __tablename__ = "sales_order_lines"
    
    order_id = Column(Integer, ForeignKey("sales_orders.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    quantity = Column(Numeric(10, 3), nullable=False)
    unit_price = Column(Numeric(10, 2), nullable=False)
    discount = Column(Numeric(5, 2), nullable=False, default=0)
    line_total = Column(Numeric(10, 2), nullable=False)
    
    order = relationship("SalesOrder", back_populates="lines")
    product = relationship("Product")