# backend/app/config.py
from pydantic_settings import BaseSettings
from pathlib import Path
from typing import List

class Settings(BaseSettings):
    """Application settings"""

    app_name: str = "ERP System"
    debug: bool = False

    # Database
    data_dir: Path = Path.home() / ".erp_system" / "data"
    database_url: str = ""

    # JWT
    secret_key: str = "your-secret-key-change-in-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 480   # 8 hours
    refresh_token_expire_days: int = 7

    # Security
    min_password_length: int = 8
    login_rate_limit: int = 10              # max login attempts per minute per IP

    # Email notifications (SMTP) — leave smtp_host empty to disable all email
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_tls: bool = True
    # Comma-separated list of email addresses that receive TO-level alerts
    notify_to_emails: List[str] = []

    # CORS — list of allowed origins (override via .env: CORS_ORIGINS='["http://myserver"]')
    cors_origins: List[str] = [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://localhost:80",
        "http://localhost",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
        "http://127.0.0.1",
    ]

    class Config:
        env_file = ".env"

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        if not self.database_url:
            db_path = self.data_dir / "erp.db"
            self.database_url = f"sqlite+aiosqlite:///{db_path}"

settings = Settings()
