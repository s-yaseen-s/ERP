# backend/plugins/production/__init__.py

def register(app):
    from .routes import router
    app.include_router(router, prefix="/api/production", tags=["production"])
