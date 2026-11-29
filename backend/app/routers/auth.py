import time
from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import get_current_user
from ..models import User, utcnow
from ..schemas import ChangePasswordIn, LoginIn, UserOut
from ..security import create_access_token, hash_password, password_problems, verify_password
from ..services import log_activity

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _set_cookie(resp: Response, token: str) -> None:
    s = get_settings()
    resp.set_cookie(
        s.cookie_name,
        token,
        max_age=s.access_token_expire_minutes * 60,
        httponly=True,
        secure=s.cookie_secure,
        samesite="lax",
        path="/",
    )


_FAILED: dict[str, list[float]] = defaultdict(list)
_MAX_FAILS, _WINDOW = 8, 15 * 60


def _throttle_key(request: Request, email: str) -> str:
    ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (request.client.host if request.client else "?")
    return f"{ip}|{email.lower()}"


@router.post("/login", response_model=UserOut)
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    key = _throttle_key(request, body.email)
    now = time.time()
    _FAILED[key] = [t for t in _FAILED[key] if now - t < _WINDOW]
    if len(_FAILED[key]) >= _MAX_FAILS:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many failed attempts. Try again in a few minutes.")
    user = db.execute(select(User).where(func.lower(User.email) == body.email.lower())).scalar_one_or_none()
    if not user or not verify_password(body.password, user.password_hash):
        _FAILED[key].append(now)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    _FAILED.pop(key, None)
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your account has been disabled. Contact your administrator.")
    user.last_login_at = utcnow()
    log_activity(db, user, "login")
    db.commit()
    _set_cookie(response, create_access_token(user.id, user.is_admin))
    return user


@router.post("/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(get_settings().cookie_name, path="/")


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@router.post("/change-password", status_code=204)
def change_password(body: ChangePasswordIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.credentials_managed:
        raise HTTPException(400, "This administrator's email and password are managed by the server configuration (ADMIN_EMAIL / ADMIN_PASSWORD in the env file). Change them there and restart.")
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect")
    if problem := password_problems(body.new_password):
        raise HTTPException(400, problem)
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    db.commit()
