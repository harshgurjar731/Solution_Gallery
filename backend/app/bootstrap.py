"""The configuration-managed administrator.

ADMIN_EMAIL and ADMIN_PASSWORD (environment / deploy/.env) are the single source of truth for one
administrator account. On every start the app creates that account or brings it in line:
  * email changed in the env file -> the same account is renamed to the new email
  * password changed              -> the stored hash is replaced
  * always admin, always active, never asked to change its password
The account is tracked by id (app_settings 'managed_admin'), and its credentials can't be changed
from the UI - edit the env file and restart instead.
"""

from __future__ import annotations

import logging
import time

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from .config import get_settings
from .database import SessionLocal
from .models import AppSetting, User
from .security import hash_password, password_problems, verify_password

log = logging.getLogger(__name__)

SETTING_KEY = "managed_admin"
DEFAULT_PASSWORD = "ChangeMe!123"

_managed_admin_id: str | None = None


def managed_admin_id() -> str | None:
    return _managed_admin_id


def is_managed(user: User) -> bool:
    return _managed_admin_id is not None and user.id == _managed_admin_id


class AdminConfigError(RuntimeError):
    pass


def _validate(email: str, password: str) -> None:
    s = get_settings()
    if not email or "@" not in email:
        raise AdminConfigError("ADMIN_EMAIL must be set to a valid email address")
    if not password:
        raise AdminConfigError("ADMIN_PASSWORD must be set")
    if s.is_production:
        if password == DEFAULT_PASSWORD:
            raise AdminConfigError("ADMIN_PASSWORD is still the default value - set your own password in the env file")
        if problem := password_problems(password):
            raise AdminConfigError(f"ADMIN_PASSWORD is too weak: {problem}")


def _sync(db: Session, email: str, password: str, name: str) -> str:
    rec = db.get(AppSetting, SETTING_KEY)
    tracked = db.get(User, (rec.value or {}).get("user_id")) if rec else None
    by_email = db.execute(select(User).where(func.lower(User.email) == email)).scalar_one_or_none()

    user = tracked
    if user is None or (by_email is not None and by_email.id != user.id):
        # First start, or the new ADMIN_EMAIL already belongs to another account: manage that one
        user = by_email

    changes: list[str] = []
    if user is None:
        user = User(email=email, full_name=name or "Platform Admin", password_hash=hash_password(password), is_admin=True, is_active=True)
        db.add(user)
        changes.append("created")
    else:
        if user.email != email:
            changes.append(f"email {user.email} -> {email}")
            user.email = email
        if not verify_password(password, user.password_hash):
            user.password_hash = hash_password(password)
            changes.append("password updated")
        if not user.is_admin:
            user.is_admin = True
            changes.append("granted admin")
        if not user.is_active:
            user.is_active = True
            changes.append("re-activated")
    user.must_change_password = False
    db.flush()

    if rec is None:
        rec = AppSetting(key=SETTING_KEY, value={})
        db.add(rec)
    if (rec.value or {}).get("user_id") != user.id:
        if tracked is not None and tracked.id != user.id:
            log.warning("Managed administrator switched from %s to %s (the previous account keeps its current rights)", tracked.email, email)
        rec.value = {"user_id": user.id}
    db.commit()
    log.info("Managed administrator %s: %s", email, ", ".join(changes) if changes else "up to date")
    return user.id


def sync_managed_admin() -> None:
    """Create/update the administrator from ADMIN_EMAIL / ADMIN_PASSWORD. Safe with several workers."""
    global _managed_admin_id
    s = get_settings()
    email = s.admin_email.strip().lower()
    password = s.admin_password
    _validate(email, password)
    for attempt in range(5):
        try:
            with SessionLocal() as db:
                _managed_admin_id = _sync(db, email, password, s.admin_name)
            return
        except (IntegrityError, OperationalError):
            # Another worker created/updated the account at the same moment - re-read and retry
            if attempt == 4:
                raise
            time.sleep(0.3 * (attempt + 1))
