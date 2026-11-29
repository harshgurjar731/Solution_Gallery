from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings, loaded from environment variables (and an optional .env file)."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Solution Gallery"
    environment: Literal["development", "production", "test"] = "development"
    log_level: str = "INFO"

    # --- Security -----------------------------------------------------------------
    secret_key: str = Field(default="change-me-in-production-please-use-a-long-random-string")
    access_token_expire_minutes: int = 60 * 12
    cookie_name: str = "sg_session"
    cookie_secure: bool = False
    allowed_origins: str = ""  # comma-separated; empty = same-origin only

    # --- Bootstrap admin (created on first start if no admin exists) ---------------
    admin_email: str = "admin@example.com"
    admin_password: str = "ChangeMe!123"
    admin_name: str = "Platform Admin"

    # --- Database -----------------------------------------------------------------
    database_url: str = "sqlite:///./data/solution_gallery.db"

    # --- Storage ------------------------------------------------------------------
    storage_backend: Literal["azure", "local"] = "local"
    azure_storage_connection_string: str = ""
    azure_storage_account_url: str = ""  # used with managed identity when no connection string
    azure_storage_container: str = "solution-gallery"
    # Optional: rewrite the blob endpoint in generated SAS URLs (e.g. Azurite in docker-compose)
    azure_storage_public_endpoint: str = ""
    # Comma-separated browser origins allowed to upload directly to Blob Storage (CORS)
    azure_storage_cors_origins: str = ""
    sas_expiry_minutes: int = 120
    upload_sas_expiry_minutes: int = 12 * 60
    local_storage_path: str = "./data/blobs"
    max_upload_mb: int = 2048

    # --- Mistral AI ---------------------------------------------------------------
    mistral_api_key: str = ""
    mistral_model: str = "mistral-large-latest"
    mistral_api_base: str = "https://api.mistral.ai/v1"

    # --- Frontend -----------------------------------------------------------------
    static_dir: str = "./static"

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
