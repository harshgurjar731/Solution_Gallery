import pytest
from fastapi.testclient import TestClient

from app import bootstrap
from app.config import get_settings
from app.main import app


def _login(email: str, password: str):
    c = TestClient(app)
    c.__enter__()
    return c, c.post("/api/auth/login", json={"email": email, "password": password})


@pytest.fixture
def env_admin():
    """Lets a test change ADMIN_EMAIL / ADMIN_PASSWORD and restores them afterwards."""
    s = get_settings()
    original = (s.admin_email, s.admin_password)

    def apply(email: str, password: str):
        s.admin_email, s.admin_password = email, password
        bootstrap.sync_managed_admin()  # what happens on every app start

    yield apply
    apply(*original)


def test_env_admin_is_managed_and_locked():
    c, r = _login("admin@test.io", "Admin12345!")
    assert r.status_code == 200
    me = c.get("/api/auth/me").json()
    assert me["is_admin"] and me["credentials_managed"] and not me["must_change_password"]

    # Password can only come from the env file
    r = c.post("/api/auth/change-password", json={"current_password": "Admin12345!", "new_password": "Other12345!"})
    assert r.status_code == 400 and "ADMIN_PASSWORD" in r.json()["detail"]
    uid = me["id"]
    assert c.post(f"/api/admin/users/{uid}/reset-password").status_code == 400
    assert c.delete(f"/api/admin/users/{uid}").status_code == 400

    # A second admin cannot demote or disable the managed admin either
    other = c.post("/api/admin/users", json={"email": "second-admin@test.io", "full_name": "Second", "is_admin": True, "password": "Second12345"}).json()
    c2, r2 = _login("second-admin@test.io", "Second12345")
    assert r2.status_code == 200 and not r2.json()["credentials_managed"]
    assert c2.patch(f"/api/admin/users/{uid}", json={"is_admin": False}).status_code == 400
    assert c2.patch(f"/api/admin/users/{uid}", json={"is_active": False}).status_code == 400
    assert c2.post(f"/api/admin/users/{uid}/reset-password").status_code == 400
    c2.__exit__(None, None, None)
    c.delete(f"/api/admin/users/{other['user']['id']}")
    c.__exit__(None, None, None)


def test_env_changes_are_applied_on_restart(env_admin):
    _, r = _login("admin@test.io", "Admin12345!")
    original_id = r.json()["id"]

    # New password in the env file -> old one stops working, new one works
    env_admin("admin@test.io", "Rotated98765")
    assert _login("admin@test.io", "Admin12345!")[1].status_code == 401
    assert _login("admin@test.io", "Rotated98765")[1].status_code == 200

    # New email in the env file -> the same account is renamed (keeps its id and data)
    env_admin("Owner@Test.io", "Rotated98765")
    assert _login("admin@test.io", "Rotated98765")[1].status_code == 401
    _, r = _login("owner@test.io", "Rotated98765")
    assert r.status_code == 200 and r.json()["id"] == original_id and r.json()["email"] == "owner@test.io"


def test_weak_or_default_password_rejected_in_production():
    s = get_settings()
    original = (s.environment, s.admin_password)
    try:
        s.environment = "production"
        for bad in ("ChangeMe!123", "short1", "lettersonly"):
            s.admin_password = bad
            with pytest.raises(bootstrap.AdminConfigError):
                bootstrap.sync_managed_admin()
    finally:
        s.environment, s.admin_password = original
