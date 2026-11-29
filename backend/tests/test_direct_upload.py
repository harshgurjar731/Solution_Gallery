import io
import zipfile

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.crypto import decrypt_secret, encrypt_secret
from app.main import app
from app.storage import get_storage


@pytest.fixture(scope="module")
def admin():
    with TestClient(app) as c:
        assert c.post("/api/auth/login", json={"email": "admin@test.io", "password": "Admin12345!"}).status_code == 200
        yield c


@pytest.fixture(scope="module")
def solution(admin):
    p = admin.post("/api/admin/projects", json={"name": "Direct Upload Project"}).json()
    return admin.post("/api/admin/solutions", json={"project_id": p["id"], "name": "Uploader", "status": "published"}).json()


def _jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (640, 360), (20, 120, 200)).save(buf, "JPEG")
    return buf.getvalue()


def _session(admin, sid, name, size, ct=None):
    return admin.post(f"/api/admin/solutions/{sid}/assets/upload-session", json={"file_name": name, "content_type": ct, "size_bytes": size})


def test_direct_upload_roundtrip(admin, solution):
    data = b"\x00\x00\x00\x18ftypmp42" + b"v" * 5000
    r = _session(admin, solution["id"], "launch demo.mp4", len(data), "video/mp4")
    assert r.status_code == 200, r.text
    sess = r.json()
    assert sess["mode"] == "single-put" and sess["kind"] == "video"
    assert sess["blob_path"].startswith("projects/direct-upload-project/solutions/uploader/videos/")

    assert admin.put(sess["upload_url"], content=data).status_code == 201

    done = admin.post(
        f"/api/admin/solutions/{solution['id']}/assets/complete",
        data={"token": sess["token"], "title": "Launch demo", "duration_seconds": "42"},
        files={"thumbnail": ("t.jpg", _jpeg(), "image/jpeg")},
    )
    assert done.status_code == 201, done.text
    asset = done.json()
    assert asset["id"] == sess["asset_id"] and asset["size_bytes"] == len(data)
    assert asset["is_featured"] and asset["thumbnail_url"] and asset["duration_seconds"] == 42

    # Completing twice is rejected; tampered tickets are rejected
    again = admin.post(f"/api/admin/solutions/{solution['id']}/assets/complete", data={"token": sess["token"]})
    assert again.status_code == 409
    bad = admin.post(f"/api/admin/solutions/{solution['id']}/assets/complete", data={"token": sess["token"][:-3] + "abc"})
    assert bad.status_code == 400


def test_upload_validation(admin, solution):
    assert _session(admin, solution["id"], "evil.exe", 10).status_code == 400
    assert _session(admin, solution["id"], "huge.mp4", 10 * 1024**4).status_code == 413
    # Completing before the bytes arrive fails cleanly
    sess = _session(admin, solution["id"], "missing.pdf", 100).json()
    r = admin.post(f"/api/admin/solutions/{solution['id']}/assets/complete", data={"token": sess["token"]})
    assert r.status_code == 400
    # Uploading more than declared is refused
    sess = _session(admin, solution["id"], "small.txt", 10).json()
    assert admin.put(sess["upload_url"], content=b"x" * 50_000).status_code == 413


def test_abort_removes_blob(admin, solution):
    sess = _session(admin, solution["id"], "draft.pdf", 4).json()
    admin.put(sess["upload_url"], content=b"%PDF")
    assert get_storage().properties(sess["blob_path"]) is not None
    assert admin.post("/api/admin/uploads/abort", json={"token": sess["token"]}).status_code == 204
    assert get_storage().properties(sess["blob_path"]) is None


def test_office_thumbnail_generated_in_background(admin, solution):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("docProps/thumbnail.jpeg", _jpeg())
    data = buf.getvalue()
    sess = _session(admin, solution["id"], "Pitch Deck.pptx", len(data)).json()
    assert sess["kind"] == "presentation"
    admin.put(sess["upload_url"], content=data)
    done = admin.post(f"/api/admin/solutions/{solution['id']}/assets/complete", data={"token": sess["token"]})
    assert done.status_code == 201
    # TestClient runs background tasks before returning; the thumbnail is now attached
    detail = admin.get(f"/api/admin/solutions/{solution['id']}").json()
    deck = next(a for a in detail["assets"] if a["id"] == sess["asset_id"])
    assert deck["thumbnail_url"]


def test_storage_settings_api(admin):
    s = admin.get("/api/admin/settings/storage").json()
    assert s["source"] == "environment" and s["backend"] == "local" and s["healthy"]

    t = admin.post("/api/admin/settings/storage/test", json={"backend": "local"}).json()
    assert t["ok"] and any(step["status"] == "warning" for step in t["steps"])

    # Invalid Azure input is rejected before any network call
    r = admin.put("/api/admin/settings/storage", json={"backend": "azure", "connection_string": "not-a-connection-string"})
    assert r.status_code == 400
    r = admin.put("/api/admin/settings/storage", json={"backend": "azure", "container": "Bad_Name"})
    assert r.status_code == 422
    r = admin.put("/api/admin/settings/storage", json={"backend": "azure", "cors_origins": ["not a url"]})
    assert r.status_code == 422

    # Save a UI-managed (local) configuration, then reset to environment
    saved = admin.put("/api/admin/settings/storage", json={"backend": "local", "sas_expiry_minutes": 30, "max_upload_mb": 500})
    assert saved.status_code == 200, saved.text
    body = saved.json()["settings"]
    assert body["source"] == "ui" and body["max_upload_mb"] == 500
    assert _session_limit(admin) == 413

    reset = admin.delete("/api/admin/settings/storage").json()
    assert reset["source"] == "environment"


def _session_limit(admin):
    from app.storage import storage_manager

    storage_manager.invalidate()
    sid = admin.get("/api/admin/solutions").json()[0]["id"]
    return _session(admin, sid, "big.mp4", 600 * 1024 * 1024).status_code


def test_secret_encryption_roundtrip():
    token = encrypt_secret("DefaultEndpointsProtocol=https;AccountName=x;AccountKey=secret")
    assert "secret" not in token
    assert decrypt_secret(token).endswith("AccountKey=secret")
    assert decrypt_secret("garbage") is None


def test_settings_require_admin():
    with TestClient(app) as anon:
        assert anon.get("/api/admin/settings/storage").status_code == 401
