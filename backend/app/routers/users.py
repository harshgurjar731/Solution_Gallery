import secrets
import string

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import require_admin
from ..models import Role, Solution, User
from ..schemas import RoleIn, RoleOut, SolutionCard, UserCreate, UserCreated, UserOut, UserUpdate
from ..security import hash_password, password_problems
from ..services import effective_view, log_activity, solution_card

router = APIRouter(prefix="/api/admin", tags=["admin: users & roles"])


def _temp_password() -> str:
    alphabet = string.ascii_letters + string.digits
    while True:
        pw = "".join(secrets.choice(alphabet) for _ in range(10)) + secrets.choice("!@#$%") + secrets.choice(string.digits)
        if not password_problems(pw):
            return pw


def _roles(db: Session, ids: list[str]) -> list[Role]:
    if not ids:
        return []
    roles = list(db.execute(select(Role).where(Role.id.in_(ids))).scalars())
    if len(roles) != len(set(ids)):
        raise HTTPException(400, "One or more roles do not exist")
    return roles


# ---------------------------------------------------------------------------- users
@router.get("/users", response_model=list[UserOut])
def list_users(q: str | None = None, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    stmt = select(User).order_by(User.created_at.desc())
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(or_(func.lower(User.email).like(like), func.lower(User.full_name).like(like), func.lower(User.organization).like(like)))
    return list(db.execute(stmt).scalars())


@router.post("/users", response_model=UserCreated, status_code=201)
def create_user(body: UserCreate, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    temp = None
    password = body.password
    if password:
        if problem := password_problems(password):
            raise HTTPException(400, problem)
    else:
        password = temp = _temp_password()
    user = User(
        email=body.email.lower(),
        full_name=body.full_name.strip(),
        password_hash=hash_password(password),
        is_admin=body.is_admin,
        is_active=body.is_active,
        organization=body.organization,
        job_title=body.job_title,
        must_change_password=temp is not None,
        roles=_roles(db, body.role_ids),
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A user with this email already exists")
    log_activity(db, admin, "user_created", detail=user.email)
    db.commit()
    return UserCreated(user=UserOut.model_validate(user), temporary_password=temp)


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: str, body: UserUpdate, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    user = db.get(User, user_id) or _404()
    data = body.model_dump(exclude_unset=True)
    if user.credentials_managed and (data.get("is_admin") is False or data.get("is_active") is False):
        raise HTTPException(400, "This administrator's email and password are managed by the server configuration (ADMIN_EMAIL / ADMIN_PASSWORD in the env file). Change them there and restart.")
    if user.id == admin.id and (data.get("is_admin") is False or data.get("is_active") is False):
        raise HTTPException(400, "You cannot remove your own admin rights or disable your own account")
    if "role_ids" in data:
        user.roles = _roles(db, data.pop("role_ids") or [])
    for k, v in data.items():
        setattr(user, k, v)
    db.commit()
    return user


@router.post("/users/{user_id}/reset-password")
def reset_password(user_id: str, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    user = db.get(User, user_id) or _404()
    if user.credentials_managed:
        raise HTTPException(400, "This administrator's email and password are managed by the server configuration (ADMIN_EMAIL / ADMIN_PASSWORD in the env file). Change them there and restart.")
    temp = _temp_password()
    user.password_hash = hash_password(temp)
    user.must_change_password = True
    log_activity(db, admin, "password_reset", detail=user.email)
    db.commit()
    return {"temporary_password": temp}


@router.delete("/users/{user_id}", status_code=204)
def delete_user(user_id: str, db: Session = Depends(get_db), admin: User = Depends(require_admin)):
    user = db.get(User, user_id) or _404()
    if user.credentials_managed:
        raise HTTPException(400, "This administrator's email and password are managed by the server configuration (ADMIN_EMAIL / ADMIN_PASSWORD in the env file). Change them there and restart.")
    if user.id == admin.id:
        raise HTTPException(400, "You cannot delete your own account")
    db.delete(user)
    db.commit()


@router.get("/users/{user_id}/solutions", response_model=list[SolutionCard])
def user_solutions(user_id: str, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    """Which solutions a user can see (directly or through roles), regardless of publish state."""
    user = db.get(User, user_id) or _404()
    out = []
    for s in db.execute(select(Solution).order_by(Solution.name)).scalars():
        view = effective_view(s, user, as_admin=user.is_admin)
        if view:
            out.append(solution_card(s, view))
    return out


# ---------------------------------------------------------------------------- roles
def _role_out(r: Role) -> RoleOut:
    out = RoleOut.model_validate(r)
    out.user_count = len(r.users)
    return out


@router.get("/roles", response_model=list[RoleOut])
def list_roles(db: Session = Depends(get_db), _: User = Depends(require_admin)):
    return [_role_out(r) for r in db.execute(select(Role).order_by(Role.name)).scalars()]


@router.post("/roles", response_model=RoleOut, status_code=201)
def create_role(body: RoleIn, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    role = Role(**body.model_dump())
    db.add(role)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A role with this name already exists")
    return _role_out(role)


@router.patch("/roles/{role_id}", response_model=RoleOut)
def update_role(role_id: str, body: RoleIn, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    role = db.get(Role, role_id) or _404()
    for k, v in body.model_dump().items():
        setattr(role, k, v)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A role with this name already exists")
    return _role_out(role)


@router.delete("/roles/{role_id}", status_code=204)
def delete_role(role_id: str, db: Session = Depends(get_db), _: User = Depends(require_admin)):
    role = db.get(Role, role_id) or _404()
    db.delete(role)
    db.commit()


def _404():
    raise HTTPException(404, "Not found")
