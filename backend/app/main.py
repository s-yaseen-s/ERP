# backend/app/main.py
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.database import init_db, engine
from app.plugin_loader import load_plugins
from app.config import settings
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

_DEFAULT_SECRET = "your-secret-key-change-in-production"

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan events"""
    if settings.secret_key == _DEFAULT_SECRET:
        if not settings.debug:
            raise RuntimeError(
                "SECRET_KEY is set to the default insecure value. "
                "Generate one with: python -c \"import secrets; print(secrets.token_hex(32))\" "
                "and set it in your .env file."
            )
        logger.warning("WARNING: Using default SECRET_KEY — insecure. Set SECRET_KEY in .env before deploying.")

    logger.info("Initializing database...")
    await init_db()
    
    logger.info("Loading plugins...")
    load_plugins(app)
    
    yield
    
    logger.info("Shutting down...")
    await engine.dispose()

app = FastAPI(
    title="ERP System API",
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/docs" if settings.debug else None,
    redoc_url="/redoc" if settings.debug else None,
    openapi_url="/openapi.json" if settings.debug else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


_MAX_UPLOAD_MB = 10

@app.middleware("http")
async def limit_upload_size(request: Request, call_next):
    content_length = request.headers.get("content-length")
    if content_length and int(content_length) > _MAX_UPLOAD_MB * 1024 * 1024:
        return JSONResponse(status_code=413, content={"detail": f"File too large (max {_MAX_UPLOAD_MB} MB)"})
    return await call_next(request)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled exception on %s %s", request.method, request.url)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


@app.get("/")
async def root():
    return {"message": "ERP System API", "version": "0.1.0"}

@app.get("/health")
async def health():
    from app.database import AsyncSessionLocal
    from sqlalchemy import text
    try:
        async with AsyncSessionLocal() as session:
            await session.execute(text("SELECT 1"))
        return {"status": "healthy"}
    except Exception as e:
        logger.error("Health check DB ping failed: %s", e)
        return JSONResponse(status_code=503, content={"status": "unhealthy"})