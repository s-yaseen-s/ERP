# backend/plugins/sales/__init__.py
from fastapi import FastAPI
from .routes import router

def register(app: FastAPI):
    """Register sales plugin"""
    app.include_router(router, prefix="/api/sales", tags=["sales"])