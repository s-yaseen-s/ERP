# backend/plugins/projects/__init__.py

def register(app):
    from .routes import router
    app.include_router(router, prefix="/api/projects", tags=["projects"])
