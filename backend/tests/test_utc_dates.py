"""Every date the API returns says it is UTC; otherwise browsers read it as local time."""

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models import UTCDateTime


@pytest.fixture()
def admin():
    with TestClient(app) as c:
        r = c.post("/api/auth/login", json={"email": "admin@test.io", "password": "Admin12345!"})
        assert r.status_code == 200, r.text
        yield c


def dates(body, path=""):
    if isinstance(body, dict):
        for k, v in body.items():
            if k.endswith("_at") and v is not None:
                yield f"{path}.{k}", v
            else:
                yield from dates(v, f"{path}.{k}")
    elif isinstance(body, list):
        for i, v in enumerate(body):
            yield from dates(v, f"{path}[{i}]")


def test_api_dates_are_utc(admin):
    def ok(r):
        assert r.status_code < 300, r.text
        return r.json()

    project = ok(admin.post("/api/admin/projects", json={"name": "UTC dates"}))
    solution = ok(admin.post("/api/admin/solutions", json={"project_id": project["id"], "name": "UTC dates", "status": "published"}))
    sid = solution["id"]
    asset = ok(admin.post(f"/api/admin/solutions/{sid}/assets", files={"file": ("a.txt", b"text", "text/plain")}))
    role = ok(admin.post("/api/admin/roles", json={"name": "UTC dates"}))

    bodies = {"POST project": project, "POST solution": solution, "POST asset": asset, "POST role": role}
    for path in (
        "/api/auth/me",
        "/api/admin/users",
        "/api/admin/roles",
        "/api/admin/projects",
        "/api/admin/solutions",
        f"/api/admin/solutions/{sid}",
        f"/api/admin/solutions/{sid}/preview",
        "/api/admin/settings/storage",
        "/api/admin/stats",
        "/api/gallery/solutions",
        f"/api/gallery/solutions/{sid}",
    ):
        bodies[path] = ok(admin.get(path))

    found = [(f"{name}{field}", value) for name, body in bodies.items() for field, value in dates(body)]
    for expected in ("/api/auth/me.last_login_at", "/api/admin/stats.recent_activity[0].created_at", "POST asset.created_at"):
        assert expected in dict(found), f"{expected} is missing"
    wrong = [(field, value) for field, value in found if not value.endswith(("Z", "+00:00"))]
    assert not wrong, f"dates without a UTC time zone: {wrong}"

    # A date that has just been saved must be now, not hours away
    created = datetime.fromisoformat(solution["created_at"])
    assert abs(datetime.now(timezone.utc) - created) < timedelta(minutes=1)


def test_database_dates_are_converted_to_utc():
    column = UTCDateTime()
    noon = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
    in_india = noon.astimezone(timezone(timedelta(hours=5, minutes=30)))

    # SQLite returns no time zone; PostgreSQL returns the connection's
    for stored in (noon.replace(tzinfo=None), in_india, noon):
        loaded = column.process_result_value(stored, None)
        assert loaded == noon
        assert loaded.utcoffset() == timedelta(0)

    # SQLite would save the local clock time if it weren't converted first
    assert column.process_bind_param(in_india, None).replace(tzinfo=None) == datetime(2026, 1, 1, 12, 0)
    assert column.process_result_value(None, None) is None
    assert column.process_bind_param(None, None) is None
