import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select, text

from .config import get_settings
from .database import SessionLocal, engine
from .models import User
from .routers import ai, auth, files, gallery, projects, settings as settings_router, solutions, stats, uploads, users
from .security import hash_password
from .storage import get_storage

settings = get_settings()
logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("solution_gallery")


def bootstrap_admin() -> None:
    with SessionLocal() as db:
        has_admin = db.scalar(select(func.count()).select_from(User).where(User.is_admin.is_(True)))
        if has_admin:
            return
        email = settings.admin_email.lower()
        existing = db.execute(select(User).where(func.lower(User.email) == email)).scalar_one_or_none()
        if existing:
            existing.is_admin = True
        else:
            db.add(
                User(
                    email=email,
                    full_name=settings.admin_name,
                    password_hash=hash_password(settings.admin_password),
                    is_admin=True,
                    must_change_password=settings.is_production,
                )
            )
        db.commit()
        log.info("Bootstrap administrator ensured: %s", email)


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.is_production and settings.secret_key.startswith("change-me"):
        raise RuntimeError("SECRET_KEY must be set in production")
    if os.getenv("AUTO_CREATE_TABLES", "false").lower() == "true":
        from .database import Base

        Base.metadata.create_all(engine)
    bootstrap_admin()
    try:
        storage = get_storage()
        log.info("Solution Gallery started (env=%s, storage=%s)", settings.environment, storage.config.backend)
    except Exception:
        # Keep the app up so an administrator can fix the connection from Settings -> Storage
        log.exception("Storage is not available - configure it in the admin console (Settings -> Storage)")
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None if settings.is_production else "/api/docs",
    redoc_url=None,
    openapi_url=None if settings.is_production else "/api/openapi.json",
)

app.add_middleware(GZipMiddleware, minimum_size=1024)
if settings.cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if settings.cookie_secure:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    errors = exc.errors()
    first = errors[0] if errors else {}
    loc = ".".join(str(p) for p in first.get("loc", []) if p not in ("body", "query"))
    msg = first.get("msg", "Invalid request").removeprefix("Value error, ")
    return JSONResponse(status_code=422, content={"detail": f"{loc}: {msg}" if loc else msg, "errors": jsonable(errors)})


def jsonable(errors):
    return [{"loc": e.get("loc"), "msg": e.get("msg"), "type": e.get("type")} for e in errors]


for r in (
    auth.router,
    users.router,
    projects.router,
    solutions.router,
    gallery.router,
    ai.router,
    stats.router,
    settings_router.router,
    uploads.router,
    files.router,
):
    app.include_router(r)


@app.get("/api/health", tags=["health"])
def health():
    return {"status": "ok"}


@app.get("/api/health/ready", tags=["health"])
def ready():
    checks = {}
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except Exception:
        checks["database"] = "error"
    try:
        checks["storage"] = "ok" if get_storage().healthy() else "error"
    except Exception:
        checks["storage"] = "error"
    ok = all(v == "ok" for v in checks.values())
    return JSONResponse(status_code=200 if ok else 503, content={"status": "ok" if ok else "degraded", **checks})


# ---------------------------------------------------------------------------- SPA
static_dir = os.path.abspath(settings.static_dir)
index_file = os.path.join(static_dir, "index.html")
if os.path.isdir(os.path.join(static_dir, "assets")):
    app.mount("/assets", StaticFiles(directory=os.path.join(static_dir, "assets")), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
def spa(full_path: str):
    if full_path.startswith("api/"):
        return JSONResponse(status_code=404, content={"detail": "Not found"})
    candidate = os.path.abspath(os.path.join(static_dir, full_path))
    if full_path and candidate.startswith(static_dir + os.sep) and os.path.isfile(candidate):
        return FileResponse(candidate)
    if os.path.isfile(index_file):
        return FileResponse(index_file, headers={"Cache-Control": "no-cache"})
    return JSONResponse(status_code=404, content={"detail": "Frontend not built"})
