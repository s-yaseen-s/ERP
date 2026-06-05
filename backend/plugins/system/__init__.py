# backend/plugins/system/__init__.py
from fastapi import FastAPI
from .routes import router

def register(app: FastAPI):
    """Register system plugin"""
    app.include_router(router, prefix="/api/auth", tags=["auth"])