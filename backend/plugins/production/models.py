# backend/plugins/production/models.py
from sqlalchemy import Column, Integer, String, ForeignKey, Numeric, Text
from sqlalchemy.orm import relationship
from app.models.base import BaseModel


class ProductionOrder(BaseModel):
    """Production order — requested by production, approved by TO"""

    __tablename__ = "production_orders"

    order_number = Column(String(50), unique=True, nullable=False, index=True)
    work_order_id = Column(Integer, ForeignKey("work_orders.id"), nullable=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    quantity_requested = Column(Numeric(10, 3), nullable=False)
    quantity_approved = Column(Numeric(10, 3), nullable=True)
    quantity_produced = Column(Numeric(10, 3), nullable=False, default=0)
    # pending → approved / partial_approved / denied → in_progress → completed
    status = Column(String(20), nullable=False, default="pending")
    requested_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    approved_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    notes = Column(Text, nullable=True)
    approval_notes = Column(Text, nullable=True)

    product = relationship("Product")
    work_order = relationship("WorkOrder")
    requested_by = relationship("User", foreign_keys=[requested_by_id])
    approved_by = relationship("User", foreign_keys=[approved_by_id])
    lines = relationship(
        "ProductionOrderLine",
        back_populates="production_order",
        cascade="all, delete-orphan",
    )


class ProductionOrderLine(BaseModel):
    """BOM-derived component line for a production order"""

    __tablename__ = "production_order_lines"

    production_order_id = Column(Integer, ForeignKey("production_orders.id"), nullable=False)
    component_id = Column(Integer, ForeignKey("products.id"), nullable=True)
    component_name = Column(String(200), nullable=False)
    component_sku = Column(String(50), nullable=True)
    quantity_required = Column(Numeric(10, 3), nullable=False)
    quantity_consumed = Column(Numeric(10, 3), nullable=False, default=0)

    production_order = relationship("ProductionOrder", back_populates="lines")
    component = relationship("Product", foreign_keys=[component_id])
