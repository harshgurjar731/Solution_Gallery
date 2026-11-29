"""Blob storage abstraction.

Production uses Azure Blob Storage; local development can fall back to the filesystem.
The active configuration comes from the admin UI (stored encrypted in the database) and
falls back to environment variables. Changes propagate to every worker/replica within seconds.

All content is organised in a predictable hierarchy:

    projects/<project-slug>/
        solutions/<solution-slug>/
            content/description.md
            cover/<id>.jpg
            videos/<asset-id>/<file>
            presentations/<asset-id>/<file>
            documents/<asset-id>/<file>
            images/<asset-id>/<file>
            other/<asset-id>/<file>
            thumbnails/<asset-id>.jpg
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import os
import re
import shutil
import threading
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import BinaryIO
from urllib.parse import quote, urlsplit, urlunsplit

from .config import get_settings

log = logging.getLogger(__name__)

KIND_FOLDERS = {
    "video": "videos",
    "presentation": "presentations",
    "document": "documents",
    "image": "images",
    "link": "links",
    "other": "other",
}

BLOCK_SIZE = 8 * 1024 * 1024  # browser block size for direct uploads
CORS_METHODS = ["GET", "HEAD", "PUT", "OPTIONS"]

_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]+")


def safe_filename(name: str) -> str:
    name = os.path.basename(name or "file")
    stem, ext = os.path.splitext(name)
    stem = _SAFE_NAME.sub("-", stem).strip("-.")[:120] or "file"
    ext = _SAFE_NAME.sub("", ext)[:12]
    return f"{stem}{ext.lower()}"


def solution_prefix(project_slug: str, solution_slug: str) -> str:
    return f"projects/{project_slug}/solutions/{solution_slug}"


def asset_blob_path(project_slug: str, solution_slug: str, kind: str, asset_id: str, filename: str) -> str:
    folder = KIND_FOLDERS.get(kind, "other")
    return f"{solution_prefix(project_slug, solution_slug)}/{folder}/{asset_id}/{safe_filename(filename)}"


def thumbnail_blob_path(project_slug: str, solution_slug: str, asset_id: str) -> str:
    return f"{solution_prefix(project_slug, solution_slug)}/thumbnails/{asset_id}.jpg"


def description_blob_path(project_slug: str, solution_slug: str) -> str:
    return f"{solution_prefix(project_slug, solution_slug)}/content/description.md"


def cover_blob_path(project_slug: str, solution_slug: str, cover_id: str) -> str:
    return f"{solution_prefix(project_slug, solution_slug)}/cover/{cover_id}.jpg"


def _disposition(download_name: str | None, inline: bool) -> str | None:
    if not download_name:
        return None
    kind = "inline" if inline else "attachment"
    ascii_name = download_name.encode("ascii", "ignore").decode() or "download"
    return f"{kind}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(download_name)}"


def parse_connection_string(cs: str) -> dict[str, str]:
    return {k.strip(): v.strip() for k, v in (p.split("=", 1) for p in cs.split(";") if "=" in p)}


# ---------------------------------------------------------------------------- configuration
@dataclass(frozen=True)
class StorageConfig:
    backend: str = "local"  # azure | local
    connection_string: str = ""
    account_url: str = ""
    container: str = "solution-gallery"
    public_endpoint: str = ""
    sas_expiry_minutes: int = 120
    max_upload_mb: int = 2048
    cors_origins: tuple[str, ...] = field(default_factory=tuple)
    local_path: str = "./data/blobs"

    @property
    def auth_mode(self) -> str:
        return "connection_string" if self.connection_string else "managed_identity"

    @property
    def account_name(self) -> str | None:
        if self.connection_string:
            return parse_connection_string(self.connection_string).get("AccountName")
        if self.account_url:
            host = urlsplit(self.account_url).hostname or ""
            return host.split(".")[0] or None
        return None

    def fingerprint(self) -> str:
        return hashlib.sha256(repr(self).encode()).hexdigest()


@dataclass
class UploadTarget:
    mode: str  # azure-blocks | single-put
    url: str
    block_size: int = BLOCK_SIZE


@dataclass
class BlobProps:
    size: int
    content_type: str | None


class Storage(ABC):
    config: StorageConfig

    @abstractmethod
    def upload(self, path: str, stream: BinaryIO, content_type: str | None) -> None: ...

    def upload_bytes(self, path: str, data: bytes, content_type: str | None) -> None:
        import io

        self.upload(path, io.BytesIO(data), content_type)

    @abstractmethod
    def read_bytes(self, path: str) -> bytes: ...

    @abstractmethod
    def download_to(self, path: str, fh: BinaryIO) -> None: ...

    @abstractmethod
    def properties(self, path: str) -> BlobProps | None: ...

    @abstractmethod
    def delete(self, path: str) -> None: ...

    @abstractmethod
    def delete_prefix(self, prefix: str) -> None: ...

    @abstractmethod
    def url(self, path: str, *, download_name: str | None = None, inline: bool = True) -> str: ...

    @abstractmethod
    def upload_target(self, path: str, token: str) -> UploadTarget: ...

    def healthy(self) -> bool:
        return True


# ---------------------------------------------------------------------------- Azure Blob Storage
class AzureBlobStorage(Storage):
    def __init__(self, cfg: StorageConfig, *, ensure_container: bool = True) -> None:
        from azure.storage.blob import BlobServiceClient

        self.config = cfg
        self.container_name = cfg.container
        self._account_key: str | None = None
        self._delegation_key = None
        self._delegation_expiry = 0.0
        self._lock = threading.Lock()

        if cfg.connection_string:
            self.client = BlobServiceClient.from_connection_string(cfg.connection_string)
            self._account_key = parse_connection_string(cfg.connection_string).get("AccountKey")
        elif cfg.account_url:
            from azure.identity import DefaultAzureCredential

            self.client = BlobServiceClient(cfg.account_url, credential=DefaultAzureCredential())
        else:
            raise RuntimeError("Azure storage selected but no connection string or account URL is configured")

        self.container = self.client.get_container_client(self.container_name)
        self.public_endpoint = cfg.public_endpoint.rstrip("/")
        if ensure_container:
            try:
                if not self.container.exists():
                    self.container.create_container()
                    log.info("Created blob container %s", self.container_name)
            except Exception:  # surfaced through health checks / connection test
                log.exception("Could not verify/create blob container %s", self.container_name)
            if cfg.cors_origins:
                try:
                    self.apply_cors(list(cfg.cors_origins))
                except Exception as exc:
                    log.warning("Could not apply CORS rules: %s", exc)

    # -- data
    def upload(self, path: str, stream: BinaryIO, content_type: str | None) -> None:
        from azure.storage.blob import ContentSettings

        self.container.upload_blob(
            name=path,
            data=stream,
            overwrite=True,
            content_settings=ContentSettings(content_type=content_type or "application/octet-stream"),
            max_concurrency=4,
        )

    def read_bytes(self, path: str) -> bytes:
        return self.container.download_blob(path).readall()

    def download_to(self, path: str, fh: BinaryIO) -> None:
        self.container.download_blob(path, max_concurrency=4).readinto(fh)

    def properties(self, path: str) -> BlobProps | None:
        from azure.core.exceptions import ResourceNotFoundError

        try:
            p = self.container.get_blob_client(path).get_blob_properties()
        except ResourceNotFoundError:
            return None
        return BlobProps(size=p.size, content_type=p.content_settings.content_type if p.content_settings else None)

    def delete(self, path: str) -> None:
        try:
            self.container.delete_blob(path, delete_snapshots="include")
        except Exception as exc:  # ResourceNotFoundError and friends
            log.debug("delete %s ignored: %s", path, exc)

    def delete_prefix(self, prefix: str) -> None:
        prefix = prefix.rstrip("/") + "/"
        for blob in self.container.list_blobs(name_starts_with=prefix):
            self.delete(blob.name)

    # -- SAS
    def _user_delegation_key(self):
        with self._lock:
            now = time.time()
            if self._delegation_key is None or now > self._delegation_expiry - 600:
                start = datetime.now(timezone.utc) - timedelta(minutes=5)
                expiry = datetime.now(timezone.utc) + timedelta(hours=24)
                self._delegation_key = self.client.get_user_delegation_key(start, expiry)
                self._delegation_expiry = expiry.timestamp()
            return self._delegation_key

    def _sas_url(self, path: str, permission, minutes: int, content_disposition: str | None = None) -> str:
        from azure.storage.blob import generate_blob_sas

        kwargs = dict(
            account_name=self.client.account_name,
            container_name=self.container_name,
            blob_name=path,
            permission=permission,
            expiry=datetime.now(timezone.utc) + timedelta(minutes=minutes),
            start=datetime.now(timezone.utc) - timedelta(minutes=5),
            content_disposition=content_disposition,
        )
        if self._account_key:
            sas = generate_blob_sas(account_key=self._account_key, **kwargs)
        else:
            sas = generate_blob_sas(user_delegation_key=self._user_delegation_key(), **kwargs)

        blob_url = self.container.get_blob_client(path).url
        if self.public_endpoint:
            parts = urlsplit(blob_url)
            pub = urlsplit(self.public_endpoint)
            blob_url = urlunsplit((pub.scheme, pub.netloc, pub.path.rstrip("/") + parts.path, "", ""))
        return f"{blob_url}?{sas}"

    def url(self, path: str, *, download_name: str | None = None, inline: bool = True) -> str:
        from azure.storage.blob import BlobSasPermissions

        return self._sas_url(path, BlobSasPermissions(read=True), self.config.sas_expiry_minutes, _disposition(download_name, inline))

    def upload_target(self, path: str, token: str) -> UploadTarget:
        from azure.storage.blob import BlobSasPermissions

        minutes = get_settings().upload_sas_expiry_minutes
        return UploadTarget(mode="azure-blocks", url=self._sas_url(path, BlobSasPermissions(create=True, write=True), minutes))

    # -- management
    def apply_cors(self, origins: list[str]) -> None:
        """Ensure a CORS rule exists that lets the given browser origins read and upload blobs."""
        from azure.storage.blob import CorsRule

        origins = sorted({o.rstrip("/") for o in origins if o.strip()})
        if not origins:
            return
        props = self.client.get_service_properties()
        existing = props.get("cors") or []
        ours = CorsRule(
            allowed_origins=origins,
            allowed_methods=CORS_METHODS,
            allowed_headers=["*"],
            exposed_headers=["*"],
            max_age_in_seconds=3600,
        )
        # Keep rules that are not ours (ours = exactly our method set); replace ours
        keep = [r for r in existing if sorted(r.allowed_methods.split(",") if isinstance(r.allowed_methods, str) else r.allowed_methods) != sorted(CORS_METHODS)]
        self.client.set_service_properties(cors=(keep + [ours])[:5])

    def healthy(self) -> bool:
        try:
            self.container.get_container_properties()
            return True
        except Exception:
            return False


# ---------------------------------------------------------------------------- Local filesystem
class LocalStorage(Storage):
    def __init__(self, cfg: StorageConfig) -> None:
        self.config = cfg
        self.root = os.path.abspath(cfg.local_path)
        os.makedirs(self.root, exist_ok=True)
        self.secret = get_settings().secret_key.encode()

    def _full(self, path: str) -> str:
        full = os.path.abspath(os.path.join(self.root, path))
        if not full.startswith(self.root + os.sep):
            raise ValueError("Invalid storage path")
        return full

    def upload(self, path: str, stream: BinaryIO, content_type: str | None) -> None:
        full = self._full(path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as fh:
            shutil.copyfileobj(stream, fh, length=1024 * 1024)

    def read_bytes(self, path: str) -> bytes:
        with open(self._full(path), "rb") as fh:
            return fh.read()

    def download_to(self, path: str, fh: BinaryIO) -> None:
        with open(self._full(path), "rb") as src:
            shutil.copyfileobj(src, fh, length=1024 * 1024)

    def properties(self, path: str) -> BlobProps | None:
        full = self._full(path)
        if not os.path.isfile(full):
            return None
        return BlobProps(size=os.path.getsize(full), content_type=None)

    def delete(self, path: str) -> None:
        try:
            os.remove(self._full(path))
        except FileNotFoundError:
            pass

    def delete_prefix(self, prefix: str) -> None:
        shutil.rmtree(self._full(prefix.rstrip("/")), ignore_errors=True)

    def sign(self, path: str, exp: int, disp: str) -> str:
        msg = f"{path}|{exp}|{disp}".encode()
        return base64.urlsafe_b64encode(hmac.new(self.secret, msg, hashlib.sha256).digest()).decode().rstrip("=")

    def verify(self, path: str, exp: int, disp: str, sig: str) -> bool:
        if exp < int(time.time()):
            return False
        return hmac.compare_digest(self.sign(path, exp, disp), sig)

    def url(self, path: str, *, download_name: str | None = None, inline: bool = True) -> str:
        exp = int(time.time()) + self.config.sas_expiry_minutes * 60
        disp = "" if not download_name else ("i:" if inline else "a:") + download_name
        sig = self.sign(path, exp, disp)
        return f"/api/files/{quote(path)}?exp={exp}&d={quote(disp)}&sig={sig}"

    def upload_target(self, path: str, token: str) -> UploadTarget:
        return UploadTarget(mode="single-put", url=f"/api/uploads/local?token={quote(token)}")

    def local_path(self, path: str) -> str:
        return self._full(path)

    def healthy(self) -> bool:
        return os.access(self.root, os.W_OK)


def build_storage(cfg: StorageConfig, *, ensure_container: bool = True) -> Storage:
    if cfg.backend == "azure":
        return AzureBlobStorage(cfg, ensure_container=ensure_container)
    return LocalStorage(cfg)


# ---------------------------------------------------------------------------- manager (hot reload)
class StorageManager:
    """Caches the active storage client and rebuilds it when the configuration changes."""

    TTL_SECONDS = 10.0

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._instance: Storage | None = None
        self._fingerprint: str | None = None
        self._checked = 0.0
        self.source = "environment"

    def get(self) -> Storage:
        inst = self._instance
        if inst is not None and time.monotonic() - self._checked < self.TTL_SECONDS:
            return inst
        with self._lock:
            if self._instance is not None and time.monotonic() - self._checked < self.TTL_SECONDS:
                return self._instance
            from .settings_store import resolve_storage_config  # local import avoids a cycle

            cfg, source = resolve_storage_config()
            fp = cfg.fingerprint()
            if self._instance is None or fp != self._fingerprint:
                self._instance = build_storage(cfg)
                self._fingerprint = fp
                self.source = source
                log.info("Storage backend active: %s (%s, source=%s)", cfg.backend, cfg.account_name or cfg.local_path, source)
            self._checked = time.monotonic()
            return self._instance

    def invalidate(self) -> None:
        with self._lock:
            self._checked = 0.0


storage_manager = StorageManager()


def get_storage() -> Storage:
    return storage_manager.get()
