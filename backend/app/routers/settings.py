"""Admin-managed platform settings: Blob Storage connection."""

import logging
import uuid
from datetime import datetime
from typing import Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import require_admin
from ..models import User
from ..services import log_activity
from ..settings_store import (
    SecretUnreadable,
    config_from_record,
    delete_storage_config,
    env_storage_config,
    get_storage_record,
    save_storage_config,
)
from ..storage import (
    AzureBlobStorage,
    LocalStorage,
    StorageConfig,
    build_storage,
    get_storage,
    parse_connection_string,
    storage_manager,
)

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/admin/settings", tags=["admin: settings"])

CONTAINER_RE = r"^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$"


class StorageSettingsIn(BaseModel):
    backend: Literal["azure", "local"] = "azure"
    auth_mode: Literal["connection_string", "managed_identity"] = "connection_string"
    connection_string: str | None = Field(default=None, max_length=4000)
    account_url: str | None = Field(default=None, max_length=500)
    container: str = Field(default="solution-gallery", pattern=CONTAINER_RE)
    public_endpoint: str | None = Field(default=None, max_length=500)
    sas_expiry_minutes: int = Field(default=120, ge=5, le=1440)
    max_upload_mb: int = Field(default=2048, ge=1, le=190_000)
    cors_origins: list[str] = Field(default_factory=list, max_length=20)
    apply_cors: bool = True

    @field_validator("cors_origins")
    @classmethod
    def _origins(cls, v: list[str]) -> list[str]:
        out = []
        for o in v:
            o = o.strip().rstrip("/")
            if not o:
                continue
            p = urlsplit(o)
            if o != "*" and (p.scheme not in ("http", "https") or not p.netloc or p.path):
                raise ValueError(f"'{o}' is not a valid origin (use e.g. https://gallery.contoso.com)")
            out.append(o)
        return sorted(set(out))

    @field_validator("container")
    @classmethod
    def _container(cls, v: str) -> str:
        if "--" in v:
            raise ValueError("Container names cannot contain consecutive hyphens")
        return v

    @field_validator("account_url", "public_endpoint")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        if v and not v.startswith(("http://", "https://")):
            raise ValueError("URL must start with https://")
        return v or None


class TestStep(BaseModel):
    name: str
    status: Literal["ok", "error", "warning", "skipped"]
    detail: str | None = None


class StorageTestOut(BaseModel):
    ok: bool
    steps: list[TestStep]


class StorageSettingsOut(BaseModel):
    source: Literal["ui", "environment"]
    backend: str
    auth_mode: str
    has_connection_string: bool
    account_name: str | None
    endpoint: str | None
    account_url: str | None
    container: str
    public_endpoint: str | None
    sas_expiry_minutes: int
    max_upload_mb: int
    cors_origins: list[str]
    healthy: bool
    secret_error: str | None = None
    updated_at: datetime | None = None
    updated_by: str | None = None


def _endpoint(cfg: StorageConfig) -> str | None:
    if cfg.connection_string:
        parts = parse_connection_string(cfg.connection_string)
        if parts.get("BlobEndpoint"):
            return parts["BlobEndpoint"]
        if parts.get("AccountName"):
            return f"https://{parts['AccountName']}.blob.{parts.get('EndpointSuffix', 'core.windows.net')}"
    return cfg.account_url or None


def _out(db: Session) -> StorageSettingsOut:
    rec = get_storage_record(db)
    secret_error = None
    if rec is not None:
        source = "ui"
        try:
            cfg = config_from_record(rec)
        except SecretUnreadable as exc:
            secret_error = str(exc)
            cfg = env_storage_config()
    else:
        source, cfg = "environment", env_storage_config()
    try:
        healthy = get_storage().healthy()
    except Exception:
        healthy = False
    return StorageSettingsOut(
        source=source,
        backend=cfg.backend,
        auth_mode=cfg.auth_mode,
        has_connection_string=bool(cfg.connection_string),
        account_name=cfg.account_name,
        endpoint=_endpoint(cfg),
        account_url=cfg.account_url or None,
        container=cfg.container,
        public_endpoint=cfg.public_endpoint or None,
        sas_expiry_minutes=cfg.sas_expiry_minutes,
        max_upload_mb=cfg.max_upload_mb,
        cors_origins=list(cfg.cors_origins),
        healthy=healthy,
        secret_error=secret_error,
        updated_at=rec.updated_at if rec else None,
        updated_by=rec.editor.full_name if rec and rec.editor else None,
    )


def _build_config(body: StorageSettingsIn, db: Session) -> StorageConfig:
    env = env_storage_config()
    if body.backend == "local":
        return StorageConfig(
            backend="local",
            container=body.container,
            sas_expiry_minutes=body.sas_expiry_minutes,
            max_upload_mb=body.max_upload_mb,
            local_path=env.local_path,
        )

    conn, account_url = "", ""
    if body.auth_mode == "connection_string":
        conn = (body.connection_string or "").strip()
        if not conn:  # keep the saved secret (or the environment one) when the field is left blank
            rec = get_storage_record(db)
            if rec is not None:
                try:
                    conn = config_from_record(rec).connection_string
                except SecretUnreadable:
                    conn = ""
            if not conn:
                conn = env.connection_string
        if not conn:
            raise HTTPException(400, "Enter the storage account connection string")
        parts = parse_connection_string(conn)
        if not parts.get("AccountName") and not parts.get("BlobEndpoint"):
            raise HTTPException(400, "The connection string is missing AccountName / BlobEndpoint")
        if not (parts.get("AccountKey") or parts.get("SharedAccessSignature")):
            raise HTTPException(400, "The connection string must contain an AccountKey")
    else:
        account_url = (body.account_url or "").strip().rstrip("/")
        if not account_url:
            raise HTTPException(400, "Enter the blob account URL, e.g. https://mystorage.blob.core.windows.net")

    return StorageConfig(
        backend="azure",
        connection_string=conn,
        account_url=account_url,
        container=body.container,
        public_endpoint=(body.public_endpoint or "").rstrip("/"),
        sas_expiry_minutes=body.sas_expiry_minutes,
        max_upload_mb=body.max_upload_mb,
        cors_origins=tuple(body.cors_origins),
        local_path=env.local_path,
    )


def _short(exc: Exception) -> str:
    msg = str(exc).strip().splitlines()[0] if str(exc).strip() else exc.__class__.__name__
    return msg[:300]


def run_storage_test(cfg: StorageConfig, apply_cors: bool) -> StorageTestOut:
    steps: list[TestStep] = []

    def run(name: str, fn) -> bool:
        try:
            detail = fn()
            steps.append(TestStep(name=name, status="ok", detail=detail))
            return True
        except Exception as exc:
            steps.append(TestStep(name=name, status="error", detail=_short(exc)))
            return False

    probe = f"_healthcheck/probe-{uuid.uuid4().hex}.txt"
    payload = b"solution-gallery connectivity probe"

    if cfg.backend == "local":
        storage = LocalStorage(cfg)
        run("Write / read / delete", lambda: _probe(storage, probe, payload))
        steps.append(TestStep(name="Local disk", status="warning", detail="Files are stored on the server disk. Use Azure Blob Storage in production."))
        return StorageTestOut(ok=all(s.status != "error" for s in steps), steps=steps)

    holder: dict = {}

    def connect():
        holder["s"] = build_storage(cfg, ensure_container=False)
        exists = holder["s"].container.exists()
        holder["exists"] = exists
        return f"Authenticated to account '{cfg.account_name or cfg.account_url}'"

    if not run("Connect & authenticate", connect):
        return StorageTestOut(ok=False, steps=steps)
    storage: AzureBlobStorage = holder["s"]

    def container():
        if holder["exists"]:
            return f"Container '{cfg.container}' found"
        storage.container.create_container()
        return f"Container '{cfg.container}' created"

    if not run("Container", container):
        return StorageTestOut(ok=False, steps=steps)

    def sas_check():
        storage.upload_bytes(probe, payload, "text/plain")
        url = storage.url(probe)
        storage.upload_target(probe, "test")
        if cfg.public_endpoint:
            return "Signed URLs generated (public endpoint rewrite active - fetch check skipped)"
        r = httpx.get(url, timeout=15)
        if r.status_code != 200 or r.content != payload:
            raise RuntimeError(f"Signed read URL returned HTTP {r.status_code}")
        return "Read & write SAS URLs work"

    run("Write / read / delete", lambda: _probe(storage, probe + ".rw", payload))
    run("Signed URLs (SAS)", sas_check)
    storage.delete(probe)

    if cfg.cors_origins and apply_cors:
        run("CORS for browser uploads", lambda: (storage.apply_cors(list(cfg.cors_origins)), f"Allowed: {', '.join(cfg.cors_origins)}")[1])
    elif cfg.cors_origins:
        steps.append(TestStep(name="CORS for browser uploads", status="skipped", detail="Not applied - make sure the storage account allows PUT from this site."))
    else:
        steps.append(TestStep(name="CORS for browser uploads", status="warning", detail="No origins configured - direct browser uploads will be blocked by the browser."))

    return StorageTestOut(ok=all(s.status != "error" for s in steps), steps=steps)


def _probe(storage, path: str, payload: bytes) -> str:
    storage.upload_bytes(path, payload, "text/plain")
    if storage.read_bytes(path) != payload:
        raise RuntimeError("Read-back content did not match")
    storage.delete(path)
    return "Probe blob written, read back and removed"


@router.get("/storage", response_model=StorageSettingsOut)
def get_storage_settings(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    return _out(db)


@router.post("/storage/test", response_model=StorageTestOut)
def test_storage_settings(body: StorageSettingsIn, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    return run_storage_test(_build_config(body, db), body.apply_cors)


@router.put("/storage")
def save_storage_settings(body: StorageSettingsIn, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    cfg = _build_config(body, db)
    result = run_storage_test(cfg, body.apply_cors)
    if not result.ok:
        return JSONResponse(status_code=400, content={"detail": "Connection test failed - settings were not saved", "steps": [s.model_dump() for s in result.steps]})
    save_storage_config(db, cfg, admin)
    storage_manager.invalidate()
    log_activity(db, admin, "storage_updated", detail=f"{cfg.backend}:{cfg.account_name or cfg.local_path}/{cfg.container}")
    db.commit()
    return {"settings": _out(db).model_dump(mode="json"), "test": result.model_dump()}


@router.delete("/storage", response_model=StorageSettingsOut)
def reset_storage_settings(db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    delete_storage_config(db)
    storage_manager.invalidate()
    log_activity(db, admin, "storage_updated", detail="reset to environment configuration")
    db.commit()
    return _out(db)
