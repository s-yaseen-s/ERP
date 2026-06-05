# backend/plugins/inventory/models.py
from sqlalchemy import Column, Integer, String, ForeignKey, Numeric, Boolean, Text
from sqlalchemy.orm import relationship
from app.models.base import BaseModel

class Category(BaseModel):
    """Product category"""
    
    __tablename__ = "categories"
    
    name = Column(String(100), nullable=False, index=True)
    description = Column(Text, nullable=True)
    parent_id = Column(Integer, ForeignKey("categories.id"), nullable=True)
    
    parent = relationship("Category", remote_side="Category.id", backref="children")
    products = relationship("Product", back_populates="category")

class Product(BaseModel):
    """Product model"""
    
    __tablename__ = "products"
    
    sku = Column(String(50), unique=True, nullable=False, index=True)
    name = Column(String(200), nullable=False, index=True)
    description = Column(Text, nullable=True)
    category_id = Column(Integer, ForeignKey("categories.id"), nullable=True)
    product_type = Column(String(20), nullable=False, default="finished")  # finished | component
    unit_price = Column(Numeric(10, 2), nullable=False, default=0)
    cost_price = Column(Numeric(10, 2), nullable=False, default=0)
    unit_of_measure = Column(String(20), nullable=False, default="EA")
    is_serialized = Column(Boolean, default=False, nullable=False)
    is_lot_tracked = Column(Boolean, default=False, nullable=False)
    min_stock_level = Column(Integer, default=0, nullable=False)
    max_stock_level = Column(Integer, default=0, nullable=False)
    overhead_per_unit = Column(Numeric(10, 2), nullable=False, default=0)
    status = Column(String(20), nullable=False, default="active")  # active / draft
    version = Column(Integer, nullable=False, default=0)

    category = relationship("Category", back_populates="products")
    stock_entries = relationship("Stock", back_populates="product")
    bom_lines = relationship("BOMLine", foreign_keys="BOMLine.product_id", back_populates="product")
    parent_boms = relationship("BOMLine", foreign_keys="BOMLine.component_id", back_populates="component")

class Warehouse(BaseModel):
    """Warehouse model"""
    
    __tablename__ = "warehouses"
    
    code = Column(String(20), unique=True, nullable=False, index=True)
    name = Column(String(100), nullable=False)
    address = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    
    bins = relationship("Bin", back_populates="warehouse")

class Bin(BaseModel):
    """Storage bin/location"""
    
    __tablename__ = "bins"
    
    warehouse_id = Column(Integer, ForeignKey("warehouses.id"), nullable=False)
    code = Column(String(50), nullable=False, index=True)
    name = Column(String(100), nullable=False)
    aisle = Column(String(20), nullable=True)
    rack = Column(String(20), nullable=True)
    shelf = Column(String(20), nullable=True)
    
    warehouse = relationship("Warehouse", back_populates="bins")
    stock_entries = relationship("Stock", back_populates="bin")

class Stock(BaseModel):
    """Stock/inventory record"""
    
    __tablename__ = "stock"
    
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    bin_id = Column(Integer, ForeignKey("bins.id"), nullable=False)
    quantity = Column(Numeric(10, 3), nullable=False, default=0)
    reserved_quantity = Column(Numeric(10, 3), nullable=False, default=0)
    lot_id = Column(Integer, ForeignKey("lots.id"), nullable=True)
    
    product = relationship("Product", back_populates="stock_entries")
    bin = relationship("Bin", back_populates="stock_entries")
    lot = relationship("Lot", back_populates="stock_entries")

class SerialNumber(BaseModel):
    """Serial number tracking"""
    
    __tablename__ = "serial_numbers"
    
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    serial_number = Column(String(100), unique=True, nullable=False, index=True)
    bin_id = Column(Integer, ForeignKey("bins.id"), nullable=True)
    status = Column(String(20), nullable=False, default="available")  # available, reserved, sold
    
    product = relationship("Product")
    bin = relationship("Bin")

class Lot(BaseModel):
    """Lot/batch tracking"""
    
    __tablename__ = "lots"
    
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    lot_number = Column(String(100), nullable=False, index=True)
    manufacture_date = Column(String(20), nullable=True)
    expiry_date = Column(String(20), nullable=True)
    
    product = relationship("Product")
    stock_entries = relationship("Stock", back_populates="lot")

class BOM(BaseModel):
    """Bill of Materials header"""
    
    __tablename__ = "boms"
    
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    version = Column(String(20), nullable=False, default="1.0")
    is_active = Column(Boolean, default=True, nullable=False)
    notes = Column(Text, nullable=True)
    
    product = relationship("Product")
    lines = relationship("BOMLine", back_populates="bom", cascade="all, delete-orphan")

class StockMovement(BaseModel):
    """Tracks all inventory movements (production, receipt, delivery, adjustment)"""

    __tablename__ = "stock_movements"

    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    movement_type = Column(String(30), nullable=False)
    # production_out / production_in / receipt / issue / delivery / adjustment
    quantity = Column(Numeric(10, 3), nullable=False)  # positive = in, negative = out
    reference_id = Column(Integer, nullable=True)
    reference_type = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)
    performed_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    product = relationship("Product")
    performed_by = relationship("User", foreign_keys=[performed_by_id])


class BOMLine(BaseModel):
    """Bill of Materials line item"""

    __tablename__ = "bom_lines"

    bom_id = Column(Integer, ForeignKey("boms.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)  # Parent product
    component_id = Column(Integer, ForeignKey("products.id"), nullable=True)  # Optional link to product
    component_name = Column(String(200), nullable=True)  # Free-text component name
    component_sku = Column(String(50), nullable=True)    # Free-text component SKU
    quantity = Column(Numeric(10, 3), nullable=False)
    unit_of_measure = Column(String(20), nullable=False, default="EA")
    sequence = Column(Integer, default=0, nullable=False)
    notes = Column(Text, nullable=True)
    
    bom = relationship("BOM", back_populates="lines")
    product = relationship("Product", foreign_keys=[product_id], back_populates="bom_lines")
    component = relationship("Product", foreign_keys=[component_id], back_populates="parent_boms")


class StockAdjustmentRequest(BaseModel):
    """Stock adjustment that requires TO approval before being applied"""

    __tablename__ = "stock_adjustment_requests"

    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    quantity = Column(Numeric(10, 3), nullable=False)
    movement_type = Column(String(20), nullable=False, default="receipt")
    reason = Column(Text, nullable=True)
    status = Column(String(20), nullable=False, default="pending")  # pending/approved/denied/executed
    requested_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    reviewed_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    review_notes = Column(Text, nullable=True)
    production_order_id = Column(Integer, ForeignKey("production_orders.id"), nullable=True)

    product = relationship("Product")
    requested_by = relationship("User", foreign_keys=[requested_by_id])
    reviewed_by = relationship("User", foreign_keys=[reviewed_by_id])