"""Viewing the gallery as an audience, and giving an audience access to several solutions at once."""

import uuid

import pytest
from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import ActivityLog

PASSWORD = "Viewer12345"


def ok(r):
    assert r.status_code < 300, f"{r.request.method} {r.request.url}: {r.status_code} {r.text}"
    return r.json() if r.content else None


def sign_in(email, password=PASSWORD):
    c = TestClient(app)
    ok(c.post("/api/auth/login", json={"email": email, "password": password}))
    return c


@pytest.fixture()
def admin():
    with TestClient(app) as c:
        ok(c.post("/api/auth/login", json={"email": "admin@test.io", "password": "Admin12345!"}))
        yield c


class World:
    """Solutions with different access, and the people who should each see a different part of them."""

    def __init__(self, admin):
        self.admin = admin
        self.tag = uuid.uuid4().hex[:8]
        self.customers = self.role("Customers")
        self.partners = self.role("Partners")
        self.nobody = self.role("No access")
        self.customer = self.user("customer", [self.customers])
        self.both = self.user("both", [self.customers, self.partners])
        self.outsider = self.user("outsider", [])
        self.projects = [ok(admin.post("/api/admin/projects", json={"name": f"P{i} {self.tag}"})) for i in range(2)]

        self.limited = self.solution("Limited", 0)
        self.shown = self.asset(self.limited, "shown.txt")
        self.hidden = self.asset(self.limited, "hidden.txt")
        self.partner_only = self.solution("Partner only", 1)
        self.asset(self.partner_only, "partner.txt")
        self.direct = self.solution("Direct", 1)
        self.draft = self.solution("Draft", 0, status="draft")
        self.ungranted = self.solution("Ungranted", 0)

        limited = {"show_description": False, "show_try_url": False, "allow_download": False, "asset_mode": "selected", "asset_ids": [self.shown]}
        self.grant(self.limited, {"role_id": self.customers, **limited}, {"role_id": self.partners})
        self.grant(self.partner_only, {"role_id": self.partners})
        self.grant(self.direct, {"user_id": self.customer["id"], "allow_download": False})
        self.grant(self.draft, {"role_id": self.customers}, {"user_id": self.customer["id"]})

    def role(self, name):
        return ok(self.admin.post("/api/admin/roles", json={"name": f"{name} {self.tag}"}))["id"]

    def user(self, name, roles):
        body = {"email": f"{name}-{self.tag}@test.io", "full_name": name, "password": PASSWORD, "role_ids": roles}
        return ok(self.admin.post("/api/admin/users", json=body))["user"]

    def solution(self, name, project, status="published"):
        body = {"project_id": self.projects[project]["id"], "name": f"{name} {self.tag}", "status": status}
        return ok(self.admin.post("/api/admin/solutions", json={**body, "description_md": "Secret text", "try_url": "https://example.com/demo"}))["id"]

    def asset(self, sid, name):
        return ok(self.admin.post(f"/api/admin/solutions/{sid}/assets", files={"file": (name, b"text", "text/plain")}))["id"]

    def grant(self, sid, *grants):
        ok(self.admin.put(f"/api/admin/solutions/{sid}/grants", json={"grants": list(grants)}))

    def grants(self, sid):
        """Every saved setting, including the ids, so recreating a grant counts as a change."""
        return sorted(ok(self.admin.get(f"/api/admin/solutions/{sid}/grants")), key=lambda g: g["id"])

    @property
    def all(self):
        return [self.limited, self.partner_only, self.direct, self.draft, self.ungranted]


@pytest.fixture()
def world(admin):
    return World(admin)


def unsigned(body):
    """File links are signed with the current time, so compare them without their signatures."""
    if isinstance(body, dict):
        return {k: unsigned(v) for k, v in body.items()}
    if isinstance(body, list):
        return [unsigned(v) for v in body]
    return body.split("?")[0] if isinstance(body, str) and body.startswith("/api/files/") else body


def everything(client, world, params=None):
    """All that a client can get from the gallery, including which solutions it can't open."""
    params = params or {}
    out = {
        "solutions": ok(client.get("/api/gallery/solutions", params=params)),
        "projects": ok(client.get("/api/gallery/projects", params=params)),
    }
    for sid in world.all:
        r = client.get(f"/api/gallery/solutions/{sid}", params=params)
        out[sid] = r.json() if r.status_code == 200 else r.status_code
    return unsigned(out)


# ---------------------------------------------------------------------------- view as
@pytest.mark.parametrize("who", ["customer", "both", "outsider"])
def test_viewing_as_a_user_matches_what_they_see(world, who):
    user = getattr(world, who)
    assert everything(world.admin, world, {"view_as_user": user["id"]}) == everything(sign_in(user["email"]), world)


def test_viewing_as_a_role_matches_someone_with_only_that_role(world):
    for role in (world.customers, world.partners, world.nobody):
        member = world.user(f"only-{role[:8]}", [role])
        assert everything(world.admin, world, {"view_as_role": role}) == everything(sign_in(member["email"]), world)


def test_viewing_as_hides_what_the_audience_cannot_see(world):
    """Spells out the rules, so the comparisons above can't pass because both sides are wrong."""
    seen = everything(world.admin, world, {"view_as_role": world.customers})
    assert [s["id"] for s in seen["solutions"]] == [world.limited]
    assert [p["id"] for p in seen["projects"]] == [world.projects[0]["id"]]
    assert [seen[sid] for sid in (world.partner_only, world.direct, world.draft, world.ungranted)] == [404] * 4

    view = seen[world.limited]
    assert view["description_md"] is None and view["try_url"] is None and not view["allow_download"]
    assert [a["id"] for a in view["assets"]] == [world.shown]
    assert view["assets"][0]["download_url"] is None
    assert seen["solutions"][0]["asset_count"] == 1 and not seen["solutions"][0]["has_try_url"]

    as_user = everything(world.admin, world, {"view_as_user": world.customer["id"]})
    assert {s["id"] for s in as_user["solutions"]} == {world.limited, world.direct}
    assert as_user[world.draft] == 404

    # The admin's own view still has everything, including drafts by direct link
    own = everything(world.admin, world)
    assert {world.limited, world.partner_only, world.direct, world.ungranted} <= {s["id"] for s in own["solutions"]}
    assert own[world.draft]["id"] == world.draft and len(own[world.limited]["assets"]) == 2


def test_only_admins_can_view_as_someone_else(world):
    customer = sign_in(world.customer["email"])
    paths = ["/api/gallery/solutions", "/api/gallery/projects", f"/api/gallery/solutions/{world.limited}"]
    targets = [
        {"view_as_role": world.partners},
        {"view_as_role": world.customers},  # even their own role
        {"view_as_user": world.both["id"]},
        {"view_as_user": world.customer["id"]},  # even themselves
        {"view_as_user": ok(world.admin.get("/api/auth/me"))["id"]},
        {"view_as_role": ""},
    ]
    for path in paths:
        for params in targets:
            assert customer.get(path, params=params).status_code == 403, (path, params)
            assert TestClient(app).get(path, params=params).status_code == 401, (path, params)


def test_invalid_audiences_never_show_the_admin_view(world):
    ok(world.admin.patch(f"/api/admin/users/{world.outsider['id']}", json={"is_active": False}))
    cases = [
        ({"view_as_role": "missing"}, 404),
        ({"view_as_user": "missing"}, 404),
        ({"view_as_role": ""}, 404),
        ({"view_as_user": ""}, 404),
        ({"view_as_user": world.outsider["id"]}, 404),  # inactive, so they can't sign in
        ({"view_as_role": world.customers, "view_as_user": world.customer["id"]}, 400),
        ({"view_as_role": "", "view_as_user": ""}, 400),
        ({"view_as_role": world.customer["id"]}, 404),  # a user's id isn't a role's
    ]
    for path in ("/api/gallery/solutions", "/api/gallery/projects", f"/api/gallery/solutions/{world.ungranted}"):
        for params, status in cases:
            assert world.admin.get(path, params=params).status_code == status, (path, params)


def test_viewing_as_is_not_counted_as_a_view(world):
    def views():
        with SessionLocal() as db:
            return db.query(ActivityLog).filter_by(action="view", solution_id=world.limited).count()

    before = views()
    ok(world.admin.get(f"/api/gallery/solutions/{world.limited}", params={"view_as_role": world.customers}))
    ok(world.admin.get(f"/api/gallery/solutions/{world.limited}", params={"view_as_user": world.customer["id"]}))
    assert views() == before
    ok(sign_in(world.customer["email"]).get(f"/api/gallery/solutions/{world.limited}"))
    assert views() == before + 1


# ---------------------------------------------------------------------------- access for several solutions
def add_access(world, **body):
    return world.admin.post("/api/admin/solutions/access", json={"solution_ids": world.all, **body})


def test_adding_access_keeps_all_existing_access(world):
    before = {sid: world.grants(sid) for sid in world.all}
    result = ok(add_access(world, role_id=world.customers, allow_download=False, show_try_url=False))
    assert set(result["unchanged"]) == {world.limited, world.draft}
    assert set(result["added"]) == {world.partner_only, world.direct, world.ungranted}
    assert result["via_role"] == []

    for sid in world.all:
        after = world.grants(sid)
        new = [g for g in after if g not in before[sid]]
        assert [g for g in after if g in before[sid]] == before[sid], "existing access changed"
        if sid in result["added"]:
            assert len(new) == 1 and new[0]["role_id"] == world.customers and new[0]["user_id"] is None
            assert new[0]["asset_mode"] == "all" and new[0]["show_description"]
            assert not new[0]["allow_download"] and not new[0]["show_try_url"]
        else:
            assert new == []

    # The audience's hand-picked assets in particular are still the only ones it can see
    seen = everything(sign_in(world.customer["email"]), world)
    assert [a["id"] for a in seen[world.limited]["assets"]] == [world.shown]
    assert world.ungranted in {s["id"] for s in seen["solutions"]}
    assert seen[world.draft] == 404, "drafts stay hidden until they're published"

    # Doing it again changes nothing
    again = ok(add_access(world, role_id=world.customers))
    assert again["added"] == [] and set(again["unchanged"]) == set(world.all)


def test_summary_matches_what_is_saved_but_changes_nothing(world):
    before = {sid: world.grants(sid) for sid in world.all}
    summary = ok(add_access(world, user_id=world.both["id"], dry_run=True))
    assert {sid: world.grants(sid) for sid in world.all} == before
    assert set(summary["added"]) == set(world.all)
    # They can already see these through a role, so direct access may show them more
    assert set(summary["via_role"]) == {world.limited, world.partner_only, world.draft}
    assert ok(add_access(world, user_id=world.both["id"])) == summary


def test_access_is_added_to_all_solutions_or_none(world):
    before = {sid: world.grants(sid) for sid in world.all}
    bad = [
        ({"role_id": world.partners, "solution_ids": [world.ungranted, "missing"]}, 404),
        ({"role_id": "missing"}, 404),
        ({"user_id": "missing"}, 404),
        ({}, 400),
        ({"role_id": world.partners, "user_id": world.customer["id"]}, 400),
        ({"role_id": world.partners, "solution_ids": []}, 422),
    ]
    for body, status in bad:
        for dry_run in (True, False):
            assert add_access(world, **body, dry_run=dry_run).status_code == status, body
    assert {sid: world.grants(sid) for sid in world.all} == before


def test_repeated_solutions_are_only_added_once(world):
    result = ok(add_access(world, role_id=world.nobody, solution_ids=[world.ungranted] * 3))
    assert result["added"] == [world.ungranted]
    assert len(world.grants(world.ungranted)) == 1


def test_only_admins_can_add_access(world):
    before = world.grants(world.ungranted)
    body = {"solution_ids": [world.ungranted], "user_id": world.customer["id"]}
    assert sign_in(world.customer["email"]).post("/api/admin/solutions/access", json=body).status_code == 403
    assert TestClient(app).post("/api/admin/solutions/access", json=body).status_code == 401
    assert world.grants(world.ungranted) == before
