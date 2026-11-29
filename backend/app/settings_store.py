"""Persistence for UI-managed settings (currently: the storage connection)."""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from .config import get_settings
from .crypto import decrypt_secret, encrypt_secret
from .database import SessionLocal
from .models import AppSetting, User
from .storage import StorageConfig

log = logging.getLogger(__name__)

STORAGE_KEY = "storage"


class SecretUnreadable(Exception):
    """The stored secret can't be decrypted (SECRET_KEY changed)."""


def env_storage_config() -> StorageConfig:
    s = get_settings()
    return StorageConfig(
        backend=s.storage_backend,
        connection_string=s.azure_storage_connection_string,
        account_url=s.azure_storage_account_url,
        container=s.azure_storage_container,
        public_endpoint=s.azure_storage_public_endpoint,
        sas_expiry_minutes=s.sas_expiry_minutes,
        max_upload_mb=s.max_upload_mb,
        cors_origins=tuple(o.strip() for o in s.azure_storage_cors_origins.split(",") if o.strip()),
        local_path=s.local_storage_path,
    )


def get_storage_record(db: Session) -> AppSetting | None:
    return db.get(AppSetting, STORAGE_KEY)


def config_from_record(rec: AppSetting) -> StorageConfig:
    v = rec.value or {}
    secret = ""
    if rec.secret:
        secret = decrypt_secret(rec.secret) or ""
        if not secret:
            raise SecretUnreadable("Stored storage credentials cannot be decrypted (SECRET_KEY changed?)")
    env = env_storage_config()
    return StorageConfig(
        backend=v.get("backend", "azure"),
        connection_string=secret if v.get("auth_mode", "connection_string") == "connection_string" else "",
        account_url=v.get("account_url", "") or "",
        container=v.get("container") or env.container,
        public_endpoint=v.get("public_endpoint", "") or "",
        sas_expiry_minutes=int(v.get("sas_expiry_minutes") or env.sas_expiry_minutes),
        max_upload_mb=int(v.get("max_upload_mb") or env.max_upload_mb),
        cors_origins=tuple(v.get("cors_origins") or ()),
        local_path=env.local_path,
    )


def resolve_storage_config() -> tuple[StorageConfig, str]:
    """UI-managed configuration wins; otherwise environment variables."""
    try:
        with SessionLocal() as db:
            rec = get_storage_record(db)
            if rec is not None:
                return config_from_record(rec), "ui"
    except SecretUnreadable as exc:
        log.error("%s - falling back to environment storage configuration", exc)
    except Exception as exc:  # table missing before migrations, DB unavailable, ...
        log.debug("Storage settings unavailable (%s); using environment configuration", exc)
    return env_storage_config(), "environment"


def save_storage_config(db: Session, cfg: StorageConfig, user: User | None) -> AppSetting:
    rec = get_storage_record(db) or AppSetting(key=STORAGE_KEY)
    rec.value = {
        "backend": cfg.backend,
        "auth_mode": cfg.auth_mode if cfg.backend == "azure" else "connection_string",
        "account_url": cfg.account_url,
        "container": cfg.container,
        "public_endpoint": cfg.public_endpoint,
        "sas_expiry_minutes": cfg.sas_expiry_minutes,
        "max_upload_mb": cfg.max_upload_mb,
        "cors_origins": list(cfg.cors_origins),
    }
    rec.secret = encrypt_secret(cfg.connection_string) if cfg.connection_string else None
    rec.updated_by = user.id if user else None
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return rec


def delete_storage_config(db: Session) -> None:
    rec = get_storage_record(db)
    if rec:
        db.delete(rec)
        db.commit()
