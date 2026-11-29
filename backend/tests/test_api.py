import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app


@pytest.fixture(scope="module")
def admin():
    with TestClient(app) as c:
        r = c.post("/api/auth/login", json={"email": "admin@test.io", "password": "Admin12345!"})
        assert r.status_code == 200, r.text
        yield c


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (320, 200), (90, 80, 220)).save(buf, "PNG")
    return buf.getvalue()


def test_health(admin):
    assert admin.get("/api/health").json() == {"status": "ok"}
    assert admin.get("/api/health/ready").status_code == 200


def test_requires_auth():
    with TestClient(app) as c:
        assert c.get("/api/gallery/solutions").status_code == 401
        assert c.post("/api/auth/login", json={"email": "admin@test.io", "password": "nope"}).status_code == 401


def test_end_to_end_access_flow(admin):
    role = admin.post("/api/admin/roles", json={"name": "Customers", "color": "#10b981"}).json()
    created = admin.post(
        "/api/admin/users",
        json={"email": "viewer@test.io", "full_name": "Viewer One", "role_ids": [role["id"]]},
    ).json()
    temp_pw = created["temporary_password"]
    assert temp_pw and created["user"]["must_change_password"]

    project = admin.post("/api/admin/projects", json={"name": "Retail AI", "color": "#6366f1"}).json()
    assert project["slug"] == "retail-ai"

    sol = admin.post(
        "/api/admin/solutions",
        json={
            "project_id": project["id"],
            "name": "Smart Shelf",
            "tagline": "Computer vision for shelves",
            "description_md": "## Overview\nHello",
            "tags": ["Vision", "retail"],
            "try_url": "https://example.com/demo",
            "status": "published",
        },
    ).json()
    assert sol["storage_prefix"] == "projects/retail-ai/solutions/smart-shelf"
    assert sol["tags"] == ["retail", "vision"]

    v1 = admin.post(
        f"/api/admin/solutions/{sol['id']}/assets",
        files={"file": ("demo.mp4", b"\x00\x00\x00\x18ftypmp42" + b"0" * 100, "video/mp4"), "thumbnail": ("t.png", _png(), "image/png")},
        data={"title": "Main demo"},
    ).json()
    assert v1["kind"] == "video" and v1["is_featured"] and v1["thumbnail_url"]
    assert "/videos/" in v1["blob_path"]

    v2 = admin.post(
        f"/api/admin/solutions/{sol['id']}/assets/link",
        json={"title": "Walkthrough", "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "kind": "video"},
    ).json()
    assert v2["embed_url"].startswith("https://www.youtube-nocookie.com/embed/")

    img = admin.post(
        f"/api/admin/solutions/{sol['id']}/assets", files={"file": ("arch.png", _png(), "image/png")}
    ).json()
    assert img["kind"] == "image" and img["thumbnail_url"]

    # Feature the second video
    assert admin.patch(f"/api/admin/assets/{v2['id']}", json={"is_featured": True}).json()["is_featured"]

    # Viewer has no access yet
    with TestClient(app) as viewer:
        assert viewer.post("/api/auth/login", json={"email": "viewer@test.io", "password": temp_pw}).status_code == 200
        assert viewer.get("/api/gallery/solutions").json() == []
        assert viewer.get(f"/api/gallery/solutions/{sol['id']}").status_code == 404

        # Grant the role a restricted view: no try-out, only the uploaded video
        r = admin.put(
            f"/api/admin/solutions/{sol['id']}/grants",
            json={"grants": [{"role_id": role["id"], "show_try_url": False, "allow_download": False, "asset_mode": "selected", "asset_ids": [v1["id"]]}]},
        )
        assert r.status_code == 200, r.text

        cards = viewer.get("/api/gallery/solutions").json()
        assert [c["name"] for c in cards] == ["Smart Shelf"]
        view = viewer.get(f"/api/gallery/solutions/{sol['id']}").json()
        assert view["try_url"] is None
        assert view["featured_video"]["id"] == v1["id"]
        assert view["other_videos"] == [] and view["assets"] == []
        assert view["featured_video"]["download_url"] is None

        # File URL is signed and served
        url = view["featured_video"]["url"]
        assert viewer.get(url).status_code == 200
        assert viewer.get(url.replace("sig=", "sig=x")).status_code == 403

        # Non-admins are blocked from admin APIs
        assert viewer.get("/api/admin/users").status_code == 403

        # Direct user grant with full view merges with role view
        admin.put(
            f"/api/admin/solutions/{sol['id']}/grants",
            json={"grants": [{"role_id": role["id"], "asset_mode": "selected", "asset_ids": [v1["id"]], "show_try_url": False}, {"user_id": created["user"]["id"]}]},
        )
        view = viewer.get(f"/api/gallery/solutions/{sol['id']}").json()
        assert view["try_url"] == "https://example.com/demo"
        assert view["featured_video"]["id"] == v2["id"]
        assert len(view["assets"]) == 1

    preview = admin.get(f"/api/admin/solutions/{sol['id']}/preview", params={"role_id": role["id"]}).json()
    assert preview["try_url"] is None and len(preview["assets"]) == 0

    stats = admin.get("/api/admin/stats").json()
    assert stats["solutions"] >= 1 and stats["assets"] >= 3

    # Cleanup cascades
    assert admin.delete(f"/api/admin/assets/{img['id']}").status_code == 204
    assert admin.delete(f"/api/admin/projects/{project['id']}").status_code == 204
    assert all(x["id"] != sol["id"] for x in admin.get("/api/admin/solutions").json())
