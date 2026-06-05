# backend/plugins/inventory/__init__.py
from fastapi import FastAPI
from .routes import router

def register(app: FastAPI):
    """Register inventory plugin"""
    app.include_router(router, prefix="/api/inventory", tags=["inventory"])