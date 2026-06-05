# backend/plugins/projects/models.py
from sqlalchemy import Column, Integer, String, ForeignKey, Numeric, Text, Boolean, UniqueConstraint
from sqlalchemy.orm import relationship
from app.models.base import BaseModel


class Client(BaseModel):
    """Client / customer"""

    __tablename__ = "clients"

    name = Column(String(200), nullable=False, index=True)
    contact_person = Column(String(100), nullable=True)
    email = Column(String(100), nullable=True)
    phone = Column(String(50), nullable=True)
    address = Column(Text, nullable=True)

    projects = relationship("Project", back_populates="client")


class Project(BaseModel):
    """Project linked to a client"""

    __tablename__ = "projects"

    project_number = Column(String(50), unique=True, nullable=False, index=True)
    name = Column(String(200), nullable=False)
    client_id = Column(Integer, ForeignKey("clients.id"), nullable=True)
    status = Column(String(20), nullable=False, default="active")  # active/completed/cancelled
    start_date = Column(String(20), nullable=True)
    end_date = Column(String(20), nullable=True)
    notes = Column(Text, nullable=True)

    client = relationship("Client", back_populates="projects")
    work_orders = relationship("WorkOrder", back_populates="project")


class WorkOrder(BaseModel):
    """Work order issued by TO for a project"""

    __tablename__ = "work_orders"

    work_order_number = Column(String(50), unique=True, nullable=False, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=True)
    status = Column(String(20), nullable=False, default="draft")
    # draft / confirmed / in_progress / completed / cancelled
    overhead_cost = Column(Numeric(12, 2), nullable=False, default=0)
    notes = Column(Text, nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    approved_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    version = Column(Integer, nullable=False, default=0)

    project = relationship("Project", back_populates="work_orders")
    lines = relationship("WorkOrderLine", back_populates="work_order", cascade="all, delete-orphan")
    invoices = relationship("Invoice", back_populates="work_order")
    created_by = relationship("User", foreign_keys=[created_by_id])
    approved_by = relationship("User", foreign_keys=[approved_by_id])


class WorkOrderLine(BaseModel):
    """Product line inside a work order"""

    __tablename__ = "work_order_lines"

    work_order_id = Column(Integer, ForeignKey("work_orders.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    quantity_requested = Column(Numeric(10, 3), nullable=False)
    quantity_delivered = Column(Numeric(10, 3), nullable=False, default=0)
    unit_price = Column(Numeric(12, 2), nullable=False, default=0)

    work_order = relationship("WorkOrder", back_populates="lines")
    product = relationship("Product")


class DeliveryNote(BaseModel):
    """Delivery note — generated from a work order or invoice"""
    __tablename__ = "delivery_notes"

    note_number = Column(String(50), unique=True, nullable=False, index=True)
    client_id = Column(Integer, ForeignKey("clients.id"), nullable=True)
    work_order_id = Column(Integer, ForeignKey("work_orders.id"), nullable=True)
    invoice_id = Column(Integer, ForeignKey("invoices.id"), nullable=True)
    delivery_date = Column(String(20), nullable=True)
    recipient_name = Column(String(200), nullable=True)
    recipient_signature = Column(Text, nullable=True)
    shipping_address = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    status = Column(String(20), nullable=False, default="draft")
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    approved_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    client = relationship("Client")
    work_order = relationship("WorkOrder")
    invoice = relationship("Invoice")
    created_by = relationship("User", foreign_keys=[created_by_id])
    approved_by = relationship("User", foreign_keys=[approved_by_id])
    lines = relationship("DeliveryNoteLine", back_populates="delivery_note", cascade="all, delete-orphan")


class DeliveryNoteLine(BaseModel):
    """Line item on a delivery note"""
    __tablename__ = "delivery_note_lines"

    delivery_note_id = Column(Integer, ForeignKey("delivery_notes.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=True)
    product_name = Column(String(200), nullable=False)
    product_sku = Column(String(50), nullable=True)
    quantity = Column(Numeric(10, 3), nullable=False)
    unit_of_measure = Column(String(20), nullable=False, default="EA")

    delivery_note = relationship("DeliveryNote", back_populates="lines")
    product = relationship("Product")


class Invoice(BaseModel):
    """Invoice / bill issued to a client"""

    __tablename__ = "invoices"

    invoice_number = Column(String(50), unique=True, nullable=False, index=True)
    work_order_id = Column(Integer, ForeignKey("work_orders.id"), nullable=True)
    client_id = Column(Integer, ForeignKey("clients.id"), nullable=True)
    # draft / sent / paid / cancelled
    status = Column(String(20), nullable=False, default="draft")
    issue_date = Column(String(20), nullable=True)
    due_date = Column(String(20), nullable=True)
    subtotal = Column(Numeric(12, 2), nullable=False, default=0)
    overhead_amount = Column(Numeric(12, 2), nullable=False, default=0)
    tax_rate = Column(Numeric(5, 2), nullable=False, default=0)
    tax_amount = Column(Numeric(12, 2), nullable=False, default=0)
    discount_amount = Column(Numeric(12, 2), nullable=False, default=0)
    total_amount = Column(Numeric(12, 2), nullable=False, default=0)
    notes = Column(Text, nullable=True)
    payment_terms = Column(String(200), nullable=True)
    issued_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    reviewed_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    review_notes = Column(Text, nullable=True)
    version = Column(Integer, nullable=False, default=0)

    work_order = relationship("WorkOrder", back_populates="invoices")
    client = relationship("Client")
    issued_by = relationship("User", foreign_keys=[issued_by_id])
    reviewed_by = relationship("User", foreign_keys=[reviewed_by_id])
    lines = relationship("InvoiceLine", back_populates="invoice", cascade="all, delete-orphan")


class InvoiceLine(BaseModel):
    """Single line item on an invoice"""

    __tablename__ = "invoice_lines"

    invoice_id = Column(Integer, ForeignKey("invoices.id"), nullable=False)
    description = Column(String(500), nullable=False)
    quantity = Column(Numeric(10, 3), nullable=False, default=1)
    unit_price = Column(Numeric(12, 2), nullable=False, default=0)
    line_total = Column(Numeric(12, 2), nullable=False, default=0)

    invoice = relationship("Invoice", back_populates="lines")
